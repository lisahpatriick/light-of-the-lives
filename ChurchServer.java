import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDateTime;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

public final class ChurchServer {
    private static final Path ROOT = Path.of("").toAbsolutePath().normalize();
    private static final Path DATA = dataDirectory();
    private static final int MAX_BODY = 16_384;
    private static final int MAX_CHAT_BODY = 1_000_000;
    private static final int MAX_CHAT_IMAGE_BYTES = 200_000;
    private static final Map<String, String> MEMBER_SESSIONS = new ConcurrentHashMap<>();
    private static final Map<String, AdminSession> ADMIN_SESSIONS = new ConcurrentHashMap<>();
    private static final int ADMIN_PASSWORD_ITERATIONS = 210_000;

    public static void main(String[] args) throws Exception {
        Files.createDirectories(DATA);
        if (args.length > 0 && args[0].equals("--prepare-password")) {
            if (adminSetupRequired()) System.out.print(prepareAdminPassword());
            return;
        }
        if (adminSetupRequired() && System.getenv("CHURCH_ADMIN_PASSWORD") == null
            && !Files.exists(DATA.resolve("admin.key"))) {
            System.out.println("Nenosiri la usanidi wa msimamizi: " + prepareAdminPassword());
        }
        int port = serverPort();
        String bindAddress = System.getenv().getOrDefault("BIND_ADDRESS", "127.0.0.1");
        HttpServer server = HttpServer.create(new InetSocketAddress(bindAddress, port), 0);
        server.createContext("/", ChurchServer::handle);
        server.setExecutor(Executors.newFixedThreadPool(Math.max(4, Runtime.getRuntime().availableProcessors())));
        server.start();
        System.out.println("Mfumo wa kanisa unaendelea kwenye " + bindAddress + ":" + port + ".");
    }

    private static void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();
        try {
            if (path.startsWith("/api/")) {
                handleApi(exchange, path, method);
                return;
            }
            if (path.equals("/robots.txt") && method.equals("GET")) {
                serveRobots(exchange);
                return;
            }
            if (path.equals("/sitemap.xml") && method.equals("GET")) {
                serveSitemap(exchange);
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
        if (path.equals("/api/groups") && method.equals("GET")) {
            json(exchange, 200, readStore("groups")); return;
        }
        if (path.equals("/api/attendance") && method.equals("GET")) {
            if (memberId(exchange) == null) {
                json(exchange, 401, Map.of("message", "Ingia kwenye akaunti yako kuona mahudhurio."));
                return;
            }
            json(exchange, 200, readStore("attendance")); return;
        }
        if (path.equals("/api/member/logout") && method.equals("POST")) {
            String token = sessionToken(exchange);
            if (token != null) MEMBER_SESSIONS.remove(token);
            exchange.getResponseHeaders().add("Set-Cookie", "memberSession=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict" + secureCookieAttribute());
            json(exchange, 200, Map.of("message", "Umetoka kwenye akaunti."));
            return;
        }
        if (path.equals("/api/member/login") && method.equals("POST")) {
            memberLogin(exchange, formFields(exchange)); return;
        }
        if (path.equals("/api/member/register") && method.equals("POST")) {
            memberRegister(exchange, formFields(exchange)); return;
        }
        if (path.equals("/api/member/password") && method.equals("POST")) {
            String id = memberId(exchange);
            if (id == null) {
                json(exchange, 401, Map.of("message", "Ingia tena kwenye akaunti yako."));
                return;
            }
            memberChangePassword(exchange, formFields(exchange), id); return;
        }
        if (path.equals("/api/member/sms") && method.equals("POST")) {
            String id = memberId(exchange);
            if (id == null) {
                json(exchange, 401, Map.of("message", "Ingia tena kwenye akaunti yako."));
                return;
            }
            memberSmsPreference(exchange, formFields(exchange), id); return;
        }
        if (path.equals("/api/member/contacts") && method.equals("GET")) {
            String id = memberId(exchange);
            if (id == null) {
                json(exchange, 401, Map.of("message", "Ingia tena kwenye akaunti yako."));
                return;
            }
            json(exchange, 200, memberContacts(id));
            return;
        }
        if (path.equals("/api/member/chat/conversations/delete") && method.equals("POST")) {
            String id = memberId(exchange);
            if (id == null) {
                json(exchange, 401, Map.of("message", "Ingia tena kwenye akaunti yako."));
                return;
            }
            deleteChatConversations(exchange, formFields(exchange), id);
            return;
        }
        if (path.startsWith("/api/member/chat/media/")) {
            String id = memberId(exchange);
            if (id == null) {
                json(exchange, 401, Map.of("message", "Ingia tena kwenye akaunti yako."));
                return;
            }
            String messageId = path.substring("/api/member/chat/media/".length());
            if (!method.equals("GET")) {
                json(exchange, 405, Map.of("message", "Njia hii haitumiki."));
                return;
            }
            serveChatImage(exchange, messageId, id);
            return;
        }
        if (path.equals("/api/member/chat") || path.equals("/api/member/chat/edit") || path.equals("/api/member/chat/delete")) {
            String id = memberId(exchange);
            if (id == null) {
                json(exchange, 401, Map.of("message", "Ingia tena kwenye akaunti yako."));
                return;
            }
            if (path.equals("/api/member/chat") && method.equals("GET")) {
                json(exchange, 200, recentChatMessages(id, queryField(exchange.getRequestURI(), "withMemberId")));
            } else if (method.equals("POST") && path.equals("/api/member/chat")) {
                sendChatMessage(exchange, chatFields(exchange), id);
            } else if (method.equals("POST") && path.equals("/api/member/chat/edit")) {
                editChatMessage(exchange, formFields(exchange), id);
            } else if (method.equals("POST") && path.equals("/api/member/chat/delete")) {
                deleteChatMessage(exchange, formFields(exchange), id);
            } else {
                json(exchange, 405, Map.of("message", "Njia hii haitumiki."));
            }
            return;
        }
        if (path.equals("/api/member/dashboard") && method.equals("GET")) {
            if (memberId(exchange) == null) {
                json(exchange, 401, Map.of("message", "Ingia tena kwenye dashibodi."));
                return;
            }
            json(exchange, 200, Map.of("count", readStore("members").size())); return;
        }
        if (path.equals("/api/contact") && method.equals("POST")) {
            Map<String, String> fields = formFields(exchange);
            String name = field(fields, "name"), phone = field(fields, "phone"), message = field(fields, "message");
            String category = field(fields, "category");
            if (category.isEmpty()) category = "ujumbe";
            if (name.isEmpty() || phone.isEmpty() || message.isEmpty()) throw new BadRequest(400, "Jaza sehemu zote zilizohitajika.");
            if (!Set.of("maombi", "maoni", "ujumbe").contains(category)) throw new BadRequest(400, "Aina ya ujumbe si sahihi.");
            if (name.length() > 100 || phone.length() > 40 || message.length() > 4000) throw new BadRequest(400, "Ujumbe ni mrefu kuliko inavyoruhusiwa.");
            List<Object> messages = readStore("messages");
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", newId()); item.put("name", name); item.put("phone", phone); item.put("message", message); item.put("category", category);
            item.put("createdAt", LocalDateTime.now().withNano(0).toString()); item.put("handled", false);
            messages.add(0, item); writeStore("messages", messages);
            json(exchange, 200, Map.of("message", "Asante. Ujumbe wako umepokelewa.")); return;
        }
        if (!path.startsWith("/api/admin/")) { json(exchange, 404, Map.of("message", "Sehemu haijapatikana.")); return; }
        if (path.equals("/api/admin/status") && method.equals("GET")) {
            json(exchange, 200, Map.of("setupRequired", adminSetupRequired()));
            return;
        }
        if (path.equals("/api/admin/setup") && method.equals("POST")) {
            registerFirstAdmin(exchange, formFields(exchange));
            return;
        }
        if (path.equals("/api/admin/login") && method.equals("POST")) {
            adminLogin(exchange, formFields(exchange));
            return;
        }
        if (path.equals("/api/admin/logout") && method.equals("POST")) {
            String token = adminSessionToken(exchange);
            if (token != null) ADMIN_SESSIONS.remove(token);
            exchange.getResponseHeaders().add("Set-Cookie", "adminSession=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict" + secureCookieAttribute());
            json(exchange, 200, Map.of("message", "Umetoka kwenye usimamizi."));
            return;
        }
        String adminId = adminSessionId(exchange);
        Map<String, Object> admin = findAdminById(adminId);
        if (admin == null) {
            json(exchange, 401, Map.of("message", "Ingia tena kwenye usimamizi."));
            return;
        }
        if (path.equals("/api/admin/session") && method.equals("GET")) {
            json(exchange, 200, Map.of("admin", publicAdminAccount(admin)));
            return;
        }
        if (path.equals("/api/admin/users") && method.equals("GET")) {
            if (!"owner".equals(admin.get("role"))) {
                json(exchange, 403, Map.of("message", "Msimamizi mkuu pekee ndiye anayeweza kuona orodha ya admin."));
                return;
            }
            json(exchange, 200, publicAdminAccounts());
            return;
        }
        if (path.equals("/api/admin/users/add") && method.equals("POST")) {
            if (!"owner".equals(admin.get("role"))) {
                json(exchange, 403, Map.of("message", "Msimamizi mkuu pekee ndiye anayeweza kuongeza admin."));
                return;
            }
            addAdmin(exchange, formFields(exchange));
            return;
        }
        if (path.equals("/api/admin/messages") && method.equals("GET")) { json(exchange, 200, readStore("messages")); return; }
        if (path.equals("/api/admin/members") && method.equals("GET")) { json(exchange, 200, readStore("members")); return; }
        if (path.equals("/api/admin/groups") && method.equals("GET")) { json(exchange, 200, readStore("groups")); return; }
        if (path.equals("/api/admin/attendance") && method.equals("GET")) { json(exchange, 200, readStore("attendance")); return; }
        if (path.equals("/api/admin/sms") && method.equals("GET")) { json(exchange, 200, readStore("sms")); return; }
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
            case "/api/admin/password/change" -> changeAdminPassword(exchange, fields, adminId);
            case "/api/admin/sms/send" -> sendSms(exchange, fields);
            default -> json(exchange, 404, Map.of("message", "Sehemu haijapatikana."));
        }
    }

    private static synchronized void registerFirstAdmin(HttpExchange exchange, Map<String, String> fields) throws IOException {
        if (!adminSetupRequired()) throw new BadRequest(409, "Usajili wa awali umefungwa tayari.");
        String bootstrapPassword = field(fields, "bootstrapPassword");
        String fullName = field(fields, "fullName");
        String username = field(fields, "username");
        String password = field(fields, "password");
        if (bootstrapPassword.isEmpty() || bootstrapPassword.length() > 256 || fullName.isEmpty() || fullName.length() > 100
            || !validAdminUsername(username) || password.length() < 8 || password.length() > 128) {
            throw new BadRequest(400, "Jaza taarifa zote; jina la mtumiaji liwe herufi 3-40 na nenosiri liwe na herufi angalau 8.");
        }
        String expected = adminPassword();
        if (expected.isEmpty() || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), bootstrapPassword.getBytes(StandardCharsets.UTF_8))) {
            throw new BadRequest(401, "Nenosiri la usanidi si sahihi.");
        }
        if (!password.equals(field(fields, "confirmPassword"))) throw new BadRequest(400, "Nenosiri na uthibitisho wake havifanani.");

        List<Object> accounts = readStore("admin-users");
        if (!accounts.isEmpty()) throw new BadRequest(409, "Msimamizi mkuu tayari amesajiliwa.");
        accounts.add(newAdminAccount(fullName, username, password, "owner"));
        writeStore("admin-users", accounts);
        Files.createDirectories(DATA);
        Files.writeString(DATA.resolve("admin.setup-complete"), LocalDateTime.now().withNano(0).toString(), StandardCharsets.UTF_8);
        json(exchange, 200, Map.of("message", "Usajili wa awali umekamilika. Ingia kwa jina la mtumiaji na nenosiri uliloweka."));
    }

    private static void adminLogin(HttpExchange exchange, Map<String, String> fields) throws IOException {
        if (adminSetupRequired()) throw new BadRequest(409, "Sajili kwanza msimamizi mkuu kwa kutumia nenosiri la usanidi.");
        String username = field(fields, "username").trim().replaceAll("\\s+", " ");
        String password = field(fields, "password");
        if (username.isEmpty() || password.isEmpty() || password.length() > 128) throw new BadRequest(400, "Weka jina la mtumiaji na nenosiri sahihi.");
        for (Object value : readStore("admin-users")) {
            if (!(value instanceof Map<?, ?> account)) continue;
            String savedUsername = String.valueOf(account.get("username") == null ? "" : account.get("username")).trim();
            String fullName = String.valueOf(account.get("fullName") == null ? "" : account.get("fullName")).trim().replaceAll("\\s+", " ");
            if ((savedUsername.equalsIgnoreCase(username) || fullName.equalsIgnoreCase(username)) && verifyAdminPassword(password, account)) {
                String id = String.valueOf(account.get("id"));
                issueAdminSession(exchange, id);
                json(exchange, 200, Map.of("admin", publicAdminAccount(account)));
                return;
            }
        }
        throw new BadRequest(401, "Jina la mtumiaji au nenosiri si sahihi.");
    }

    private static synchronized void addAdmin(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String fullName = field(fields, "fullName");
        String username = field(fields, "username");
        String password = field(fields, "password");
        if (fullName.isEmpty() || fullName.length() > 100 || !validAdminUsername(username) || password.length() < 8 || password.length() > 128) {
            throw new BadRequest(400, "Jaza taarifa zote; jina la mtumiaji liwe herufi 3-40 na nenosiri liwe na herufi angalau 8.");
        }
        if (!password.equals(field(fields, "confirmPassword"))) throw new BadRequest(400, "Nenosiri na uthibitisho wake havifanani.");
        List<Object> accounts = readStore("admin-users");
        if (accounts.stream().anyMatch(value -> value instanceof Map<?, ?> account
            && String.valueOf(account.get("username")).equalsIgnoreCase(username))) {
            throw new BadRequest(409, "Jina hili la mtumiaji tayari limetumika.");
        }
        accounts.add(newAdminAccount(fullName, username, password, "admin"));
        writeStore("admin-users", accounts);
        json(exchange, 200, Map.of("message", "Admin mpya ameongezwa."));
    }

    private static boolean validAdminUsername(String username) {
        return username.matches("[A-Za-z0-9._-]{3,40}");
    }

    private static Map<String, Object> newAdminAccount(String fullName, String username, String password, String role) {
        Map<String, Object> account = new LinkedHashMap<>();
        account.put("id", newId());
        account.put("fullName", fullName);
        account.put("username", username);
        account.put("role", role);
        setAdminPassword(account, password);
        account.put("createdAt", LocalDateTime.now().withNano(0).toString());
        return account;
    }

    private static void setAdminPassword(Map<String, Object> account, String password) {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        account.put("passwordSalt", Base64.getEncoder().encodeToString(salt));
        account.put("passwordIterations", ADMIN_PASSWORD_ITERATIONS);
        account.put("passwordHash", deriveAdminPasswordHash(password, salt, ADMIN_PASSWORD_ITERATIONS));
    }

    private static String deriveAdminPasswordHash(String password, byte[] salt, int iterations) {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, iterations, 256);
        try {
            byte[] hash = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
            return Base64.getEncoder().encodeToString(hash);
        } catch (GeneralSecurityException error) {
            throw new IllegalStateException("Haikuwezekana kulinda nenosiri la admin.", error);
        } finally {
            spec.clearPassword();
        }
    }

    private static boolean verifyAdminPassword(String password, Map<?, ?> account) {
        try {
            byte[] salt = Base64.getDecoder().decode(String.valueOf(account.get("passwordSalt")));
            byte[] expected = Base64.getDecoder().decode(String.valueOf(account.get("passwordHash")));
            int iterations = account.get("passwordIterations") instanceof Number value
                ? value.intValue() : ADMIN_PASSWORD_ITERATIONS;
            if (iterations < 100_000 || iterations > 1_000_000) return false;
            byte[] actual = Base64.getDecoder().decode(deriveAdminPasswordHash(password, salt, iterations));
            return MessageDigest.isEqual(expected, actual);
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    private static Map<String, Object> findAdminById(String id) throws IOException {
        if (id == null) return null;
        for (Object value : readStore("admin-users")) {
            if (value instanceof Map<?, ?> account && id.equals(account.get("id"))) {
                Map<String, Object> result = new LinkedHashMap<>();
                account.forEach((key, item) -> result.put(String.valueOf(key), item));
                return result;
            }
        }
        return null;
    }

    private static Map<String, Object> publicAdminAccount(Map<?, ?> account) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", account.get("id"));
        result.put("fullName", account.get("fullName"));
        result.put("username", account.get("username"));
        result.put("role", account.get("role"));
        result.put("createdAt", account.get("createdAt"));
        return result;
    }

    private static List<Object> publicAdminAccounts() throws IOException {
        List<Object> result = new ArrayList<>();
        for (Object value : readStore("admin-users")) {
            if (value instanceof Map<?, ?> account) result.add(publicAdminAccount(account));
        }
        return result;
    }

    private static String adminSessionId(HttpExchange exchange) throws IOException {
        String token = adminSessionToken(exchange);
        if (token == null) return null;
        AdminSession session = ADMIN_SESSIONS.get(token);
        if (session == null) return null;
        if (session.expiresAt() < System.currentTimeMillis() || findAdminById(session.adminId()) == null) {
            ADMIN_SESSIONS.remove(token);
            return null;
        }
        return session.adminId();
    }

    private static String adminSessionToken(HttpExchange exchange) {
        return cookieToken(exchange, "adminSession");
    }

    private static void issueAdminSession(HttpExchange exchange, String adminId) {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        long expiresAt = System.currentTimeMillis() + 8L * 60 * 60 * 1000;
        ADMIN_SESSIONS.put(token, new AdminSession(adminId, expiresAt));
        exchange.getResponseHeaders().add("Set-Cookie", "adminSession=" + token + "; Path=/; Max-Age=28800; HttpOnly; SameSite=Strict" + secureCookieAttribute());
    }

    private record AdminSession(String adminId, long expiresAt) {}

    private static void memberLogin(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String phone = field(fields, "phone"), password = field(fields, "password");
        if (phone.isEmpty() || password.isEmpty()) throw new BadRequest(400, "Weka namba ya simu na nenosiri.");
        String normalizedPhone = normalizePhone(phone);
        if (normalizedPhone.isEmpty()) throw new BadRequest(400, "Weka namba sahihi ya simu.");
        for (Object value : readStore("members")) {
            if (!(value instanceof Map<?, ?> member)) continue;
            String storedPhone = String.valueOf(member.get("phone") == null ? "" : member.get("phone"));
            String hash = String.valueOf(member.get("passwordHash") == null ? "" : member.get("passwordHash"));
            if (normalizePhone(storedPhone).equals(normalizedPhone) && !hash.isEmpty() && hash.equals(passwordHash(password))) {
                issueMemberSession(exchange, String.valueOf(member.get("id")));
                Map<String, Object> session = new LinkedHashMap<>();
                session.put("id", member.get("id"));
                session.put("fullName", member.get("fullName"));
                session.put("phone", member.get("phone"));
                session.put("status", member.get("status"));
                session.put("smsEnabled", member.get("smsEnabled") != null ? member.get("smsEnabled") : true);
                json(exchange, 200, session);
                return;
            }
        }
        throw new BadRequest(401, "Namba ya simu au nenosiri si sahihi.");
    }

    private static void memberRegister(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String fullName = field(fields, "fullName"), phone = field(fields, "phone"), email = field(fields, "email"), password = field(fields, "password");
        if (fullName.isEmpty() || phone.isEmpty() || password.isEmpty()) throw new BadRequest(400, "Jaza jina, namba ya simu na nenosiri.");
        if (fullName.length() > 100 || phone.length() > 40 || email.length() > 150) throw new BadRequest(400, "Taarifa uliyoweka ni ndefu zaidi ya inavyoruhusiwa.");
        if (password.length() < 6) throw new BadRequest(400, "Nenosiri lazima liwe na herufi angalau 6.");
        if (normalizePhone(phone).isEmpty()) throw new BadRequest(400, "Weka namba sahihi ya simu.");
        List<Object> members = readStore("members");
        for (Object value : members) {
            if (value instanceof Map<?, ?> member && normalizePhone(phone).equals(normalizePhone(String.valueOf(member.get("phone") == null ? "" : member.get("phone"))))) {
                throw new BadRequest(409, "Namba hii ya simu tayari imesajiliwa. Ingia kwenye akaunti yako.");
            }
        }
        Map<String, Object> member = new LinkedHashMap<>();
        member.put("id", newId());
        member.put("fullName", fullName);
        member.put("phone", phone);
        member.put("email", email);
        member.put("groupId", "");
        member.put("joinedAt", LocalDate.now().toString());
        member.put("status", "Mshiriki");
        member.put("smsEnabled", !"false".equals(field(fields, "smsEnabled")));
        member.put("passwordHash", passwordHash(password));
        members.add(0, member);
        writeStore("members", members);
        issueMemberSession(exchange, String.valueOf(member.get("id")));
        Map<String, Object> session = new LinkedHashMap<>();
        session.put("id", member.get("id"));
        session.put("fullName", member.get("fullName"));
        session.put("phone", member.get("phone"));
        session.put("status", member.get("status"));
        session.put("smsEnabled", member.get("smsEnabled"));
        json(exchange, 200, session);
    }

    private static void memberChangePassword(HttpExchange exchange, Map<String, String> fields, String id) throws IOException {
        String oldPassword = field(fields, "oldPassword"), password = field(fields, "password");
        if (id.isEmpty() || oldPassword.isEmpty() || password.length() < 6) throw new BadRequest(400, "Nenosiri jipya lazima liwe na herufi angalau 6.");
        List<Object> members = readStore("members");
        for (Object value : members) {
            if (!(value instanceof Map<?, ?> member) || !id.equals(member.get("id"))) continue;
            String hash = String.valueOf(member.get("passwordHash") == null ? "" : member.get("passwordHash"));
            if (hash.isEmpty() || !hash.equals(passwordHash(oldPassword))) throw new BadRequest(401, "Nenosiri la zamani si sahihi.");
            ((Map<String, Object>) member).put("passwordHash", passwordHash(password));
            writeStore("members", members);
            json(exchange, 200, Map.of("message", "Nenosiri limebadilishwa."));
            return;
        }
        throw new BadRequest(404, "Muumini hajapatikana.");
    }

    private static void memberSmsPreference(HttpExchange exchange, Map<String, String> fields, String id) throws IOException {
        List<Object> members = readStore("members");
        for (Object value : members) {
            if (!(value instanceof Map<?, ?> member) || !id.equals(member.get("id"))) continue;
            ((Map<String, Object>) member).put("smsEnabled", "true".equals(field(fields, "smsEnabled")));
            writeStore("members", members);
            json(exchange, 200, Map.of("message", "Mapendeleo ya SMS yamehifadhiwa."));
            return;
        }
        throw new BadRequest(404, "Muumini hajapatikana.");
    }

    private static List<Object> memberContacts(String memberId) throws IOException {
        List<Object> contacts = new ArrayList<>();
        List<Object> messages = readStore("chat");
        for (Object value : readStore("members")) {
            if (!(value instanceof Map<?, ?> member) || memberId.equals(member.get("id"))) continue;
            String id = String.valueOf(member.get("id") == null ? "" : member.get("id"));
            String fullName = String.valueOf(member.get("fullName") == null ? "" : member.get("fullName"));
            if (id.isBlank() || fullName.isBlank()) continue;
            boolean hasConversation = messages.stream().anyMatch(messageValue ->
                messageValue instanceof Map<?, ?> message
                    && !"community".equals(chatConversationId(message))
                    && canViewChatMessage(message, memberId)
                    && (id.equals(message.get("senderId")) || id.equals(message.get("recipientId")))
                    && !(message.get("hiddenFor") instanceof List<?> hidden && hidden.contains(memberId))
            );
            Map<String, Object> contact = new LinkedHashMap<>();
            contact.put("id", id);
            contact.put("fullName", fullName);
            contact.put("hasConversation", hasConversation);
            contacts.add(contact);
        }
        return contacts;
    }

    private static List<Object> recentChatMessages(String memberId, String withMemberId) throws IOException {
        String conversationId = resolveConversationId(memberId, withMemberId);
        List<Object> stored = readStore("chat");
        List<Object> recent = new ArrayList<>();
        for (Object value : stored) {
            if (!(value instanceof Map<?, ?> message)) continue;
            if (!conversationId.equals(chatConversationId(message))) continue;
            if (!canViewChatMessage(message, memberId)) continue;
            if (message.get("hiddenFor") instanceof List<?> hidden && hidden.contains(memberId)) continue;
            Map<String, Object> visible = new LinkedHashMap<>((Map<String, Object>) message);
            visible.remove("hiddenFor");
            if ("image".equals(message.get("type")) && !Boolean.TRUE.equals(message.get("deleted"))) {
                visible.put("imageUrl", "/api/member/chat/media/" + message.get("id"));
            }
            recent.add(visible);
        }
        return recent.subList(Math.max(0, recent.size() - 100), recent.size());
    }

    private static void sendChatMessage(HttpExchange exchange, Map<String, String> fields, String senderId) throws IOException {
        String message = field(fields, "message");
        String type = field(fields, "type");
        String imageData = field(fields, "imageData");
        String replyToId = field(fields, "replyToId");
        String recipientId = field(fields, "withMemberId");
        String conversationId = resolveConversationId(senderId, recipientId);
        if (type.isEmpty()) type = "text";
        if (!List.of("text", "image", "sticker").contains(type)) throw new BadRequest(400, "Aina ya ujumbe haitumiki.");
        if (message.length() > 2000) throw new BadRequest(400, "Ujumbe hauwezi kuzidi herufi 2000.");
        if (type.equals("text") && message.isEmpty()) throw new BadRequest(400, "Andika ujumbe kwanza.");
        if (type.equals("sticker") && !List.of("🙏🏽", "❤️", "😂", "🥰", "👏🏽", "🙌🏽", "🌹", "🕊️", "✨", "🎉", "😊", "💐").contains(message)) {
            throw new BadRequest(400, "Stika hii haitumiki.");
        }
        String mediaType = "";
        byte[] imageBytes = null;
        if (type.equals("image")) {
            if (imageData.startsWith("data:image/jpeg;base64,")) mediaType = "image/jpeg";
            else if (imageData.startsWith("data:image/png;base64,")) mediaType = "image/png";
            else throw new BadRequest(400, "Picha ya JPEG au PNG pekee ndiyo inaruhusiwa.");
            String encoded = imageData.substring(imageData.indexOf(',') + 1);
            try {
                imageBytes = Base64.getDecoder().decode(encoded);
            } catch (IllegalArgumentException error) {
                throw new BadRequest(400, "Picha haiwezi kusomwa.");
            }
            if (imageBytes.length == 0 || imageBytes.length > MAX_CHAT_IMAGE_BYTES) throw new BadRequest(413, "Picha ni kubwa mno.");
            validateChatImage(imageBytes, mediaType);
        } else if (!imageData.isEmpty()) {
            throw new BadRequest(400, "Picha imeambatanishwa kwenye aina isiyo sahihi.");
        }

        String senderName = null;
        for (Object value : readStore("members")) {
            if (value instanceof Map<?, ?> existing && senderId.equals(existing.get("id"))) {
                senderName = String.valueOf(existing.get("fullName") == null ? "" : existing.get("fullName"));
                break;
            }
        }
        if (senderName == null) throw new BadRequest(401, "Akaunti haipo tena. Ingia upya.");
        List<Object> messages = readStore("chat");
        if (!replyToId.isEmpty() && messages.stream().noneMatch(value ->
            value instanceof Map<?, ?> item
                && replyToId.equals(item.get("id"))
                && conversationId.equals(chatConversationId(item))
                && canViewChatMessage(item, senderId)
        )) {
            throw new BadRequest(400, "Ujumbe unaojibiwa haujapatikana.");
        }

        Map<String, Object> item = new LinkedHashMap<>();
        String messageId = newId();
        item.put("id", messageId);
        item.put("senderId", senderId);
        item.put("senderName", senderName);
        item.put("conversationId", conversationId);
        if (!recipientId.isEmpty()) item.put("recipientId", recipientId);
        item.put("message", message);
        item.put("type", type);
        item.put("createdAt", LocalDateTime.now().withNano(0).toString());
        if (!replyToId.isEmpty()) item.put("replyToId", replyToId);
        Path newImageFile = null;
        if (type.equals("image")) {
            Path directory = DATA.resolve("chat-media");
            String extension = mediaType.equals("image/png") ? ".png" : ".jpg";
            newImageFile = directory.resolve(messageId + extension);
            Files.createDirectories(directory);
            Files.write(newImageFile, imageBytes);
            item.put("mediaType", mediaType);
        }
        messages.add(item);
        List<Object> removed = new ArrayList<>();
        if (messages.size() > 1000) {
            removed.addAll(messages.subList(0, messages.size() - 1000));
            messages = new ArrayList<>(messages.subList(messages.size() - 1000, messages.size()));
        }
        try {
            writeStore("chat", messages);
        } catch (IOException error) {
            if (newImageFile != null) Files.deleteIfExists(newImageFile);
            throw error;
        }
        for (Object old : removed) removeChatImage(old);
        Map<String, Object> response = new LinkedHashMap<>(item);
        if (type.equals("image")) response.put("imageUrl", "/api/member/chat/media/" + messageId);
        json(exchange, 201, response);
    }

    private static void validateChatImage(byte[] bytes, String mediaType) {
        try (ImageInputStream input = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (input == null) throw new BadRequest(400, "Faili la picha si sahihi.");
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new BadRequest(400, "Faili la picha si sahihi.");
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                String format = reader.getFormatName();
                boolean matches = mediaType.equals("image/jpeg") ? format.equalsIgnoreCase("jpeg") || format.equalsIgnoreCase("jpg") : format.equalsIgnoreCase("png");
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (!matches || width < 1 || height < 1 || width > 4000 || height > 4000 || (long) width * height > 8_000_000) {
                    throw new BadRequest(400, "Vipimo au aina ya picha hairuhusiwi.");
                }
            } finally {
                reader.dispose();
            }
        } catch (IOException error) {
            throw new BadRequest(400, "Picha haiwezi kusomwa.");
        }
    }

    private static void serveChatImage(HttpExchange exchange, String messageId, String memberId) throws IOException {
        if (!messageId.matches("[a-f0-9]{32}")) {
            exchange.sendResponseHeaders(404, -1);
            exchange.close();
            return;
        }
        for (Object value : readStore("chat")) {
            if (!(value instanceof Map<?, ?> message) || !messageId.equals(message.get("id"))) continue;
            if (Boolean.TRUE.equals(message.get("deleted"))) break;
            if (!canViewChatMessage(message, memberId)) break;
            if (message.get("hiddenFor") instanceof List<?> hidden && hidden.contains(memberId)) break;
            String mediaType = String.valueOf(message.get("mediaType"));
            String extension = mediaType.equals("image/png") ? ".png" : mediaType.equals("image/jpeg") ? ".jpg" : "";
            if (extension.isEmpty()) break;
            Path imageFile = DATA.resolve("chat-media").resolve(messageId + extension);
            if (!Files.isRegularFile(imageFile)) break;
            byte[] bytes = Files.readAllBytes(imageFile);
            exchange.getResponseHeaders().set("Content-Type", mediaType);
            exchange.getResponseHeaders().set("Cache-Control", "private, no-store");
            exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
            return;
        }
        exchange.sendResponseHeaders(404, -1);
        exchange.close();
    }

    private static void editChatMessage(HttpExchange exchange, Map<String, String> fields, String memberId) throws IOException {
        String id = field(fields, "id"), message = field(fields, "message");
        if (id.isEmpty() || message.isEmpty() || message.length() > 2000) throw new BadRequest(400, "Ujumbe lazima uwe na herufi 1 hadi 2000.");
        List<Object> messages = readStore("chat");
        for (Object value : messages) {
            if (!(value instanceof Map<?, ?> item) || !id.equals(item.get("id"))) continue;
            if (!canViewChatMessage(item, memberId)) throw new BadRequest(404, "Ujumbe haujapatikana.");
            if (!memberId.equals(item.get("senderId"))) throw new BadRequest(403, "Unaweza kuhariri ujumbe wako pekee.");
            if (Boolean.TRUE.equals(item.get("deleted")) || !"text".equals(item.get("type"))) throw new BadRequest(400, "Ujumbe huu hauwezi kuhaririwa.");
            Map<String, Object> mutable = (Map<String, Object>) item;
            mutable.put("message", message);
            mutable.put("editedAt", LocalDateTime.now().withNano(0).toString());
            writeStore("chat", messages);
            json(exchange, 200, Map.of("message", "Ujumbe umehaririwa."));
            return;
        }
        throw new BadRequest(404, "Ujumbe haujapatikana.");
    }

    private static void deleteChatMessage(HttpExchange exchange, Map<String, String> fields, String memberId) throws IOException {
        String id = field(fields, "id"), scope = field(fields, "scope");
        if (id.isEmpty() || !List.of("me", "all").contains(scope)) throw new BadRequest(400, "Chaguo la kufuta si sahihi.");
        List<Object> messages = readStore("chat");
        for (Object value : messages) {
            if (!(value instanceof Map<?, ?> item) || !id.equals(item.get("id"))) continue;
            if (!canViewChatMessage(item, memberId)) throw new BadRequest(404, "Ujumbe haujapatikana.");
            if (Boolean.TRUE.equals(item.get("deleted"))) throw new BadRequest(404, "Ujumbe huu umefutwa tayari.");
            Map<String, Object> mutable = (Map<String, Object>) item;
            Map<String, Object> imageForDeletion = new LinkedHashMap<>(mutable);
            if (scope.equals("all")) {
                if (!memberId.equals(item.get("senderId"))) throw new BadRequest(403, "Unaweza kufuta kwa wote ujumbe wako pekee.");
                mutable.put("deleted", true);
                mutable.put("message", "");
                mutable.remove("replyToId");
                mutable.remove("mediaType");
                mutable.put("type", "deleted");
            } else {
                List<Object> hidden = item.get("hiddenFor") instanceof List<?> existing ? new ArrayList<>(existing) : new ArrayList<>();
                if (!hidden.contains(memberId)) hidden.add(memberId);
                mutable.put("hiddenFor", hidden);
            }
            writeStore("chat", messages);
            if (scope.equals("all")) removeChatImage(imageForDeletion);
            json(exchange, 200, Map.of("message", "Ujumbe umefutwa."));
            return;
        }
        throw new BadRequest(404, "Ujumbe haujapatikana.");
    }

    private static void deleteChatConversations(HttpExchange exchange, Map<String, String> fields, String memberId) throws IOException {
        String rawMemberIds = field(fields, "memberIds");
        if (rawMemberIds.isEmpty()) throw new BadRequest(400, "Chagua mazungumzo ya kufuta.");
        String[] requestedIds = rawMemberIds.split(",");
        if (requestedIds.length > 50) throw new BadRequest(400, "Chagua mazungumzo yasiyozidi 50 kwa mara moja.");
        List<String> conversationIds = new ArrayList<>();
        for (String requestedId : requestedIds) {
            String contactId = requestedId.trim();
            if (contactId.isEmpty()) continue;
            String conversationId = resolveConversationId(memberId, contactId);
            if (!conversationIds.contains(conversationId)) conversationIds.add(conversationId);
        }
        if (conversationIds.isEmpty()) throw new BadRequest(400, "Chagua mazungumzo ya kufuta.");

        List<Object> messages = readStore("chat");
        int hiddenCount = 0;
        for (Object value : messages) {
            if (!(value instanceof Map<?, ?> message)
                || !conversationIds.contains(chatConversationId(message))
                || !canViewChatMessage(message, memberId)
                || message.get("hiddenFor") instanceof List<?> hidden && hidden.contains(memberId)) continue;
            List<Object> hidden = message.get("hiddenFor") instanceof List<?> existing ? new ArrayList<>(existing) : new ArrayList<>();
            hidden.add(memberId);
            ((Map<String, Object>) message).put("hiddenFor", hidden);
            hiddenCount++;
        }
        if (hiddenCount > 0) writeStore("chat", messages);
        json(exchange, 200, Map.of("deletedConversations", conversationIds.size(), "message", "Mazungumzo yamefutwa kwako."));
    }

    private static void removeChatImage(Object value) throws IOException {
        if (!(value instanceof Map<?, ?> message)) return;
        String id = String.valueOf(message.get("id"));
        String mediaType = String.valueOf(message.get("mediaType"));
        String extension = mediaType.equals("image/png") ? ".png" : mediaType.equals("image/jpeg") ? ".jpg" : "";
        if (!extension.isEmpty() && id.matches("[a-f0-9]{32}")) Files.deleteIfExists(DATA.resolve("chat-media").resolve(id + extension));
    }

    private static synchronized void changeAdminPassword(HttpExchange exchange, Map<String, String> fields, String adminId) throws IOException {
        String oldPassword = field(fields, "oldPassword"), password = field(fields, "password");
        if (password.length() < 8 || password.length() > 128) throw new BadRequest(400, "Nenosiri jipya liwe na herufi 8 hadi 128.");
        List<Object> accounts = readStore("admin-users");
        for (int index = 0; index < accounts.size(); index++) {
            Object value = accounts.get(index);
            if (!(value instanceof Map<?, ?> saved) || !adminId.equals(saved.get("id"))) continue;
            if (!verifyAdminPassword(oldPassword, saved)) throw new BadRequest(401, "Nenosiri la zamani si sahihi.");
            Map<String, Object> account = new LinkedHashMap<>();
            saved.forEach((key, item) -> account.put(String.valueOf(key), item));
            setAdminPassword(account, password);
            accounts.set(index, account);
            writeStore("admin-users", accounts);
            json(exchange, 200, Map.of("message", "Nenosiri la msimamizi limebadilishwa."));
            return;
        }
        throw new BadRequest(401, "Akaunti ya msimamizi haipo. Ingia tena.");
    }

    private static void saveAnnouncement(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String title = field(fields, "title"), body = field(fields, "body");
        if (title.isEmpty() || body.isEmpty() || title.length() > 140 || body.length() > 4000) throw new BadRequest(400, "Weka kichwa na maelezo mafupi ya tangazo.");
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("announcements"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("title", title); item.put("body", body); item.put("createdAt", LocalDateTime.now().withNano(0).toString());
        items.add(0, item); writeStore("announcements", items);
        queueSms("The Light: " + title + " - " + body);
        json(exchange, 200, Map.of("message", "Tangazo limehifadhiwa."));
    }

    private static void saveEvent(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String title = field(fields, "title"), date = field(fields, "date"), description = field(fields, "description");
        if (title.isEmpty() || !validDate(date) || title.length() > 140 || description.length() > 2000) throw new BadRequest(400, "Weka jina na tarehe sahihi ya tukio.");
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("events"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("title", title); item.put("date", date); item.put("time", field(fields, "time")); item.put("location", field(fields, "location")); item.put("description", description);
        items.add(item); writeStore("events", items);
        queueSms("The Light: Tukio jipya - " + title + " tarehe " + date + (field(fields, "time").isEmpty() ? "" : ", " + field(fields, "time")));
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
        queueSms("The Light: " + day + " - " + title + ", " + time);
        json(exchange, 200, Map.of("message", "Ratiba imehifadhiwa."));
    }

    private static void saveMember(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String fullName = field(fields, "fullName"), phone = field(fields, "phone"), email = field(fields, "email");
        String groupId = field(fields, "groupId"), joinedAt = field(fields, "joinedAt"), status = field(fields, "status");
        String password = field(fields, "password");
        if (fullName.isEmpty() || phone.isEmpty() || fullName.length() > 100 || phone.length() > 40 || email.length() > 150 || groupId.length() > 64 || !joinedAt.isEmpty() && !validDate(joinedAt)) {
            throw new BadRequest(400, "Kagua jina, simu na tarehe ya kujiunga.");
        }
        if (!groupId.isEmpty() && readStore("groups").stream().noneMatch(item -> item instanceof Map<?, ?> group && groupId.equals(group.get("id")))) throw new BadRequest(400, "Kikundi kilichochaguliwa hakipo.");
        if (!List.of("Mshiriki", "Mwanachama", "Mgeni").contains(status)) status = "Mshiriki";
        String id = field(fields, "id"); if (id.isEmpty()) id = newId();
        List<Object> items = withoutId(readStore("members"), id);
        Map<String, Object> item = new LinkedHashMap<>(); item.put("id", id); item.put("fullName", fullName); item.put("phone", phone); item.put("email", email);
        item.put("groupId", groupId); item.put("joinedAt", joinedAt); item.put("status", status);
        String sms = field(fields, "smsEnabled");
        if (!sms.isEmpty()) item.put("smsEnabled", "true".equals(sms));
        else {
            for (Object value : readStore("members")) {
                if (value instanceof Map<?, ?> existing && id.equals(existing.get("id")) && existing.get("smsEnabled") != null) {
                    item.put("smsEnabled", existing.get("smsEnabled"));
                    break;
                }
            }
        }
        if (!password.isEmpty()) {
            if (password.length() < 6) throw new BadRequest(400, "Nenosiri la muumini lazima liwe na herufi angalau 6.");
            item.put("passwordHash", passwordHash(password));
        } else {
            for (Object value : readStore("members")) {
                if (value instanceof Map<?, ?> existing && id.equals(existing.get("id")) && existing.get("passwordHash") != null) {
                    item.put("passwordHash", existing.get("passwordHash"));
                    break;
                }
            }
        }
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
        queueSms("The Light: Kikundi/Huduma " + name + (day.isEmpty() ? "" : " - " + day + (time.isEmpty() ? "" : " " + time)));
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

    private static void sendSms(HttpExchange exchange, Map<String, String> fields) throws IOException {
        String message = field(fields, "message");
        if (message.isEmpty() || message.length() > 480) throw new BadRequest(400, "Andika ujumbe wa SMS unaotumia herufi 480 au chini.");
        int recipients = queueSms(message);
        json(exchange, 200, Map.of("message", recipients == 0 ? "Hakuna namba za waumini zinazopokea SMS." : "SMS imeandaliwa kwa waumini " + recipients + "."));
    }

    private static int queueSms(String message) throws IOException {
        List<Object> sms = readStore("sms");
        if (message.length() > 480) message = message.substring(0, 477) + "...";
        int recipients = 0;
        for (Object value : readStore("members")) {
            if (!(value instanceof Map<?, ?> member)) continue;
            Object enabled = member.get("smsEnabled");
            if (enabled != null && Boolean.FALSE.equals(enabled)) continue;
            String phone = String.valueOf(member.get("phone") == null ? "" : member.get("phone")).trim();
            if (phone.isEmpty()) continue;
            recipients++;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", newId());
            item.put("phone", phone);
            item.put("message", message);
            item.put("createdAt", LocalDateTime.now().withNano(0).toString());
            item.put("status", deliverSms(phone, message) ? "sent" : "queued");
            sms.add(0, item);
        }
        writeStore("sms", sms);
        return recipients;
    }

    private static boolean deliverSms(String phone, String message) {
        String webhook = System.getenv("CHURCH_SMS_WEBHOOK_URL");
        if (webhook == null || webhook.isBlank()) return false;
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) URI.create(webhook).toURL().openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(3000);
            connection.setReadTimeout(5000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            String token = System.getenv("CHURCH_SMS_WEBHOOK_TOKEN");
            if (token != null && !token.isBlank()) connection.setRequestProperty("Authorization", "Bearer " + token);
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("phone", phone);
            payload.put("message", message);
            byte[] body = Json.stringify(payload).getBytes(StandardCharsets.UTF_8);
            connection.getOutputStream().write(body);
            int status = connection.getResponseCode();
            return status >= 200 && status < 300;
        } catch (Exception error) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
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
        exchange.getResponseHeaders().set("Cache-Control", "no-cache");
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        byte[] bytes = Files.readAllBytes(file);
        exchange.sendResponseHeaders(200, exchange.getRequestMethod().equals("HEAD") ? -1 : bytes.length);
        if (!exchange.getRequestMethod().equals("HEAD")) exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    private static Map<String, String> chatFields(HttpExchange exchange) throws IOException {
        byte[] bytes = exchange.getRequestBody().readNBytes(MAX_CHAT_BODY + 1);
        if (bytes.length > MAX_CHAT_BODY) throw new BadRequest(413, "Picha au ujumbe umevuka ukubwa unaoruhusiwa.");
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

    private static String queryField(URI uri, String name) {
        String query = uri.getRawQuery();
        if (query == null) return "";
        for (String pair : query.split("&")) {
            int split = pair.indexOf('=');
            String key = split < 0 ? pair : pair.substring(0, split);
            if (URLDecoder.decode(key, StandardCharsets.UTF_8).equals(name)) {
                String value = split < 0 ? "" : pair.substring(split + 1);
                return URLDecoder.decode(value, StandardCharsets.UTF_8).trim();
            }
        }
        return "";
    }

    private static String resolveConversationId(String memberId, String withMemberId) throws IOException {
        if (withMemberId.isEmpty()) return "community";
        if (memberId.equals(withMemberId)) throw new BadRequest(400, "Chagua muumini mwingine ili kuanza mazungumzo.");
        boolean memberFound = false;
        boolean contactFound = false;
        for (Object value : readStore("members")) {
            if (!(value instanceof Map<?, ?> item)) continue;
            String id = String.valueOf(item.get("id") == null ? "" : item.get("id"));
            if (memberId.equals(id)) memberFound = true;
            if (withMemberId.equals(id)) contactFound = true;
        }
        if (!memberFound) throw new BadRequest(401, "Akaunti haipo tena. Ingia upya.");
        if (!contactFound) throw new BadRequest(404, "Muumini huyu hajapatikana.");
        String first = memberId.compareTo(withMemberId) < 0 ? memberId : withMemberId;
        String second = memberId.compareTo(withMemberId) < 0 ? withMemberId : memberId;
        return "dm:" + first + ":" + second;
    }

    private static String chatConversationId(Map<?, ?> message) {
        Object conversationId = message.get("conversationId");
        return conversationId instanceof String id && !id.isBlank() ? id : "community";
    }

    private static boolean canViewChatMessage(Map<?, ?> message, String memberId) {
        if ("community".equals(chatConversationId(message))) return true;
        return memberId.equals(message.get("senderId")) || memberId.equals(message.get("recipientId"));
    }

    private static String field(Map<String, String> fields, String name) { return fields.getOrDefault(name, "").trim(); }
    private static boolean validDate(String value) { try { LocalDate.parse(value); return true; } catch (java.time.DateTimeException error) { return false; } }
    private static String newId() { return UUID.randomUUID().toString().replace("-", ""); }
    private static void issueMemberSession(HttpExchange exchange, String memberId) {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder token = new StringBuilder();
        for (byte value : bytes) token.append(String.format("%02x", value & 0xff));
        MEMBER_SESSIONS.put(token.toString(), memberId);
        exchange.getResponseHeaders().add("Set-Cookie", "memberSession=" + token + "; Path=/; HttpOnly; SameSite=Strict" + secureCookieAttribute());
    }
    private static String sessionToken(HttpExchange exchange) {
        return cookieToken(exchange, "memberSession");
    }
    private static String cookieToken(HttpExchange exchange, String name) {
        List<String> cookies = exchange.getRequestHeaders().get("Cookie");
        if (cookies == null) return null;
        for (String cookieHeader : cookies) {
            for (String cookie : cookieHeader.split(";")) {
                String[] pair = cookie.trim().split("=", 2);
                if (pair.length == 2 && pair[0].equals(name)) return pair[1];
            }
        }
        return null;
    }
    private static String memberId(HttpExchange exchange) throws IOException {
        String token = sessionToken(exchange);
        if (token == null) return null;
        String id = MEMBER_SESSIONS.get(token);
        if (id == null) return null;
        boolean exists = readStore("members").stream()
            .anyMatch(value -> value instanceof Map<?, ?> member && id.equals(member.get("id")));
        if (!exists) {
            MEMBER_SESSIONS.remove(token);
            return null;
        }
        return id;
    }
    private static String passwordHash(String password) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(password.getBytes(StandardCharsets.UTF_8));
            StringBuilder value = new StringBuilder();
            for (byte item : digest) value.append(String.format("%02x", item & 0xff));
            return value.toString();
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException("SHA-256 haipatikani.", error);
        }
    }
    private static String normalizePhone(String phone) {
        String digits = phone.replaceAll("\\D", "");
        if (digits.startsWith("00")) digits = digits.substring(2);
        if (digits.startsWith("255") && digits.length() == 12) return "0" + digits.substring(3);
        if (digits.length() == 9 && digits.matches("[6-9]\\d{8}")) return "0" + digits;
        return digits;
    }
    private static synchronized boolean adminSetupRequired() throws IOException {
        return !Files.exists(DATA.resolve("admin.setup-complete")) && readStore("admin-users").isEmpty();
    }
    private static Path dataDirectory() {
        String configured = System.getenv("CHURCH_DATA_DIR");
        return configured == null || configured.isBlank()
            ? ROOT.resolve("data")
            : Path.of(configured).toAbsolutePath().normalize();
    }
    private static int serverPort() {
        String configured = System.getenv().getOrDefault("PORT", "8001");
        try {
            int port = Integer.parseInt(configured);
            if (port < 1 || port > 65535) throw new NumberFormatException();
            return port;
        } catch (NumberFormatException error) {
            throw new IllegalStateException("PORT lazima iwe namba kati ya 1 na 65535.", error);
        }
    }
    private static String secureCookieAttribute() {
        return Boolean.parseBoolean(System.getenv().getOrDefault("CHURCH_SECURE_COOKIES", "false")) ? "; Secure" : "";
    }
    private static synchronized String prepareAdminPassword() throws IOException {
        Files.createDirectories(DATA);
        Path key = DATA.resolve("admin.key");
        if (!Files.exists(key)) {
            byte[] bytes = new byte[10];
            new SecureRandom().nextBytes(bytes);
            StringBuilder value = new StringBuilder();
            for (byte item : bytes) value.append(String.format("%02x", item & 0xff));
            Files.writeString(key, value.toString(), StandardCharsets.UTF_8);
        }
        return adminPassword();
    }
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
    private static void serveRobots(HttpExchange exchange) throws IOException {
        String baseUrl = publicBaseUrl();
        String body = "User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /dashboard.html\nDisallow: /member-dashboard.html\n";
        if (!baseUrl.isEmpty()) body += "Sitemap: " + baseUrl + "/sitemap.xml\n";
        text(exchange, 200, "text/plain; charset=UTF-8", body);
    }
    private static void serveSitemap(HttpExchange exchange) throws IOException {
        String baseUrl = publicBaseUrl();
        if (baseUrl.isEmpty()) {
            json(exchange, 404, Map.of("message", "Sitemap hujawekwa kwa domain ya tovuti."));
            return;
        }
        String body = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
            + "<urlset xmlns=\"https://www.sitemaps.org/schemas/sitemap/0.9\">\n"
            + "  <url><loc>" + baseUrl + "/</loc></url>\n"
            + "</urlset>\n";
        text(exchange, 200, "application/xml; charset=UTF-8", body);
    }
    private static String publicBaseUrl() {
        String value = System.getenv().getOrDefault("PUBLIC_BASE_URL", "").trim();
        return value.matches("https://[A-Za-z0-9.-]+") ? value.replaceAll("/+$", "") : "";
    }
    private static void text(HttpExchange exchange, int status, String contentType, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", contentType);
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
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
