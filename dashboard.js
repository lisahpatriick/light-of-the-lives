const shell = document.getElementById("memberShell");
let member = null;
let serviceRefreshTimer = null;
let chatRefreshTimer = null;
let renderedChatIds = "";
try {
  member = JSON.parse(sessionStorage.getItem("churchMember") || "null");
} catch (error) {
  sessionStorage.removeItem("churchMember");
}

function setStatus(element, text, error = false) {
  element.textContent = text;
  element.classList.toggle("error", error);
}

function showShell() {
  shell.hidden = false;
  document.getElementById("memberName").textContent = member.fullName;
  const smsForm = document.getElementById("memberSmsForm");
  if (smsForm) smsForm.elements.smsEnabled.checked = member.smsEnabled !== false;
  loadDashboard().catch((error) => {
    if (handleMemberSessionError(error)) return;
    setStatus(document.getElementById("dashboardStatus"), error.message || "Taarifa hazikuweza kupakiwa.", true);
  });
}

function handleMemberSessionError(error) {
  if (error.status !== 401) return false;
  member = null;
  sessionStorage.removeItem("churchMember");
  window.location.replace("/dashboard.html");
  return true;
}

async function fetchJson(path, options) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  let response;
  let result;
  try {
    response = await fetch(path, { ...options, signal: controller.signal });
    result = await response.json();
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Seva haijajibu. Fungua mfumo kupitia http://127.0.0.1:8001/ na hakikisha seva inaendelea.");
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
  if (!response.ok) {
    const error = new Error(result.message || "Ombi halikukamilika.");
    error.status = response.status;
    throw error;
  }
  return result;
}

async function loadDashboard() {
  setStatus(document.getElementById("dashboardStatus"), "Inapakia taarifa...");
  const [announcements, events, services, groups, attendance, members] = await Promise.all([
    fetchJson("/api/announcements"),
    fetchJson("/api/events"),
    fetchJson("/api/services"),
    fetchJson("/api/groups"),
    fetchJson("/api/attendance"),
    fetchJson("/api/member/dashboard").then((data) => data.count)
  ]);
  renderOverview(announcements, events, attendance, members, services);
  renderCards("announcementList", announcements, "announcement");
  renderCards("serviceList", services, "service");
  renderCards("eventList", events.filter((item) => item.date >= today()), "event");
  renderCards("groupList", groups, "group");
  renderAttendance(attendance);
  setStatus(document.getElementById("dashboardStatus"), "");
  if (!serviceRefreshTimer) {
    serviceRefreshTimer = window.setInterval(refreshMemberContent, 30000);
    window.addEventListener("focus", refreshMemberContent);
  }
}

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
}

function dateLabel(value) {
  if (!value) return "";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.valueOf()) ? value : new Intl.DateTimeFormat("sw-TZ", { dateStyle: "medium" }).format(date);
}

function renderOverview(announcements, events, attendance, members, services) {
  document.getElementById("memberCount").textContent = Number(members) || 0;
  document.getElementById("announcementCount").textContent = announcements.length;
  document.getElementById("eventCount").textContent = events.filter((item) => item.date >= today()).length;
  document.getElementById("attendanceCount").textContent = attendance.length;
  updateAnnouncementBadge(announcements.length);
  document.getElementById("latestAnnouncement").innerHTML = announcements[0] ? `<p><strong>${escapeHtml(announcements[0].title)}</strong></p><p>${escapeHtml(announcements[0].body)}</p>` : "<p class=\"empty-card\">Hakuna tangazo.</p>";
  renderNextService(services);
}

function updateAnnouncementBadge(count) {
  const badge = document.getElementById("announcementBadge");
  badge.textContent = count.toLocaleString("sw-TZ");
  badge.hidden = count === 0;
}

function renderNextService(services) {
  const sunday = services.find((item) => item.day === "Jumapili");
  document.getElementById("nextService").innerHTML = sunday ? `<p><strong>${escapeHtml(sunday.title)}</strong></p><p>${escapeHtml(sunday.day)} · ${escapeHtml(sunday.time)}</p>` : "<p class=\"empty-card\">Ratiba bado haijapangwa.</p>";
}

async function refreshMemberContent() {
  try {
    const [services, announcements] = await Promise.all([
      fetchJson("/api/services", { cache: "no-store" }),
      fetchJson("/api/announcements", { cache: "no-store" })
    ]);
    renderCards("serviceList", services, "service");
    renderNextService(services);
    renderCards("announcementList", announcements, "announcement");
    updateAnnouncementBadge(announcements.length);
    document.getElementById("latestAnnouncement").innerHTML = announcements[0] ? `<p><strong>${escapeHtml(announcements[0].title)}</strong></p><p>${escapeHtml(announcements[0].body)}</p>` : "<p class=\"empty-card\">Hakuna tangazo.</p>";
  } catch (error) {
    setStatus(document.getElementById("dashboardStatus"), error.message || "Ratiba haikuweza kusasishwa.", true);
  }
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" }[char]));
}

function renderCards(id, items, type) {
  const list = document.getElementById(id);
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("p");
    empty.className = "empty-card";
    empty.textContent = "Hakuna taarifa zilizochapishwa.";
    list.append(empty);
    return;
  }
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "info-card";
    if (type === "announcement") card.innerHTML = `<time>${escapeHtml(dateLabel(item.createdAt))}</time><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.body)}</p>`;
    if (type === "service") card.innerHTML = `<small>${escapeHtml(item.day)} · ${escapeHtml(item.time)}</small><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>`;
    if (type === "event") card.innerHTML = `<small>${escapeHtml(dateLabel(item.date))} · ${escapeHtml(item.time)}</small><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.location)}</p><p>${escapeHtml(item.description)}</p>`;
    if (type === "group") card.innerHTML = `<small>${escapeHtml([item.day,item.time].filter(Boolean).join(" · ") || "Huduma ya kanisa")}</small><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.leader ? "Kiongozi: " + item.leader : "")}</p><p>${escapeHtml(item.location)}</p><p>${escapeHtml(item.description)}</p>`;
    list.append(card);
  });
}

function renderAttendance(items) {
  const list = document.getElementById("attendanceList");
  const chart = document.getElementById("attendanceChart");
  list.replaceChildren();
  chart.replaceChildren();
  const sorted = [...items].sort((a,b) => a.date.localeCompare(b.date)).slice(-10);
  const max = Math.max(1, ...sorted.map((item) => Number(item.attendees) + Number(item.visitors)));
  sorted.forEach((item) => {
    const total = Number(item.attendees) + Number(item.visitors);
    const column = document.createElement("div");
    column.className = "bar-column";
    column.innerHTML = `<b>${total}</b><div class="bar" style="height:${Math.max(3, total / max * 150)}px"></div><span>${escapeHtml(dateLabel(item.date))}</span>`;
    chart.append(column);
  });
  if (!sorted.length) chart.innerHTML = '<p class="empty-card">Hakuna rekodi za mahudhurio.</p>';
  sorted.slice().reverse().forEach((item) => {
    const card = document.createElement("article");
    card.className = "info-card";
    card.innerHTML = `<time>${escapeHtml(dateLabel(item.date))}</time><h3>${escapeHtml(item.activity)}</h3><p>${Number(item.attendees)} waumini · ${Number(item.visitors)} wageni</p><p>${escapeHtml(item.notes)}</p>`;
    list.append(card);
  });
}

function showView(name) {
  document.querySelectorAll(".sidebar-link").forEach((item) => item.classList.toggle("active", item.dataset.view === name));
  document.querySelectorAll(".dashboard-view").forEach((view) => view.classList.toggle("active", view.dataset.view === name));
  document.getElementById("memberSidebar").classList.remove("open");
  if (chatRefreshTimer) {
    window.clearInterval(chatRefreshTimer);
    chatRefreshTimer = null;
  }
  if (name === "chat") {
    loadChat().catch(handleChatError);
    chatRefreshTimer = window.setInterval(() => loadChat().catch(handleChatError), 5000);
  }
}

async function loadChat() {
  const messages = await fetchJson("/api/member/chat", { cache: "no-store" });
  const ids = messages.map((item) => item.id).join(",");
  if (ids === renderedChatIds) return;

  const list = document.getElementById("chatMessages");
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 50;
  list.replaceChildren();
  if (!messages.length) {
    const empty = document.createElement("p");
    empty.className = "empty-card";
    empty.textContent = "Bado hakuna ujumbe. Anza mazungumzo na waumini wenzako.";
    list.append(empty);
  } else {
    messages.forEach((item) => {
      const card = document.createElement("article");
      card.className = `chat-message${item.senderId === member.id ? " is-mine" : ""}`;
      const header = document.createElement("header");
      const name = document.createElement("strong");
      name.textContent = item.senderId === member.id ? "Wewe" : item.senderName;
      const time = document.createElement("time");
      time.textContent = new Intl.DateTimeFormat("sw-TZ", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.createdAt));
      const body = document.createElement("p");
      body.textContent = item.message;
      header.append(name, time);
      card.append(header, body);
      list.append(card);
    });
    if (atBottom || !renderedChatIds) list.scrollTop = list.scrollHeight;
  }
  renderedChatIds = ids;
  setStatus(document.getElementById("chatStatus"), "");
}

function handleChatError(error) {
  if (handleMemberSessionError(error)) return;
  setStatus(document.getElementById("chatStatus"), error.message || "Mazungumzo hayakuweza kupakiwa.", true);
}

document.getElementById("chatForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = form.elements.message.value.trim();
  if (!message) return;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  setStatus(document.getElementById("chatStatus"), "Inatuma ujumbe...");
  try {
    await fetchJson("/api/member/chat", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({ message })
    });
    form.reset();
    renderedChatIds = "";
    await loadChat();
    setStatus(document.getElementById("chatStatus"), "Ujumbe umetumwa.");
  } catch (error) {
    handleChatError(error);
  } finally {
    submit.disabled = false;
  }
});

document.querySelectorAll(".sidebar-link").forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.view));
});
document.querySelectorAll("[data-open-view]").forEach((button) => {
  button.addEventListener("click", () => showView(button.dataset.openView));
});

document.getElementById("sidebarToggle").addEventListener("click", () => {
  document.getElementById("memberSidebar").classList.toggle("open");
});

document.getElementById("memberLogout").addEventListener("click", () => {
  fetch("/api/member/logout", { method: "POST" })
    .catch((error) => console.error("Imeshindikana kufunga session ya muumini.", error))
    .finally(() => {
    member = null;
    sessionStorage.removeItem("churchMember");
    window.location.href = "/dashboard.html";
  });
});

document.getElementById("memberSmsForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("memberSmsStatus");
  try {
    const enabled = event.currentTarget.elements.smsEnabled.checked;
    const result = await fetchJson("/api/member/sms", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({ smsEnabled: enabled ? "true" : "false" })
    });
    member.smsEnabled = enabled;
    sessionStorage.setItem("churchMember", JSON.stringify(member));
    setStatus(status, result.message);
  } catch (error) {
    setStatus(status, error.message || "Mapendeleo hayakuhifadhiwa.", true);
  }
});

document.getElementById("memberPasswordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.getElementById("memberPasswordStatus");
  setStatus(status, "Inabadilisha...");
  try {
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const result = await fetchJson("/api/member/password", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams(fields)
    });
    event.currentTarget.reset();
    setStatus(status, result.message);
  } catch (error) {
    setStatus(status, error.message, true);
  }
});

function startHeroCarousel() {
  const carousel = document.getElementById("memberHeroCarousel");
  const slides = [...carousel.querySelectorAll(".member-hero-slide")];
  const dots = [...carousel.querySelectorAll("[data-hero-dot]")];
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let current = 0;
  let timer = null;
  const showSlide = (index) => {
    current = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      slide.classList.toggle("active", i === current);
      slide.setAttribute("aria-hidden", String(i !== current));
    });
    dots.forEach((dot, i) => dot.setAttribute("aria-current", String(i === current)));
  };
  const stop = () => {
    if (timer) window.clearInterval(timer);
    timer = null;
  };
  const start = () => {
    stop();
    if (!reducedMotion) timer = window.setInterval(() => showSlide(current + 1), 6000);
  };

  carousel.querySelector("[data-hero-prev]").addEventListener("click", () => { showSlide(current - 1); start(); });
  carousel.querySelector("[data-hero-next]").addEventListener("click", () => { showSlide(current + 1); start(); });
  dots.forEach((dot) => dot.addEventListener("click", () => { showSlide(Number(dot.dataset.heroDot)); start(); }));
  carousel.addEventListener("mouseenter", stop);
  carousel.addEventListener("mouseleave", start);
  carousel.addEventListener("focusin", stop);
  carousel.addEventListener("focusout", (event) => { if (!carousel.contains(event.relatedTarget)) start(); });
  start();
}

if (member) {
  startHeroCarousel();
  showShell();
}
else window.location.replace("/dashboard.html");
