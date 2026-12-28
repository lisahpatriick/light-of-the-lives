const header = document.getElementById("header");
const menuToggle = document.getElementById("menuToggle");
const mainNav = document.getElementById("mainNav");
const navLinks = [...mainNav.querySelectorAll("a")];
const apiUrl = (path) => path;

function updateHeader() {
  header.classList.toggle("scrolled", window.scrollY > 30);
}

window.addEventListener("scroll", updateHeader, { passive: true });
updateHeader();

menuToggle.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("open");
  menuToggle.classList.toggle("open", isOpen);
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});

navLinks.forEach((link) => {
  link.addEventListener("click", () => {
    mainNav.classList.remove("open");
    menuToggle.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
  });
});

const sections = [...document.querySelectorAll("main section[id]")];
const observer = new IntersectionObserver((entries) => {
  const visible = entries
    .filter((entry) => entry.isIntersecting)
    .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (!visible) return;
  navLinks.forEach((link) => {
    link.classList.toggle("active", link.getAttribute("href") === `#${visible.target.id}`);
  });
}, { rootMargin: "-25% 0px -65%", threshold: [0, 0.2, 0.5] });
sections.forEach((section) => observer.observe(section));

function formatDate(value) {
  if (!value) return "";
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat("sw-TZ", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function renderAnnouncements(items) {
  const grid = document.getElementById("announcementGrid");
  grid.replaceChildren();
  if (!items.length) {
    grid.innerHTML = '<p class="empty-state">Hakuna matangazo mapya kwa sasa.</p>';
    return;
  }
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "announcement-card";
    const date = document.createElement("time");
    date.textContent = formatDate(item.createdAt?.slice(0, 10));
    const title = document.createElement("h3");
    title.textContent = item.title;
    const body = document.createElement("p");
    body.textContent = item.body;
    card.append(date, title, body);
    grid.append(card);
  });
}

function renderEvents(items) {
  const grid = document.getElementById("eventGrid");
  grid.replaceChildren();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  items = items.filter((item) => item.date >= today);
  if (!items.length) {
    grid.innerHTML = '<p class="empty-state">Matukio yajayo yataonekana hapa.</p>';
    return;
  }
  items.sort((a, b) => a.date.localeCompare(b.date));
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "event-card";
    const date = document.createElement("div");
    date.className = "event-date";
    const day = document.createElement("b");
    day.textContent = item.date.slice(-2);
    const month = document.createElement("small");
    month.textContent = new Intl.DateTimeFormat("sw-TZ", { month: "short", year: "numeric" }).format(new Date(`${item.date}T12:00:00`));
    date.append(day, month);
    const detail = document.createElement("div");
    detail.className = "event-detail";
    const title = document.createElement("h3");
    title.textContent = item.title;
    const info = document.createElement("p");
    info.textContent = [item.time, item.location].filter(Boolean).join(" · ");
    const description = document.createElement("p");
    description.textContent = item.description;
    detail.append(title, info, description);
    card.append(date, detail);
    grid.append(card);
  });
}

function renderServices(items) {
  const grid = document.getElementById("serviceGrid");
  grid.replaceChildren();
  if (!items.length) {
    grid.innerHTML = '<p class="empty-state">Ratiba ya wiki itawekwa hapa hivi karibuni.</p>';
    return;
  }
  const dayOrder = ["Jumapili", "Jumatatu", "Jumanne", "Jumatano", "Alhamisi", "Ijumaa", "Jumamosi"];
  items.sort((a, b) => dayOrder.indexOf(a.day) - dayOrder.indexOf(b.day));
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "service-card";
    const icon = document.createElement("div");
    icon.className = "service-icon";
    icon.innerHTML = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8v8l5 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    const day = document.createElement("small"); day.textContent = item.day;
    const title = document.createElement("h3"); title.textContent = item.title;
    const description = document.createElement("p"); description.textContent = item.description || "";
    const time = document.createElement("time"); time.textContent = item.time;
    card.append(icon, day, title, description, time);
    grid.append(card);
  });
  const sunday = items.filter((item) => item.day === "Jumapili").map((item) => item.time).filter(Boolean);
  const summary = document.getElementById("sundayServiceTime");
  if (summary) summary.textContent = sunday.length ? sunday.join(" · ") : "Karibu katika ibada zetu za wiki";
}

Promise.all([
  fetch(apiUrl("/api/announcements")).then((response) => response.json()),
  fetch(apiUrl("/api/events")).then((response) => response.json()),
  fetch(apiUrl("/api/services")).then((response) => response.json())
]).then(([announcements, events, services]) => {
  renderAnnouncements(announcements);
  renderEvents(events);
  renderServices(services);
}).catch(() => {});

const contactForm = document.getElementById("contactForm");
const formStatus = document.getElementById("formStatus");
contactForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  formStatus.textContent = "Inatuma...";
  try {
    const response = await fetch(apiUrl("/api/contact"), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams(new FormData(contactForm))
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    formStatus.textContent = result.message;
    contactForm.reset();
  } catch (error) {
    formStatus.textContent = error.message || "Ujumbe haukutumwa. Tafadhali jaribu tena.";
  }
});
