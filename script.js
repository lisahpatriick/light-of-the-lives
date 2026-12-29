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

const heroImages = [
  "https://images.unsplash.com/photo-1504052434569-70ad5836ab65?auto=format&fit=crop&w=1800&q=88",
  "https://images.unsplash.com/photo-1438232992991-995b7058bbb3?auto=format&fit=crop&w=1800&q=88",
  "https://images.unsplash.com/photo-1490730141103-6cac27aaab94?auto=format&fit=crop&w=1800&q=88"
];
let heroImageIndex = 0;
const hero = document.querySelector(".hero");
function rotateHeroImage() {
  if (!hero) return;
  heroImageIndex = (heroImageIndex + 1) % heroImages.length;
  hero.style.backgroundImage = `url("${heroImages[heroImageIndex]}")`;
}
hero.style.backgroundImage = `url("${heroImages[0]}")`;
window.setInterval(rotateHeroImage, 6000);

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
  const summary = document.getElementById("sundayServiceTime");
  const footer = document.getElementById("footerServiceSchedule");
  grid.replaceChildren();
  const sorted = [...items].sort((a, b) => dayOrder.indexOf(a.day) - dayOrder.indexOf(b.day));
  const sunday = sorted.filter((item) => item.day === "Jumapili").map((item) => item.time).filter(Boolean);
  if (summary) summary.textContent = sunday.length ? sunday.join(" · ") : "Ratiba bado haijapangwa";
  if (footer) {
    footer.replaceChildren();
    if (sorted.length) {
      sorted.forEach((item) => {
        const line = document.createElement("p");
        line.textContent = `${item.day}: ${item.time} · ${item.title}`;
        footer.append(line);
      });
    } else {
      const line = document.createElement("p");
      line.textContent = "Ratiba bado haijapangwa.";
      footer.append(line);
    }
  }
  if (!items.length) {
    grid.innerHTML = '<p class="empty-state">Ratiba ya wiki itawekwa hapa hivi karibuni.</p>';
    return;
  }
  sorted.forEach((item) => {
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
}

const dayOrder = ["Jumapili", "Jumatatu", "Jumanne", "Jumatano", "Alhamisi", "Ijumaa", "Jumamosi"];

function renderGroups(items) {
  const grid = document.getElementById("groupGrid");
  grid.replaceChildren();
  if (!items.length) {
    grid.innerHTML = '<p class="empty-state">Hakuna kikundi kilichochapishwa kwa sasa.</p>';
    return;
  }
  items.forEach((item) => {
    const card = document.createElement("article");
    card.className = "group-card";
    const kicker = document.createElement("small");
    kicker.textContent = [item.day, item.time].filter(Boolean).join(" · ") || "Huduma ya kanisa";
    const title = document.createElement("h3");
    title.textContent = item.name;
    const leader = document.createElement("p");
    leader.textContent = item.leader ? `Kiongozi: ${item.leader}` : "";
    const location = document.createElement("p");
    location.textContent = item.location ? `Mahali: ${item.location}` : "";
    const description = document.createElement("p");
    description.className = "group-description";
    description.textContent = item.description;
    card.append(kicker, title, leader, location, description);
    grid.append(card);
  });
}

async function fetchPublic(path) {
  const response = await fetch(apiUrl(path), { headers: { "Accept": "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error(`Taarifa za tovuti hazikupatikana (${response.status}).`);
  return response.json();
}

async function refreshServices() {
  renderServices(await fetchPublic("/api/services"));
}

function showServiceError(error) {
  const grid = document.getElementById("serviceGrid");
  grid.replaceChildren();
  const state = document.createElement("p");
  state.className = "empty-state";
  state.textContent = error.message || "Ratiba ya wiki haikupatikana.";
  grid.append(state);
  const message = "Ratiba haipatikani kwa sasa.";
  document.getElementById("sundayServiceTime").textContent = message;
  document.getElementById("footerServiceSchedule").replaceChildren(document.createTextNode(message));
}

refreshServices().catch(showServiceError);
window.setInterval(() => refreshServices().catch(showServiceError), 30000);
window.addEventListener("focus", () => refreshServices().catch(showServiceError));

const memberRegisterForm = document.getElementById("memberRegisterForm");
const registerStatus = document.getElementById("registerStatus");
memberRegisterForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  registerStatus.textContent = "Inasajili...";
  try {
    const response = await fetch(apiUrl("/api/member/register"), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams(new FormData(memberRegisterForm))
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message);
    sessionStorage.setItem("churchMember", JSON.stringify(result));
    registerStatus.textContent = "Usajili umekamilika. Tunaingia...";
    window.location.href = "/member-dashboard.html";
  } catch (error) {
    registerStatus.textContent = error.message || "Usajili haukukamilika.";
  }
});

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
