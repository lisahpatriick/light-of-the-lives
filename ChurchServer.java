import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;

public final class ChurchServer {
    private static final Path ROOT = Path.of("").toAbsolutePath().normalize();
    private static final Path DATA = ROOT.resolve("data");
    private static final int PORT = 8000;
    private static final int MAX_BODY = 16_384;

    public static void main(String[] args) throws Exception {
        Files.createDirectories(DATA);
        if (args.length > 0 && args[0].equals("--prepare-password")) {
            Path key = DATA.resolve("admin.key");
            if (!Files.exists(key)) {
                byte[] bytes = new byte[10];
                new SecureRandom().nextBytes(bytes);
                StringBuilder value = new StringBuilder();
                for (byte item : bytes) value.append(String.format("%02x", item & 0xff));
                Files.writeString(key, value.toString(), StandardCharsets.UTF_8);
            }
            System.out.print(adminPassword());
            return;
        }
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", PORT), 0);
        server.createContext("/", ChurchServer::handle);
        server.setExecutor(Executors.newFixedThreadPool(Math.max(4, Runtime.getRuntime().availableProcessors())));
        server.start();
        System.out.println("Mfumo wa kanisa unaendelea: http://127.0.0.1:" + PORT);
    }

    private static void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();
        try {
            if (path.startsWith("/api/")) {
                handleApi(exchange, path, method);
                return;
            }
            serveFile(exchange, path);
        } catch (BadRequest error) {
            json(exchange, error.status, Map.of("message", error.getMessage()));
        } catch (Exception error) {
            error.printStackTrace();
            json(exchange, 500, Map.of("message", "Hitilafu imetokea. Jaribu tena."));
        }
    }

    private static void handleApi(HttpExchange exchange, String path, String method) throws IOException {
        if (path.equals("/api/announcements") && method.equals("GET")) {
            json(exchange, 200, readStore("announcements")); return;
        }
        if (path.equals("/api/events") && method.equals("GET")) {
            json(exchange, 200, readStore("events")); return;
        }
        if (path.equals("/api/services") && method.equals("GET")) {
            json(exchange, 200, readStore("services")); return;
        }
        if (path.equals("/api/contact") && method.equals("POST")) {
            Map<String, String> fields = formFields(exchange);
            String name = field(fields, "name"), phone = field(fields, "phone"), message = field(fields, "message");
            if (name.isEmpty() || phone.isEmpty() || message.isEmpty()) throw new BadRequest(400, "Jaza sehemu zote zilizohitajika.");
            if (name.length() > 100 || phone.length() > 40 || message.length() > 4000) throw new BadRequest(400, "Ujumbe ni mrefu kuliko inavyoruhusiwa.");
            List<Object> messages = readStore("messages");
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", newId()); item.put("name", name); item.put("phone", phone); item.put("message", message);
            item.put("createdAt", LocalDateTime.now().withNano(0).toString()); item.put("handled", false);
            messages.add(0, item); writeStore("messages", messages);
            json(exchange, 200, Map.of("message", "Asante. Ujumbe wako umepokelewa.")); return;
        }
        if (!path.startsWith("/api/admin/")) { json(exchange, 404, Map.of("message", "Sehemu haijapatikana.")); return; }
        String expected = adminPassword();
        String supplied = exchange.getRequestHeaders().getFirst("X-Admin-Password");
        if (expected.isEmpty() || supplied == null || !java.security.MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), supplied.getBytes(StandardCharsets.UTF_8))) {
            json(exchange, 401, Map.of("message", "Nenosiri si sahihi.")); return;
        }
        if (path.equals("/api/admin/messages") && method.equals("GET")) { json(exchange, 200, readStore("messages")); return; }
        if (path.equals("/api/admin/members") && method.equals("GET")) { json(exchange, 200, readStore("members")); return; }
        if (path.equals("/api/admin/groups") && method.equals("GET")) { json(exchange, 200, readStore("groups")); return; }
        if (path.equals("/api/admin/attendance") && method.equals("GET")) { json(exchange, 200, readStore("attendance")); return; }
        if (!method.equals("POST")) { json(exchange, 405, Map.of("message", "Njia hii haitumiki.")); return; }
        Map<String, String> fields = formFields(exchange);
        switch (path) {
            case "/api/admin/announcements/save" -> saveAnnouncement(exchange, fields);
            case "/api/admin/announcements/delete" -> deleteItem(exchange, "announcements", field(fields, "id"));
            case "/api/admin/events/save" -> saveEvent(exchange, fields);
            case "/api/admin/events/delete" -> deleteItem(exchange, "events", field(fields, "id"));
            case "/api/admin/services/save" -> saveService(exchange, fields);
            case "/api/admin/services/delete" -> deleteItem(exchange, "services", field(fields, "id"));
            case "/api/admin/members/save" -> saveMember(exchange, fields);
            case "/api/admin/members/delete" -> deleteItem(exchange, "members", field(fields, "id"));
            case "/api/admin/groups/save" -> saveGroup(exchange, fields);
            case "/api/admin/groups/delete" -> deleteGroup(exchange, field(fields, "id"));
            case "/api/admin/attendance/save" -> saveAttendance(exchange, fields);
            case "/api/admin/attendance/delete" -> deleteItem(exchange, "attendance", field(fields, "id"));
            case "/api/admin/messages/handled" -> markMessageHandled(exchange, field(fields, "id"));
            default -> json(exchange, 404, Map.of("message", "Sehemu haijapatikana."));
        }
    }

    private static void saveAnnouncement(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String title = field(fields, "title"), body = field(fields, "body");
        if (title.isEmpty() || body.isEmpty() || title.length() > 140 || body.length() > 4000) throw new BadRequest(400, "Weka kichwa na maelezo mafupi ya tangazo.");
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("announcements"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("title", title); item.put("body", body); item.put("createdAt", LocalDateTime.now().withNano(0).toString());
        items.add(0, item); writeStore("announcements", items);
        json(exchange, 200, Map.of("message", "Tangazo limehifadhiwa."));
    }

    private static void saveEvent(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String title = field(fields, "title"), date = field(fields, "date"), description = field(fields, "description");
        if (title.isEmpty() || !validDate(date) || title.length() > 140 || description.length() > 2000) throw new BadRequest(400, "Weka jina na tarehe sahihi ya tukio.");
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("events"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("title", title); item.put("date", date); item.put("time", field(fields, "time")); item.put("location", field(fields, "location")); item.put("description", description);
        items.add(item); writeStore("events", items);
        json(exchange, 200, Map.of("message", "Tukio limehifadhiwa."));
    }

    private static void saveService(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String day = field(fields, "day"), title = field(fields, "title"), time = field(fields, "time"), description = field(fields, "description");
        List<String> days = List.of("Jumapili", "Jumatatu", "Jumanne", "Jumatano", "Alhamisi", "Ijumaa", "Jumamosi");
        if (!days.contains(day) || title.isEmpty() || time.isEmpty() || title.length() > 140 || time.length() > 80 || description.length() > 1200) throw new BadRequest(400, "Weka siku, jina na muda sahihi wa huduma.");
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("services"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("day", day); item.put("title", title); item.put("time", time); item.put("description", description);
        items.add(item); writeStore("services", items);
        json(exchange, 200, Map.of("message", "Ratiba imehifadhiwa."));
    }

    private static void saveMember(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String fullName = field(fields, "fullName"), phone = field(fields, "phone"), email = field(fields, "email");
        String groupId = field(fields, "groupId"), joinedAt = field(fields, "joinedAt"), status = field(fields, "status");
        if (fullName.isEmpty() || phone.isEmpty() || fullName.length() > 100 || phone.length() > 40 || email.length() > 150 || groupId.length() > 64 || !joinedAt.isEmpty() && !validDate(joinedAt)) {
            throw new BadRequest(400, "Kagua jina, simu na tarehe ya kujiunga.");
        }
        if (!groupId.isEmpty() && readStore("groups").stream().noneMatch(item -> item instanceof Map<?, ?> group && groupId.equals(group.get("id")))) throw new BadRequest(400, "Kikundi kilichochaguliwa hakipo.");
        if (!List.of("Mshiriki", "Mwanachama", "Mgeni").contains(status)) status = "Mshiriki";
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("members"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("fullName", fullName); item.put("phone", phone); item.put("email", email);
        item.put("groupId", groupId); item.put("joinedAt", joinedAt); item.put("status", status);
        items.add(0, item); writeStore("members", items);
        json(exchange, 200, Map.of("message", "Taarifa za muumini zimehifadhiwa."));
    }

    private static void saveGroup(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String name = field(fields, "name"), leader = field(fields, "leader"), day = field(fields, "day");
        String time = field(fields, "time"), location = field(fields, "location"), description = field(fields, "description");
        List<String> days = List.of("", "Jumapili", "Jumatatu", "Jumanne", "Jumatano", "Alhamisi", "Ijumaa", "Jumamosi");
        if (name.isEmpty() || name.length() > 120 || leader.length() > 100 || !days.contains(day) || time.length() > 80 || location.length() > 140 || description.length() > 1200) throw new BadRequest(400, "Kagua jina na taarifa za kikundi.");
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("groups"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("name", name); item.put("leader", leader); item.put("day", day); item.put("time", time); item.put("location", location); item.put("description", description);
        items.add(item); writeStore("groups", items);
        json(exchange, 200, Map.of("message", "Kikundi kimehifadhiwa."));
    }

    private static void deleteGroup(HttpExchange exchange, String id) throws IOException {
        writeStore("groups", withoutId(readStore("groups"), id));
        List<Object> members = readStore("members");
        for (Object value : members) if (value instanceof Map<?, ?> member && id.equals(member.get("groupId"))) ((Map<String, Object>) member).put("groupId", "");
        writeStore("members", members);
        json(exchange, 200, Map.of("message", "Kikundi kimeondolewa."));
    }

    private static void saveAttendance(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String date = field(fields, "date"), activity = field(fields, "activity"), notes = field(fields, "notes");
        int attendees, visitors;
        try { attendees = Integer.parseInt(field(fields, "attendees")); visitors = Integer.parseInt(field(fields, "visitors")); }
        catch (NumberFormatException error) { throw new BadRequest(400, "Weka idadi sahihi ya waliohudhuria."); }
        if (!validDate(date) || activity.isEmpty() || activity.length() > 140 || notes.length() > 1200 || attendees < 0 || visitors < 0 || attendees > 100000 || visitors > 100000) throw new BadRequest(400, "Kagua tarehe, shughuli na idadi ya waliohudhuria.");
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("attendance"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("date", date); item.put("activity", activity); item.put("attendees", attendees); item.put("visitors", visitors); item.put("notes", notes);
        items.add(0, item); writeStore("attendance", items);
        json(exchange, 200, Map.of("message", "Mahudhurio yamehifadhiwa."));
    }

    private static void deleteItem(HttpExchange exchange, String store, String id) throws IOException {
        writeStore(store, withoutId(readStore(store), id));
        String message = switch (store) { case "events" -> "Tukio limeondolewa."; case "services" -> "Ratiba imeondolewa."; case "members" -> "Taarifa za muumini zimeondolewa."; case "attendance" -> "Rekodi ya mahudhurio imeondolewa."; default -> "Tangazo limeondolewa."; };
        json(exchange, 200, Map.of("message", message));
    }

    private static void markMessageHandled(HttpExchange exchange, String id) throws IOException {
        List<Object> items = readStore("messages");
        for (Object value : items) if (value instanceof Map<?, ?> item && id.equals(item.get("id"))) ((Map<String, Object>) item).put("handled", true);
        writeStore("messages", items); json(exchange, 200, Map.of("message", "Ujumbe umewekewa alama kuwa umeshughulikiwa."));
    }

    private static List<Object> withoutId(List<Object> items, String id) {
        List<Object> result = new ArrayList<>();
        for (Object value : items) if (!(value instanceof Map<?, ?> item) || !id.equals(item.get("id"))) result.add(value);
        return result;
    }

    private static void serveFile(HttpExchange exchange, String requestPath) throws IOException {
        if (!exchange.getRequestMethod().equals("GET") && !exchange.getRequestMethod().equals("HEAD")) { exchange.sendResponseHeaders(405, -1); return; }
        if (requestPath.startsWith("/data/") || requestPath.contains("\\")) { exchange.sendResponseHeaders(404, -1); return; }
        String relative = requestPath.equals("/") ? "index.html" : requestPath.substring(1);
        Path file = ROOT.resolve(relative).normalize();
        if (!file.startsWith(ROOT) || !Files.isRegularFile(file)) { exchange.sendResponseHeaders(404, -1); return; }
        String type = Files.probeContentType(file);
        if (type == null) type = "application/octet-stream";
        if (type.startsWith("text/") || type.contains("javascript")) type += "; charset=UTF-8";
        exchange.getResponseHeaders().set("Content-Type", type);
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        byte[] bytes = Files.readAllBytes(file);
        exchange.sendResponseHeaders(200, exchange.getRequestMethod().equals("HEAD") ? -1 : bytes.length);
        if (!exchange.getRequestMethod().equals("HEAD")) exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    private static Map<String, String> formFields(HttpExchange exchange) throws IOException {
        byte[] bytes = exchange.getRequestBody().readNBytes(MAX_BODY + 1);
        if (bytes.length > MAX_BODY) throw new BadRequest(413, "Ombi limezidi ukubwa unaoruhusiwa.");
        Map<String, String> fields = new LinkedHashMap<>();
        String raw = new String(bytes, StandardCharsets.UTF_8);
        for (String pair : raw.split("&")) {
            if (pair.isEmpty()) continue;
            int split = pair.indexOf('=');
            String key = split < 0 ? pair : pair.substring(0, split);
            String value = split < 0 ? "" : pair.substring(split + 1);
            fields.put(URLDecoder.decode(key, StandardCharsets.UTF_8), URLDecoder.decode(value, StandardCharsets.UTF_8).trim());
        }
        return fields;
    }

    private static String field(Map<String, String> fields, String name) { return fields.getOrDefault(name, "").trim(); }
    private static boolean validDate(String value) { try { LocalDate.parse(value); return true; } catch (java.time.DateTimeException error) { return false; } }
    private static String newId() { return UUID.randomUUID().toString().replace("-", ""); }
    private static String adminPassword() throws IOException {
        String env = System.getenv("CHURCH_ADMIN_PASSWORD");
        return env != null && !env.isEmpty() ? env : Files.exists(DATA.resolve("admin.key")) ? Files.readString(DATA.resolve("admin.key"), StandardCharsets.UTF_8).trim() : "";
    }
    private static synchronized List<Object> readStore(String name) throws IOException {
        Path file = DATA.resolve(name + ".json");
        if (!Files.isRegularFile(file)) return new ArrayList<>();
        try { Object value = Json.parse(Files.readString(file, StandardCharsets.UTF_8)); return value instanceof List<?> list ? new ArrayList<>(list) : new ArrayList<>(); }
        catch (IllegalArgumentException error) { return new ArrayList<>(); }
    }
    private static synchronized void writeStore(String name, List<Object> value) throws IOException {
        Files.createDirectories(DATA);
        Path file = DATA.resolve(name + ".json"), temporary = DATA.resolve(name + ".json.tmp");
        Files.writeString(temporary, Json.stringify(value), StandardCharsets.UTF_8);
        try { Files.move(temporary, file, java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE); }
        catch (java.nio.file.AtomicMoveNotSupportedException error) { Files.move(temporary, file, java.nio.file.StandardCopyOption.REPLACE_EXISTING); }
    }
    private static void json(HttpExchange exchange, int status, Object value) throws IOException {
        byte[] body = Json.stringify(value).getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=UTF-8");
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.sendResponseHeaders(status, body.length); exchange.getResponseBody().write(body); exchange.close();
    }

    private static final class BadRequest extends RuntimeException {
        final int status;
        BadRequest(int status, String message) { super(message); this.status = status; }
    }

    private static final class Json {
        private final String source; private int at;
        private Json(String source) { this.source = source; }
        static Object parse(String source) { Json parser = new Json(source); Object value = parser.value(); parser.space(); if (parser.at != source.length()) throw new IllegalArgumentException("Trailing JSON"); return value; }
        static String stringify(Object value) { StringBuilder out = new StringBuilder(); append(out, value); return out.toString(); }
        private static void append(StringBuilder out, Object value) {
            if (value == null) out.append("null");
            else if (value instanceof String text) quote(out, text);
            else if (value instanceof Number || value instanceof Boolean) out.append(value);
            else if (value instanceof Map<?, ?> map) { out.append('{'); boolean first = true; for (Map.Entry<?, ?> entry : map.entrySet()) { if (!first) out.append(','); first = false; quote(out, String.valueOf(entry.getKey())); out.append(':'); append(out, entry.getValue()); } out.append('}'); }
            else if (value instanceof Iterable<?> list) { out.append('['); boolean first = true; for (Object item : list) { if (!first) out.append(','); first = false; append(out, item); } out.append(']'); }
            else quote(out, String.valueOf(value));
        }
        private static void quote(StringBuilder out, String text) { out.append('"'); for (int i = 0; i < text.length(); i++) { char c = text.charAt(i); switch (c) { case '"' -> out.append("\\\""); case '\\' -> out.append("\\\\"); case '\b' -> out.append("\\b"); case '\f' -> out.append("\\f"); case '\n' -> out.append("\\n"); case '\r' -> out.append("\\r"); case '\t' -> out.append("\\t"); default -> { if (c < 0x20) out.append(String.format("\\u%04x", (int)c)); else out.append(c); } } } out.append('"'); }
        private Object value() { space(); if (at >= source.length()) throw new IllegalArgumentException("Missing value"); char c = source.charAt(at); if (c == '"') return string(); if (c == '{') return object(); if (c == '[') return array(); if (source.startsWith("true", at)) { at += 4; return true; } if (source.startsWith("false", at)) { at += 5; return false; } if (source.startsWith("null", at)) { at += 4; return null; } return number(); }
        private Map<String, Object> object() { at++; Map<String, Object> result = new LinkedHashMap<>(); space(); if (take('}')) return result; do { space(); if (at >= source.length() || source.charAt(at) != '"') throw new IllegalArgumentException("Expected key"); String key = string(); space(); expect(':'); result.put(key, value()); space(); if (take('}')) return result; expect(','); } while (true); }
        private List<Object> array() { at++; List<Object> result = new ArrayList<>(); space(); if (take(']')) return result; do { result.add(value()); space(); if (take(']')) return result; expect(','); } while (true); }
        private String string() { expect('"'); StringBuilder result = new StringBuilder(); while (at < source.length()) { char c = source.charAt(at++); if (c == '"') return result.toString(); if (c == '\\') { if (at >= source.length()) throw new IllegalArgumentException("Bad escape"); char escaped = source.charAt(at++); switch (escaped) { case '"', '\\', '/' -> result.append(escaped); case 'b' -> result.append('\b'); case 'f' -> result.append('\f'); case 'n' -> result.append('\n'); case 'r' -> result.append('\r'); case 't' -> result.append('\t'); case 'u' -> { if (at + 4 > source.length()) throw new IllegalArgumentException("Bad unicode"); result.append((char)Integer.parseInt(source.substring(at, at + 4), 16)); at += 4; } default -> throw new IllegalArgumentException("Bad escape"); } } else result.append(c); } throw new IllegalArgumentException("Unclosed string"); }
        private Number number() { int start = at; if (take('-')) {} while (at < source.length() && Character.isDigit(source.charAt(at))) at++; if (take('.')) while (at < source.length() && Character.isDigit(source.charAt(at))) at++; if (at < source.length() && (source.charAt(at) == 'e' || source.charAt(at) == 'E')) { at++; if (at < source.length() && (source.charAt(at) == '+' || source.charAt(at) == '-')) at++; while (at < source.length() && Character.isDigit(source.charAt(at))) at++; } if (start == at) throw new IllegalArgumentException("Bad number"); return Double.valueOf(source.substring(start, at)); }
        private void space() { while (at < source.length() && Character.isWhitespace(source.charAt(at))) at++; }
        private boolean take(char expected) { if (at < source.length() && source.charAt(at) == expected) { at++; return true; } return false; }
        private void expect(char expected) { if (!take(expected)) throw new IllegalArgumentException("Expected " + expected); }
    }
}
