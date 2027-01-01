const loginPanel = document.getElementById("loginPanel");
const registerPanel = document.getElementById("adminRegisterPanel");
const dashboard = document.getElementById("dashboard");
const loginStatus = document.getElementById("loginStatus");
const registerStatus = document.getElementById("registerStatus");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("adminRegisterForm");
const adminCreateForm = document.getElementById("adminCreateForm");
const announcementForm = document.getElementById("announcementForm");
const eventForm = document.getElementById("eventForm");
const serviceForm = document.getElementById("serviceForm");
const memberForm = document.getElementById("memberForm");
const groupForm = document.getElementById("groupForm");
const attendanceForm = document.getElementById("attendanceForm");
let adminSetupRequired = false;
let currentAdmin = null;
let announcements = [];
let events = [];
let services = [];
let members = [];
let groups = [];
let attendance = [];
let inboxMessages = [];
const apiUrl = (path) => path;
sessionStorage.removeItem("churchAdminPassword");

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

async function adminRequest(path, fields) {
  const options = { credentials: "same-origin" };
  if (fields) {
    options.method = "POST";
    options.headers = { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" };
    options.body = new URLSearchParams(fields);
  }
  const response = await fetch(apiUrl(path), options);
  const result = await response.json();
  if (response.status === 401 && !["/api/admin/login", "/api/admin/setup", "/api/admin/status"].includes(path)) {
    currentAdmin = null;
    showLogin("Kikao kimeisha. Ingia tena.", true);
  }
  if (!response.ok) throw new Error(result.message || "Ombi limekataa ombi.");
  return result;
}

function showLogin(message = "", isError = false) {
  dashboard.hidden = true;
  loginPanel.hidden = adminSetupRequired;
  registerPanel.hidden = !adminSetupRequired;
  if (message) setStatus(adminSetupRequired ? registerStatus : loginStatus, message, isError);
}

function showDashboard() {
  loginPanel.hidden = true;
  registerPanel.hidden = true;
  dashboard.hidden = false;
  document.getElementById("adminUsersLink").hidden = currentAdmin?.role !== "owner";
  document.getElementById("adminUsers").hidden = currentAdmin?.role !== "owner";
  document.getElementById("adminWelcome").textContent = `Umeingia kama ${currentAdmin.fullName} · ${currentAdmin.role === "owner" ? "Msimamizi mkuu" : "Msimamizi"}.`;
}

async function loadDashboard() {
  const [noticeResponse, eventResponse, serviceResponse, messages, memberData, groupData, attendanceData, smsData, adminUsers] = await Promise.all([
    fetch(apiUrl("/api/announcements")), fetch(apiUrl("/api/events")), fetch(apiUrl("/api/services")), adminRequest("/api/admin/messages"), adminRequest("/api/admin/members"), adminRequest("/api/admin/groups"), adminRequest("/api/admin/attendance"), adminRequest("/api/admin/sms"),
    currentAdmin.role === "owner" ? adminRequest("/api/admin/users") : Promise.resolve([])
  ]);
  if (!noticeResponse.ok || !eventResponse.ok || !serviceResponse.ok) throw new Error("Taarifa hazikuweza kupakiwa.");
  announcements = await noticeResponse.json();
  events = await eventResponse.json();
  services = await serviceResponse.json();
  members = memberData;
  groups = groupData;
  attendance = attendanceData;
  inboxMessages = messages;
  renderSms(smsData);
  renderAnnouncements();
  renderEvents();
  renderServices();
  renderMembers();
  renderGroups();
  renderAttendance();
  renderMessages(messages);
  renderAdminUsers(adminUsers);
  updateAdminOverview();
  showDashboard();
}

function dateLabel(value) {
  if (!value) return "";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat("sw-TZ", { dateStyle: "medium" }).format(date);
}

function updateAdminOverview() {
  const counts = {
    adminMemberCount: members.length,
    adminServiceCount: services.length,
    adminEventCount: events.length,
    adminMessageCount: inboxMessages.filter((item) => !item.handled).length
  };
  Object.entries(counts).forEach(([id, value]) => {
    document.getElementById(id).textContent = value.toLocaleString("sw-TZ");
  });
}

function renderAdminUsers(items) {
  const list = document.getElementById("adminUserList");
  list.replaceChildren();
  if (currentAdmin?.role !== "owner") return;
  if (!items.length) return showEmpty(list, "Bado hakuna admin wengine walioongezwa.");
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "managed-item";
    const created = document.createElement("time");
    created.textContent = `${item.role === "owner" ? "Msimamizi mkuu" : "Admin"} · ${dateLabel(item.createdAt)}`;
    const name = document.createElement("h3");
    name.textContent = item.fullName;
    const username = document.createElement("p");
    username.textContent = `Jina la mtumiaji: ${item.username}`;
    card.append(created, name, username);
    list.append(card);
  });
}

function renderAnnouncements() {
  const list = document.getElementById("announcementList");
  list.replaceChildren();
  if (!announcements.length) return showEmpty(list, "Bado hakuna matangazo yaliyowekwa.");
  announcements.forEach((item) => {
    const card = document.createElement("article");
    card.className = "managed-item";
    const date = document.createElement("time"); date.textContent = dateLabel(item.createdAt);
    const title = document.createElement("h3"); title.textContent = item.title;
    const body = document.createElement("p"); body.textContent = item.body;
    card.append(date, title, body, makeActions(
      () => fillForm(announcementForm, item),
      async () => { await adminRequest("/api/admin/announcements/delete", { id: item.id }); await refreshContent(); }
    ));
    list.append(card);
  });
}

function renderEvents() {
  const list = document.getElementById("eventList");
  list.replaceChildren();
  if (!events.length) return showEmpty(list, "Bado hakuna matukio yaliyowekwa.");
  events.forEach((item) => {
    const card = document.createElement("article");
    card.className = "managed-item";
    const date = document.createElement("time"); date.textContent = [dateLabel(item.date), item.time].filter(Boolean).join(" · ");
    const title = document.createElement("h3"); title.textContent = item.title;
    const details = document.createElement("p"); details.textContent = [item.location, item.description].filter(Boolean).join(" — ");
    card.append(date, title, details, makeActions(
      () => fillForm(eventForm, item),
      async () => { await adminRequest("/api/admin/events/delete", { id: item.id }); await refreshContent(); }
    ));
    list.append(card);
  });
}

function renderServices() {
  const list = document.getElementById("serviceList");
  list.replaceChildren();
  if (!services.length) return showEmpty(list, "Bado hakuna ratiba ya ibada iliyowekwa.");
  services.forEach((item) => {
    const card = document.createElement("article");
    card.className = "managed-item";
    const day = document.createElement("time"); day.textContent = `${item.day} · ${item.time}`;
    const title = document.createElement("h3"); title.textContent = item.title;
    const description = document.createElement("p"); description.textContent = item.description || "";
    card.append(day, title, description, makeActions(
      () => fillForm(serviceForm, item),
      async () => { await adminRequest("/api/admin/services/delete", { id: item.id }); await refreshContent(); }
    ));
    list.append(card);
  });
}

function renderMembers() {
  const list = document.getElementById("memberList");
  list.replaceChildren();
  const query = document.getElementById("memberSearch").value.trim().toLocaleLowerCase("sw-TZ");
  const filtered = members.filter((item) => {
    const group = groups.find((entry) => entry.id === item.groupId);
    return [item.fullName, item.phone, item.email, group?.name, item.ministry, item.status].join(" ").toLocaleLowerCase("sw-TZ").includes(query);
  });
  if (!members.length) return showEmpty(list, "Bado hakuna waumini waliosajiliwa.");
  if (!filtered.length) return showEmpty(list, "Hakuna muumini anayelingana na utafutaji huu.");
  filtered.forEach((item) => {
    const card = document.createElement("article");
    card.className = "managed-item";
    const meta = document.createElement("time");
    const group = groups.find((entry) => entry.id === item.groupId);
    meta.textContent = [item.status, group?.name || item.ministry, item.joinedAt ? dateLabel(item.joinedAt) : ""].filter(Boolean).join(" · ");
    const title = document.createElement("h3"); title.textContent = item.fullName;
    const contact = document.createElement("p"); contact.textContent = [item.phone, item.email].filter(Boolean).join(" · ");
    card.append(meta, title, contact, makeActions(
      () => fillForm(memberForm, item),
      async () => { await adminRequest("/api/admin/members/delete", { id: item.id }); await refreshMembers(); }
    ));
    list.append(card);
  });
}

function renderGroups() {
  const list = document.getElementById("groupList");
  const select = document.getElementById("memberGroup");
  const selectedId = select.value;
  list.replaceChildren();
  select.replaceChildren(new Option("Hakuna kilichochaguliwa", ""));
  groups.forEach((item) => select.add(new Option(item.name, item.id)));
  select.value = selectedId;
  if (!groups.length) return showEmpty(list, "Bado hakuna vikundi au huduma zilizosajiliwa.");
  groups.forEach((item) => {
    const card = document.createElement("article");
    card.className = "managed-item";
    const meta = document.createElement("time");
    meta.textContent = [item.day, item.time, item.location].filter(Boolean).join(" · ");
    const title = document.createElement("h3"); title.textContent = item.name;
    const details = document.createElement("p"); details.textContent = [item.leader ? `Kiongozi: ${item.leader}` : "", item.description || ""].filter(Boolean).join(" · ");
    card.append(meta, title, details, makeActions(
      () => fillForm(groupForm, item),
      async () => { await adminRequest("/api/admin/groups/delete", { id: item.id }); await refreshGroups(); }
    ));
    list.append(card);
  });
}

function updateAttendanceActivities() {
  const options = document.getElementById("attendanceActivities");
  options.replaceChildren();
  [...new Set([...services.map((item) => item.title), ...events.map((item) => item.title), ...groups.map((item) => item.name)])]
    .filter(Boolean)
    .forEach((title) => options.append(new Option(title, title)));
}

function renderAttendance() {
  const list = document.getElementById("attendanceList");
  const summary = document.getElementById("attendanceSummary");
  updateAttendanceActivities();
  const totals = attendance.reduce((result, item) => {
    result.attendees += Number(item.attendees) || 0;
    result.visitors += Number(item.visitors) || 0;
    return result;
  }, { attendees: 0, visitors: 0 });
  summary.replaceChildren();
  [["Mikutano iliyorekodiwa", attendance.length], ["Waumini", totals.attendees], ["Wageni", totals.visitors]].forEach(([label, value]) => {
    const card = document.createElement("div"); card.className = "attendance-stat";
    const number = document.createElement("strong"); number.textContent = value.toLocaleString("sw-TZ");
    const caption = document.createElement("span"); caption.textContent = label;
    card.append(number, caption); summary.append(card);
  });
  list.replaceChildren();
  if (!attendance.length) return showEmpty(list, "Bado hakuna mahudhurio yaliyorekodiwa.");
  [...attendance].sort((a, b) => b.date.localeCompare(a.date)).forEach((item) => {
    const card = document.createElement("article"); card.className = "managed-item";
    const date = document.createElement("time"); date.textContent = dateLabel(item.date);
    const title = document.createElement("h3"); title.textContent = item.activity;
    const details = document.createElement("p"); details.textContent = `${Number(item.attendees) || 0} waumini · ${Number(item.visitors) || 0} wageni${item.notes ? ` · ${item.notes}` : ""}`;
    card.append(date, title, details, makeActions(
      () => fillForm(attendanceForm, item),
      async () => { await adminRequest("/api/admin/attendance/delete", { id: item.id }); await refreshAttendance(); }
    ));
    list.append(card);
  });
}

function makeActions(onEdit, onDelete) {
  const actions = document.createElement("div");
  actions.className = "item-actions";
  const edit = document.createElement("button"); edit.type = "button"; edit.textContent = "Hariri"; edit.addEventListener("click", onEdit);
  const remove = document.createElement("button"); remove.type = "button"; remove.className = "delete"; remove.textContent = "Futa";
  remove.addEventListener("click", async () => {
    if (!window.confirm("Una uhakika unataka kuondoa taarifa hii?")) return;
    try { await onDelete(); } catch (error) { window.alert(error.message); }
  });
  actions.append(edit, remove);
  return actions;
}

function showEmpty(parent, text) {
  const empty = document.createElement("p"); empty.className = "empty-state"; empty.textContent = text; parent.append(empty);
}

function fillForm(form, item) {
  Object.entries(item).forEach(([key, value]) => {
    const field = form.elements.namedItem(key);
    if (field) field.value = value;
  });
  const cancel = form.querySelector(".cancel-edit");
  if (cancel) cancel.hidden = false;
  form.scrollIntoView({ behavior: "smooth", block: "center" });
}

function renderMessages(messages) {
  const list = document.getElementById("messageList");
  list.replaceChildren();
  if (!messages.length) return showEmpty(list, "Hakuna ujumbe mpya.");
  messages.forEach((item) => {
    const card = document.createElement("article");
    card.className = `message-item${item.handled ? " is-handled" : ""}`;
    const category = document.createElement("small");
    category.className = "message-category";
    category.textContent = ({ maombi: "Ombi la maombi", maoni: "Maoni", ujumbe: "Ujumbe" })[item.category] || "Ujumbe";
    const date = document.createElement("time"); date.textContent = dateLabel(item.createdAt);
    const title = document.createElement("h3"); title.textContent = item.name;
    const phone = document.createElement("a"); phone.className = "phone-link"; phone.href = `tel:${item.phone.replace(/[^+\d]/g, "")}`; phone.textContent = item.phone;
    const body = document.createElement("p"); body.textContent = item.message;
    card.append(category, date, title, phone, body);
    if (!item.handled) {
      const actions = document.createElement("div"); actions.className = "item-actions";
      const done = document.createElement("button"); done.type = "button"; done.textContent = "Weka alama: imeshughulikiwa";
      done.addEventListener("click", async () => {
        try { await adminRequest("/api/admin/messages/handled", { id: item.id }); await refreshMessages(); }
        catch (error) { window.alert(error.message); }
      });
      actions.append(done); card.append(actions);
    }
    list.append(card);
  });
}

function renderSms(items) {
  const list = document.getElementById("smsList");
  list.replaceChildren();
  if (!items.length) return showEmpty(list, "Bado hakuna SMS iliyotayarishwa.");
  items.slice(0, 20).forEach((item) => {
    const card = document.createElement("article");
    card.className = "managed-item";
    const date = document.createElement("time");
    date.textContent = `${dateLabel(item.createdAt)} · ${item.status === "sent" ? "Imetumwa" : "Imesubiri gateway"}`;
    const title = document.createElement("h3");
    title.textContent = item.phone;
    const body = document.createElement("p");
    body.textContent = item.message;
    card.append(date, title, body);
    list.append(card);
  });
}

async function refreshContent() {
  const [noticeResponse, eventResponse, serviceResponse] = await Promise.all([fetch(apiUrl("/api/announcements")), fetch(apiUrl("/api/events")), fetch(apiUrl("/api/services"))]);
  announcements = await noticeResponse.json();
  events = await eventResponse.json();
  services = await serviceResponse.json();
  renderAnnouncements(); renderEvents(); renderServices(); updateAttendanceActivities();
  updateAdminOverview();
}

async function refreshMessages() {
  inboxMessages = await adminRequest("/api/admin/messages");
  renderMessages(inboxMessages);
  updateAdminOverview();
}

async function refreshMembers() {
  members = await adminRequest("/api/admin/members");
  renderMembers();
  updateAdminOverview();
}

async function refreshGroups() {
  groups = await adminRequest("/api/admin/groups");
  renderGroups();
  renderMembers();
  updateAdminOverview();
}

async function refreshAttendance() {
  attendance = await adminRequest("/api/admin/attendance");
  renderAttendance();
}

async function saveForm(form, endpoint) {
  const status = form.querySelector(".admin-status");
  try {
    const fields = Object.fromEntries(new FormData(form));
    const result = await adminRequest(endpoint, fields);
    form.reset();
    const cancel = form.querySelector(".cancel-edit");
    if (cancel) cancel.hidden = true;
    setStatus(status, result.message);
    if (endpoint.includes("/members/")) await refreshMembers();
    else if (endpoint.includes("/groups/")) await refreshGroups();
    else if (endpoint.includes("/attendance/")) await refreshAttendance();
    else await refreshContent();
  } catch (error) { setStatus(status, error.message, true); }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const response = await fetch(apiUrl("/api/admin/login"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams(new FormData(loginForm))
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Imeshindikana kuingia.");
    currentAdmin = result.admin;
    await loadDashboard();
    setStatus(loginStatus, "");
  } catch (error) { setStatus(loginStatus, error.message || "Imeshindikana kuingia.", true); }
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(registerForm));
  if (fields.password !== fields.confirmPassword) {
    setStatus(registerStatus, "Nenosiri na uthibitisho wake havifanani.", true);
    return;
  }
  try {
    const response = await fetch(apiUrl("/api/admin/setup"), {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams(fields)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Usajili haukukamilika.");
    adminSetupRequired = false;
    registerForm.reset();
    showLogin(result.message);
  } catch (error) { setStatus(registerStatus, error.message || "Usajili haukukamilika.", true); }
});

adminCreateForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(adminCreateForm));
  const status = adminCreateForm.querySelector(".admin-status");
  if (fields.password !== fields.confirmPassword) {
    setStatus(status, "Nenosiri na uthibitisho wake havifanani.", true);
    return;
  }
  try {
    const result = await adminRequest("/api/admin/users/add", fields);
    adminCreateForm.reset();
    setStatus(status, result.message);
    renderAdminUsers(await adminRequest("/api/admin/users"));
  } catch (error) { setStatus(status, error.message, true); }
});

announcementForm.addEventListener("submit", (event) => { event.preventDefault(); saveForm(announcementForm, "/api/admin/announcements/save"); });
eventForm.addEventListener("submit", (event) => { event.preventDefault(); saveForm(eventForm, "/api/admin/events/save"); });
serviceForm.addEventListener("submit", (event) => { event.preventDefault(); saveForm(serviceForm, "/api/admin/services/save"); });
memberForm.addEventListener("submit", (event) => { event.preventDefault(); saveForm(memberForm, "/api/admin/members/save"); });
groupForm.addEventListener("submit", (event) => { event.preventDefault(); saveForm(groupForm, "/api/admin/groups/save"); });
attendanceForm.addEventListener("submit", (event) => { event.preventDefault(); saveForm(attendanceForm, "/api/admin/attendance/save"); });
document.querySelectorAll(".cancel-edit").forEach((button) => button.addEventListener("click", () => {
  button.closest("form").reset();
  button.hidden = true;
}));
document.getElementById("logoutButton").addEventListener("click", () => {
  fetch(apiUrl("/api/admin/logout"), { method: "POST", credentials: "same-origin" }).catch(() => {});
  currentAdmin = null;
  showLogin();
});
document.getElementById("refreshMessages").addEventListener("click", () => refreshMessages().catch((error) => window.alert(error.message)));
document.getElementById("memberSearch").addEventListener("input", renderMembers);

const smsForm = document.getElementById("smsForm");
smsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = smsForm.querySelector(".admin-status");
  try {
    const result = await adminRequest("/api/admin/sms/send", Object.fromEntries(new FormData(smsForm)));
    smsForm.reset();
    setStatus(status, result.message);
    renderSms(await adminRequest("/api/admin/sms"));
  } catch (error) {
    setStatus(status, error.message, true);
  }
});

const adminPasswordForm = document.getElementById("adminPasswordForm");
adminPasswordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = adminPasswordForm.querySelector(".admin-status");
  try {
    const fields = Object.fromEntries(new FormData(adminPasswordForm));
    const result = await adminRequest("/api/admin/password/change", fields);
    adminPasswordForm.reset();
    setStatus(status, result.message);
  } catch (error) {
    setStatus(status, error.message, true);
  }
});

async function initializeAdmin() {
  try {
    const statusResponse = await fetch(apiUrl("/api/admin/status"), { cache: "no-store" });
    const status = await statusResponse.json();
    if (!statusResponse.ok) throw new Error(status.message || "Hali ya usimamizi haikupatikana.");
    adminSetupRequired = Boolean(status.setupRequired);
    if (adminSetupRequired) {
      showLogin();
      return;
    }
    const sessionResponse = await fetch(apiUrl("/api/admin/session"), { credentials: "same-origin", cache: "no-store" });
    const session = await sessionResponse.json();
    if (!sessionResponse.ok) {
      showLogin();
      return;
    }
    currentAdmin = session.admin;
    await loadDashboard();
  } catch (error) {
    adminSetupRequired = false;
    showLogin(error.message || "Hali ya usimamizi haikupatikana.", true);
  }
}

initializeAdmin();
