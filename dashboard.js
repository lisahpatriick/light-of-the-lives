const shell = document.getElementById("memberShell");
let member = null;
let serviceRefreshTimer = null;
let chatRefreshTimer = null;
let renderedChatIds = "";
let currentChatMessages = [];
let chatContacts = [];
let activeChatMemberId = "";
let showAllContacts = false;
let chatSelectionMode = false;
let selectedChatMemberIds = new Set();
let replyToMessageId = "";
let editingMessageId = "";
let deletingMessageId = "";
let forwardingMessage = null;
let activePhoneNumber = "";
let selectedImageData = "";
let selectedSticker = "";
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
    loadChatContacts().then(loadChat).catch(handleChatError);
    chatRefreshTimer = window.setInterval(() => loadChat().catch(handleChatError), 5000);
  }
}

async function loadChatContacts() {
  chatContacts = await fetchJson("/api/member/contacts", { cache: "no-store" });
  renderChatContacts(document.getElementById("chatContactSearch").value);
}

function renderChatContacts(query = "") {
  const list = document.getElementById("chatContactList");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = chatContacts.filter((contact) => {
    if (!contact.fullName.toLocaleLowerCase().includes(normalizedQuery)) return false;
    if (chatSelectionMode) return contact.hasConversation;
    return showAllContacts || normalizedQuery || contact.hasConversation || contact.id === activeChatMemberId;
  });
  list.replaceChildren();
  if (!filtered.length) {
    const empty = document.createElement("p");
    empty.className = "chat-contact-empty";
    empty.textContent = chatSelectionMode
      ? "Hakuna mazungumzo binafsi ya kuchagua."
      : normalizedQuery ? "Hakuna muumini aliyepatikana." : showAllContacts ? "Bado hakuna waumini wengine." : "Bado hakuna mazungumzo binafsi.";
    list.append(empty);
    return;
  }
  filtered.forEach((contact) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `chat-contact-item${activeChatMemberId === contact.id ? " is-active" : ""}`;
    button.dataset.memberId = contact.id;
    if (chatSelectionMode) {
      const selected = selectedChatMemberIds.has(contact.id);
      button.setAttribute("aria-pressed", String(selected));
      const indicator = document.createElement("span");
      indicator.className = "chat-select-indicator";
      indicator.setAttribute("aria-hidden", "true");
      indicator.textContent = selected ? "✓" : "";
      button.append(indicator);
    }
    const avatar = document.createElement("span");
    avatar.className = "chat-list-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = contact.fullName.trim().charAt(0).toLocaleUpperCase() || "M";
    const copy = document.createElement("span");
    copy.className = "chat-contact-copy";
    const name = document.createElement("strong");
    name.textContent = contact.fullName;
    const label = document.createElement("small");
    label.textContent = "Mazungumzo binafsi";
    copy.append(name, label);
    const arrow = document.createElement("span");
    arrow.className = "chat-contact-chevron";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = chatSelectionMode ? "" : "›";
    button.append(avatar, copy, arrow);
    button.addEventListener("click", () => {
      if (chatSelectionMode) {
        toggleSelectedChat(contact.id);
        return;
      }
      showAllContacts = false;
      openDirectChat(contact.id, contact.fullName);
    });
    list.append(button);
  });
}

function toggleSelectedChat(memberId) {
  if (selectedChatMemberIds.has(memberId)) {
    selectedChatMemberIds.delete(memberId);
  } else if (selectedChatMemberIds.size < 50) {
    selectedChatMemberIds.add(memberId);
  } else {
    setStatus(document.getElementById("chatStatus"), "Unaweza kuchagua mazungumzo 50 kwa mara moja.", true);
  }
  renderChatContacts(document.getElementById("chatContactSearch").value);
  updateChatMenuState();
}

function updateChatMenuState() {
  const deleteButton = document.getElementById("chatDeleteSelected");
  deleteButton.disabled = selectedChatMemberIds.size === 0;
  deleteButton.textContent = selectedChatMemberIds.size
    ? `Futa (${selectedChatMemberIds.size})`
    : "Futa yaliyochaguliwa";
  document.querySelector('[data-chat-menu-action="select"]').textContent = chatSelectionMode
    ? "Ghairi uteuzi"
    : "Chagua mazungumzo";
  const selectionStatus = document.getElementById("chatSelectionStatus");
  selectionStatus.hidden = !chatSelectionMode;
  selectionStatus.textContent = selectedChatMemberIds.size
    ? `${selectedChatMemberIds.size} yamechaguliwa · chagua menyu kufuta`
    : "Chagua mazungumzo binafsi ya kufuta";
}

function markChatContactActive(memberId) {
  const contact = chatContacts.find((item) => item.id === memberId);
  if (contact) contact.hasConversation = true;
}

function setChatSelectionMode(enabled) {
  chatSelectionMode = enabled;
  selectedChatMemberIds.clear();
  showAllContacts = false;
  updateChatMenuState();
  renderChatContacts(document.getElementById("chatContactSearch").value);
}

function closeChatOverflowMenu() {
  document.getElementById("chatOverflowMenu").hidden = true;
  document.getElementById("chatOverflowToggle").setAttribute("aria-expanded", "false");
}

function openMemberProfile() {
  document.getElementById("memberProfileName").textContent = member.fullName || "Muumini";
  document.getElementById("memberProfilePhone").textContent = member.phone || "Haijawekwa";
  document.getElementById("memberProfileDialog").showModal();
}

function handleChatMenuAction(action) {
  closeChatOverflowMenu();
  if (action === "profile") {
    openMemberProfile();
  } else if (action === "settings") {
    setChatSelectionMode(false);
    showView("settings");
  } else if (action === "select") {
    setChatSelectionMode(!chatSelectionMode);
  } else if (action === "delete") {
    showConversationDeleteDialog();
  }
}

function updateChatHeader(memberId, name = "") {
  activeChatMemberId = memberId;
  const title = memberId ? name : "Waumini wote";
  document.getElementById("chatConversationTitle").textContent = title;
  document.getElementById("chatConversationSubtitle").textContent = memberId ? "Mazungumzo binafsi" : "Gumzo la kundi la waumini";
  const avatar = document.getElementById("chatConversationAvatar");
  avatar.textContent = memberId ? (name.trim().charAt(0).toLocaleUpperCase() || "M") : "✦";
  avatar.classList.toggle("group-avatar", !memberId);
  document.getElementById("chatGroupContact").classList.toggle("is-active", !memberId);
  document.querySelectorAll(".chat-contact-item").forEach((item) => {
    item.classList.toggle("is-active", item.dataset.memberId === memberId && Boolean(memberId));
  });
  replyToMessageId = "";
  editingMessageId = "";
  document.getElementById("chatComposerNotice").hidden = true;
  document.getElementById("chatSendButton").textContent = "Tuma";
  document.getElementById("chatEmojiButton").disabled = false;
  document.getElementById("chatStickerButton").disabled = false;
  document.getElementById("chatPhotoButton").disabled = false;
  renderedChatIds = "";
}

function openDirectChat(memberId, name) {
  if (memberId === member.id) return;
  if (chatSelectionMode) setChatSelectionMode(false);
  updateChatHeader(memberId, name);
  renderChatContacts(document.getElementById("chatContactSearch").value);
  loadChat().catch(handleChatError);
}

function openCommunityChat() {
  if (chatSelectionMode) setChatSelectionMode(false);
  updateChatHeader("");
  renderChatContacts(document.getElementById("chatContactSearch").value);
  loadChat().catch(handleChatError);
}

async function loadChat() {
  const requestedMemberId = activeChatMemberId;
  const query = requestedMemberId ? `?withMemberId=${encodeURIComponent(requestedMemberId)}` : "";
  const messages = await fetchJson(`/api/member/chat${query}`, { cache: "no-store" });
  if (requestedMemberId !== activeChatMemberId) return;
  const ids = JSON.stringify(messages);
  if (ids === renderedChatIds) return;

  const list = document.getElementById("chatMessages");
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 50;
  list.replaceChildren();
  currentChatMessages = messages;
  if (!messages.length) {
    const empty = document.createElement("p");
    empty.className = "empty-card";
    empty.textContent = "Bado hakuna ujumbe. Anza mazungumzo na waumini wenzako.";
    list.append(empty);
  } else {
    messages.forEach((item) => list.append(renderChatMessage(item)));
    if (atBottom || !renderedChatIds) list.scrollTop = list.scrollHeight;
  }
  renderedChatIds = ids;
  setStatus(document.getElementById("chatStatus"), "");
}

function renderChatMessage(item) {
  const own = item.senderId === member.id;
  const card = document.createElement("article");
  card.className = `chat-message${own ? " is-mine" : ""}`;
  card.dataset.messageId = item.id;

  const header = document.createElement("header");
  const name = document.createElement(own ? "strong" : "button");
  name.textContent = own ? "Wewe" : item.senderName;
  if (!own && item.senderId) {
    name.type = "button";
    name.className = "chat-message-author";
    name.title = `Fungua mazungumzo binafsi na ${item.senderName}`;
    name.addEventListener("click", () => openDirectChat(item.senderId, item.senderName));
  }
  const time = document.createElement("time");
  time.textContent = new Intl.DateTimeFormat("sw-TZ", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.createdAt));
  if (item.editedAt) time.textContent += " · imehaririwa";
  header.append(name, time);
  let menuToggle = null;
  if (!item.deleted) {
    menuToggle = document.createElement("button");
    menuToggle.type = "button";
    menuToggle.className = "chat-message-menu-toggle";
    menuToggle.textContent = "⋮";
    menuToggle.setAttribute("aria-label", "Chaguo za ujumbe");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleChatMessageActions(card);
    });
    header.append(menuToggle);
  }
  card.append(header);

  if (item.replyToId) {
    const original = currentChatMessages.find((message) => message.id === item.replyToId);
    const quote = document.createElement("div");
    quote.className = "chat-reply-preview";
    const quoteName = document.createElement("strong");
    quoteName.textContent = original ? original.senderName : "Ujumbe uliojibiwa";
    const quoteText = document.createElement("span");
    quoteText.textContent = original?.deleted ? "Ujumbe ulifutwa" : original?.message || (original?.type === "image" ? "Picha" : "Ujumbe");
    quote.append(quoteName, quoteText);
    card.append(quote);
  }

  if (item.deleted) {
    const body = document.createElement("p");
    body.textContent = "Ujumbe huu ulifutwa.";
    body.className = "chat-deleted-message";
    card.append(body);
  } else if (item.type === "image" && item.imageUrl) {
    const image = document.createElement("img");
    image.className = "chat-message-image";
    image.src = item.imageUrl;
    image.alt = "Picha iliyotumwa na " + item.senderName;
    image.loading = "lazy";
    card.append(image);
    if (item.message) {
      const caption = document.createElement("p");
      appendChatText(caption, item.message);
      card.append(caption);
    }
  } else if (item.type === "sticker") {
    const sticker = document.createElement("span");
    sticker.className = "chat-sticker";
    sticker.textContent = item.message;
    card.append(sticker);
  } else if (item.message) {
    const body = document.createElement("p");
    appendChatText(body, item.message);
    card.append(body);
  }

  const actions = document.createElement("div");
  actions.className = "chat-message-actions";
  actions.setAttribute("aria-hidden", "true");
  const addAction = (label, handler) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      setChatMessageActions(card, false);
      handler();
    });
    actions.append(button);
  };
  if (!item.deleted) {
    addAction("Jibu", () => setChatReply(item));
    addAction("Nakili", () => copyChatMessage(item));
    addAction("Tuma tena", () => showChatForwardDialog(item));
    if (own && item.type === "text") addAction("Hariri", () => editChatMessage(item));
    addAction("Futa kwangu", () => deleteChatMessage(item.id, "me"));
    if (own) addAction("Futa kwa wote", () => showChatDeleteDialog(item.id, true));
  }
  card.append(actions);
  card.addEventListener("click", (event) => {
    if (!event.target.closest("button, a")) toggleChatMessageActions(card);
  });
  return card;
}

function setChatMessageActions(card, expanded) {
  const actions = card.querySelector(".chat-message-actions");
  const trigger = card.querySelector(".chat-message-menu-toggle");
  if (!actions || !trigger) return;
  actions.classList.toggle("is-open", expanded);
  actions.setAttribute("aria-hidden", String(!expanded));
  trigger.setAttribute("aria-expanded", String(expanded));
}

function toggleChatMessageActions(card) {
  const actions = card.querySelector(".chat-message-actions");
  if (!actions) return;
  const shouldExpand = !actions.classList.contains("is-open");
  document.querySelectorAll(".chat-message-actions.is-open").forEach((openActions) => {
    setChatMessageActions(openActions.closest(".chat-message"), false);
  });
  if (shouldExpand) setChatMessageActions(card, true);
}

function appendChatText(element, text) {
  const phonePattern = /(?:\+?\d[\d\s().-]{5,}\d)/g;
  let position = 0;
  for (const match of text.matchAll(phonePattern)) {
    const value = match[0];
    if (value.replace(/\D/g, "").length < 7) continue;
    const start = match.index;
    element.append(document.createTextNode(text.slice(position, start)));
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chat-phone-link";
    button.textContent = value;
    button.addEventListener("click", () => showPhoneActions(value));
    element.append(button);
    position = start + value.length;
  }
  element.append(document.createTextNode(text.slice(position)));
}

function setChatReply(item) {
  editingMessageId = "";
  document.getElementById("chatEmojiButton").disabled = false;
  document.getElementById("chatStickerButton").disabled = false;
  document.getElementById("chatPhotoButton").disabled = false;
  document.getElementById("chatEmojiPicker").hidden = true;
  document.getElementById("chatStickerPicker").hidden = true;
  document.getElementById("chatEmojiButton").setAttribute("aria-expanded", "false");
  document.getElementById("chatStickerButton").setAttribute("aria-expanded", "false");
  replyToMessageId = item.id;
  selectedSticker = "";
  document.getElementById("chatMessage").value = "";
  showComposerNotice(`Unajibu ${item.senderName}: ${(item.message || "Picha").slice(0, 100)}`);
  document.getElementById("chatSendButton").textContent = "Tuma";
  document.getElementById("chatMessage").focus();
}

function editChatMessage(item) {
  replyToMessageId = "";
  editingMessageId = item.id;
  selectedSticker = "";
  selectedImageData = "";
  document.getElementById("chatAttachmentPreview").hidden = true;
  document.getElementById("chatAttachmentImage").removeAttribute("src");
  document.getElementById("chatEmojiPicker").hidden = true;
  document.getElementById("chatStickerPicker").hidden = true;
  document.getElementById("chatEmojiButton").disabled = true;
  document.getElementById("chatStickerButton").disabled = true;
  document.getElementById("chatPhotoButton").disabled = true;
  document.getElementById("chatMessage").value = item.message;
  showComposerNotice("Hariri ujumbe wako kisha bonyeza Hifadhi.");
  document.getElementById("chatSendButton").textContent = "Hifadhi";
  document.getElementById("chatMessage").focus();
}

function showComposerNotice(text) {
  const notice = document.getElementById("chatComposerNotice");
  document.getElementById("chatComposerNoticeText").textContent = text;
  notice.hidden = false;
}

function clearComposerAction() {
  replyToMessageId = "";
  editingMessageId = "";
  document.getElementById("chatEmojiButton").disabled = false;
  document.getElementById("chatStickerButton").disabled = false;
  document.getElementById("chatPhotoButton").disabled = false;
  selectedSticker = "";
  document.getElementById("chatComposerNotice").hidden = true;
  document.getElementById("chatSendButton").textContent = "Tuma";
  document.getElementById("chatMessage").value = "";
  document.getElementById("chatMessage").focus();
}

async function copyChatMessage(item) {
  const text = item.message || (item.type === "image" ? "Picha" : "Stika");
  try {
    await navigator.clipboard.writeText(text);
    setStatus(document.getElementById("chatStatus"), "Ujumbe umenakiliwa.");
  } catch {
    const temporary = document.createElement("textarea");
    temporary.value = text;
    temporary.style.position = "fixed";
    temporary.style.opacity = "0";
    document.body.append(temporary);
    temporary.select();
    const copied = document.execCommand("copy");
    temporary.remove();
    if (!copied) {
      setStatus(document.getElementById("chatStatus"), "Ujumbe haukuweza kunakiliwa.", true);
      return;
    }
    setStatus(document.getElementById("chatStatus"), "Ujumbe umenakiliwa.");
  }
}

function showChatForwardDialog(item) {
  if (item.deleted) return;
  forwardingMessage = item;
  setStatus(document.getElementById("chatForwardStatus"), "");
  const target = document.getElementById("chatForwardTarget");
  target.replaceChildren();
  const community = document.createElement("option");
  community.value = "";
  community.textContent = "Waumini wote";
  target.append(community);
  chatContacts.forEach((contact) => {
    const option = document.createElement("option");
    option.value = contact.id;
    option.textContent = contact.fullName;
    target.append(option);
  });
  document.getElementById("chatForwardDialog").showModal();
}

async function forwardChatImage(item) {
  const response = await fetch(item.imageUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("Picha hii haiwezi kutumwa tena.");
  const image = await response.blob();
  if (!["image/jpeg", "image/png"].includes(image.type) || image.size > 200_000) {
    throw new Error("Picha hii haiwezi kutumwa tena kwa sababu ya aina au ukubwa wake.");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Picha haikuweza kusomwa."));
    reader.readAsDataURL(image);
  });
}

async function sendChatForward() {
  if (!forwardingMessage) return;
  const button = document.getElementById("chatForwardSend");
  button.disabled = true;
  setStatus(document.getElementById("chatForwardStatus"), "Inatuma ujumbe tena...");
  try {
    const item = forwardingMessage;
    const targetId = document.getElementById("chatForwardTarget").value;
    const imageData = item.type === "image" ? await forwardChatImage(item) : "";
    await fetchJson("/api/member/chat", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({
        message: item.message || "",
        type: item.type,
        imageData,
        withMemberId: targetId
      })
    });
    if (targetId) markChatContactActive(targetId);
    renderChatContacts(document.getElementById("chatContactSearch").value);
    document.getElementById("chatForwardDialog").close();
    forwardingMessage = null;
    if (targetId === activeChatMemberId) {
      renderedChatIds = "";
      await loadChat();
    }
    setStatus(document.getElementById("chatStatus"), "Ujumbe umetumwa tena.");
  } catch (error) {
    if (handleMemberSessionError(error)) return;
    setStatus(document.getElementById("chatForwardStatus"), error.message || "Ujumbe haukutumwa tena.", true);
  } finally {
    button.disabled = false;
  }
}

function showChatDeleteDialog(id, canDeleteForAll) {
  deletingMessageId = id;
  document.getElementById("chatDeleteForAll").hidden = !canDeleteForAll;
  document.getElementById("chatDeleteDialog").showModal();
}

async function deleteChatMessage(id, scope) {
  try {
    await fetchJson("/api/member/chat/delete", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({ id, scope })
    });
    renderedChatIds = "";
    await loadChat();
  } catch (error) {
    handleChatError(error);
  }
}

function showConversationDeleteDialog() {
  const count = selectedChatMemberIds.size;
  if (!count) return;
  const text = count === 1
    ? "Gumzo hili litafutwa kwako pekee. Muumini mwingine ataendelea kuliona."
    : `Mazungumzo ${count} yatafutwa kwako pekee. Waumini wengine wataendelea kuyaona.`;
  document.getElementById("chatConversationDeleteText").textContent = text;
  setStatus(document.getElementById("chatConversationDeleteStatus"), "");
  document.getElementById("chatConversationDeleteDialog").showModal();
}

async function deleteSelectedConversations() {
  const memberIds = [...selectedChatMemberIds];
  if (!memberIds.length) return;
  const button = document.getElementById("chatConfirmConversationDelete");
  button.disabled = true;
  setStatus(document.getElementById("chatConversationDeleteStatus"), "Inafuta mazungumzo...");
  try {
    await fetchJson("/api/member/chat/conversations/delete", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({ memberIds: memberIds.join(",") })
    });
    const currentChatDeleted = memberIds.includes(activeChatMemberId);
    document.getElementById("chatConversationDeleteDialog").close();
    setChatSelectionMode(false);
    await loadChatContacts();
    if (currentChatDeleted) {
      updateChatHeader("");
      renderChatContacts(document.getElementById("chatContactSearch").value);
      await loadChat();
    }
    setStatus(document.getElementById("chatStatus"), "Mazungumzo yamefutwa kwako.");
  } catch (error) {
    if (handleMemberSessionError(error)) return;
    setStatus(document.getElementById("chatConversationDeleteStatus"), error.message || "Mazungumzo hayakufutwa.", true);
  } finally {
    button.disabled = false;
  }
}

function showPhoneActions(phone) {
  activePhoneNumber = phone;
  document.getElementById("chatPhoneNumber").textContent = phone;
  document.getElementById("chatPhoneDialog").showModal();
}

function insertAtCursor(value) {
  const input = document.getElementById("chatMessage");
  selectedSticker = "";
  input.setRangeText(value, input.selectionStart, input.selectionEnd, "end");
  input.focus();
}

const chatEmojis = ["😀", "😂", "🥰", "😊", "🙏", "❤️", "👍", "👏", "🙌", "🎉", "✨", "💐", "😢", "🤔", "🔥", "💯", "☀️", "🌹", "🕊️", "💪", "😁", "😍", "😭", "🤗"];
const chatStickers = ["🙏🏽", "❤️", "😂", "🥰", "👏🏽", "🙌🏽", "🌹", "🕊️", "✨", "🎉", "😊", "💐"];

function setupChatPickers() {
  const emojiPicker = document.getElementById("chatEmojiPicker");
  const stickerPicker = document.getElementById("chatStickerPicker");
  chatEmojis.forEach((emoji) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = emoji;
    button.setAttribute("aria-label", emoji);
    button.addEventListener("click", () => insertAtCursor(emoji));
    emojiPicker.append(button);
  });
  chatStickers.forEach((sticker) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = sticker;
    button.setAttribute("aria-label", `Tuma stika ${sticker}`);
    button.addEventListener("click", () => {
      selectedSticker = sticker;
      selectedImageData = "";
      document.getElementById("chatAttachmentPreview").hidden = true;
      document.getElementById("chatAttachmentImage").removeAttribute("src");
      document.getElementById("chatMessage").value = sticker;
      showComposerNotice("Stika imechaguliwa. Bonyeza Tuma kuituma.");
      stickerPicker.hidden = true;
      document.getElementById("chatStickerButton").setAttribute("aria-expanded", "false");
      document.getElementById("chatMessage").focus();
    });
    stickerPicker.append(button);
  });

  document.getElementById("chatEmojiButton").addEventListener("click", (event) => {
    const open = emojiPicker.hidden;
    emojiPicker.hidden = !open;
    stickerPicker.hidden = true;
    event.currentTarget.setAttribute("aria-expanded", String(open));
    document.getElementById("chatStickerButton").setAttribute("aria-expanded", "false");
  });
  document.getElementById("chatStickerButton").addEventListener("click", (event) => {
    const open = stickerPicker.hidden;
    stickerPicker.hidden = !open;
    emojiPicker.hidden = true;
    event.currentTarget.setAttribute("aria-expanded", String(open));
    document.getElementById("chatEmojiButton").setAttribute("aria-expanded", "false");
  });
}

async function prepareChatImage(file) {
  if (!file || !file.type.startsWith("image/")) throw new Error("Chagua faili la picha.");
  if (file.size > 12_000_000) throw new Error("Picha ni kubwa mno. Chagua picha isiyozidi MB 12.");
  if (!window.createImageBitmap) throw new Error("Kivinjari hiki hakiwezi kupunguza ukubwa wa picha.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / bitmap.width, 1280 / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.72));
  if (!blob) throw new Error("Picha haikuweza kutayarishwa.");
  if (blob.size > 200_000) blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.48));
  if (!blob || blob.size > 200_000) throw new Error("Picha imebaki kubwa. Tafadhali chagua picha ndogo zaidi.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Picha haikuweza kusomwa."));
    reader.readAsDataURL(blob);
  });
}

async function attachChatImage(file) {
  try {
    selectedImageData = await prepareChatImage(file);
    selectedSticker = "";
    document.getElementById("chatAttachmentImage").src = selectedImageData;
    document.getElementById("chatAttachmentPreview").hidden = false;
    document.getElementById("chatMessage").focus();
    setStatus(document.getElementById("chatStatus"), "Picha iko tayari kutumwa.");
  } catch (error) {
    setStatus(document.getElementById("chatStatus"), error.message, true);
  }
}

setupChatPickers();
document.getElementById("chatPhotoButton").addEventListener("click", () => document.getElementById("chatPhotoInput").click());
document.getElementById("chatPhotoInput").addEventListener("change", (event) => {
  const [file] = event.currentTarget.files;
  if (file) attachChatImage(file);
  event.currentTarget.value = "";
});
document.getElementById("chatRemoveAttachment").addEventListener("click", () => {
  selectedImageData = "";
  document.getElementById("chatAttachmentPreview").hidden = true;
  document.getElementById("chatAttachmentImage").removeAttribute("src");
});
document.getElementById("chatCancelAction").addEventListener("click", clearComposerAction);
document.getElementById("chatMessage").addEventListener("input", () => {
  selectedSticker = "";
});
document.getElementById("chatMessage").addEventListener("paste", (event) => {
  const image = [...(event.clipboardData?.items || [])].find((item) => item.type.startsWith("image/"));
  if (!image) return;
  event.preventDefault();
  attachChatImage(image.getAsFile());
});

document.querySelectorAll("[data-phone-action]").forEach((button) => {
  button.addEventListener("click", () => {
    const digits = activePhoneNumber.replace(/\D/g, "");
    if (digits.length < 7) return;
    const internationalDigits = digits.startsWith("0") && digits.length === 10 ? `255${digits.slice(1)}` : digits;
    const href = {
      chat: `https://t.me/+${internationalDigits}`,
      call: `tel:${activePhoneNumber.replace(/[^\d+]/g, "")}`,
      whatsapp: `https://wa.me/${internationalDigits}`,
      sms: `sms:${activePhoneNumber.replace(/[^\d+]/g, "")}`
    }[button.dataset.phoneAction];
    document.getElementById("chatPhoneDialog").close();
    if (href.startsWith("https://")) window.open(href, "_blank", "noopener,noreferrer");
    else window.location.href = href;
  });
});

document.querySelectorAll("[data-delete-scope]").forEach((button) => {
  button.addEventListener("click", async () => {
    const dialog = document.getElementById("chatDeleteDialog");
    dialog.close();
    await deleteChatMessage(deletingMessageId, button.dataset.deleteScope);
    deletingMessageId = "";
  });
});

document.getElementById("chatForwardSend").addEventListener("click", sendChatForward);
document.getElementById("chatForwardCancel").addEventListener("click", () => {
  forwardingMessage = null;
  document.getElementById("chatForwardDialog").close();
});

function handleChatError(error) {
  if (handleMemberSessionError(error)) return;
  setStatus(document.getElementById("chatStatus"), error.message || "Mazungumzo hayakuweza kupakiwa.", true);
}

document.getElementById("chatForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = selectedSticker || form.elements.message.value.trim();
  if (!message && !selectedImageData) return;
  const targetMemberId = activeChatMemberId;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  setStatus(document.getElementById("chatStatus"), "Inatuma ujumbe...");
  try {
    if (editingMessageId) {
      await fetchJson("/api/member/chat/edit", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams({ id: editingMessageId, message })
      });
    } else {
      await fetchJson("/api/member/chat", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams({
          message,
          type: selectedSticker ? "sticker" : selectedImageData ? "image" : "text",
          imageData: selectedImageData,
          replyToId: replyToMessageId,
          withMemberId: activeChatMemberId
        })
      });
      if (targetMemberId) {
        markChatContactActive(targetMemberId);
        renderChatContacts(document.getElementById("chatContactSearch").value);
      }
    }
    form.reset();
    selectedImageData = "";
    selectedSticker = "";
    replyToMessageId = "";
    editingMessageId = "";
    document.getElementById("chatEmojiButton").disabled = false;
    document.getElementById("chatStickerButton").disabled = false;
    document.getElementById("chatPhotoButton").disabled = false;
    document.getElementById("chatAttachmentPreview").hidden = true;
    document.getElementById("chatComposerNotice").hidden = true;
    document.getElementById("chatSendButton").textContent = "Tuma";
    document.getElementById("chatEmojiPicker").hidden = true;
    document.getElementById("chatStickerPicker").hidden = true;
    renderedChatIds = "";
    await loadChat();
    setStatus(document.getElementById("chatStatus"), "Ujumbe umetumwa au kusasishwa.");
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

document.getElementById("chatGroupContact").addEventListener("click", openCommunityChat);
document.getElementById("chatContactSearch").addEventListener("input", (event) => renderChatContacts(event.currentTarget.value));
document.getElementById("chatNewMessage").addEventListener("click", () => {
  if (chatSelectionMode) setChatSelectionMode(false);
  showAllContacts = true;
  document.getElementById("chatContactSearch").value = "";
  renderChatContacts("");
  document.getElementById("chatContactSearch").focus();
});
document.getElementById("chatOverflowToggle").addEventListener("click", (event) => {
  const menu = document.getElementById("chatOverflowMenu");
  menu.hidden = !menu.hidden;
  event.currentTarget.setAttribute("aria-expanded", String(!menu.hidden));
});
document.querySelectorAll("[data-chat-menu-action]").forEach((button) => {
  button.addEventListener("click", () => handleChatMenuAction(button.dataset.chatMenuAction));
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".chat-overflow-wrap")) closeChatOverflowMenu();
});
document.getElementById("chatConfirmConversationDelete").addEventListener("click", deleteSelectedConversations);
document.getElementById("chatCancelConversationDelete").addEventListener("click", () => {
  document.getElementById("chatConversationDeleteDialog").close();
});
document.getElementById("chatBackButton").addEventListener("click", () => {
  document.getElementById("chatContactSearch").focus();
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
