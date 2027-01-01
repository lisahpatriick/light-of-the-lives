const messageForm = document.querySelector("[data-message-form]");

if (messageForm) {
  const status = messageForm.querySelector(".form-status");
  messageForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = messageForm.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = "Inatuma...";
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams(new FormData(messageForm))
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Ujumbe haukutumwa.");
      status.textContent = result.message;
      messageForm.reset();
    } catch (error) {
      status.textContent = error.message || "Ujumbe haukutumwa. Tafadhali jaribu tena.";
    } finally {
      button.disabled = false;
    }
  });
}

const memberRegisterForm = document.getElementById("memberRegisterForm");

if (memberRegisterForm) {
  const status = document.getElementById("registerStatus");
  memberRegisterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = memberRegisterForm.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = "Inasajili...";
    try {
      const response = await fetch("/api/member/register", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams(new FormData(memberRegisterForm))
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Usajili haukukamilika.");
      sessionStorage.setItem("churchMember", JSON.stringify(result));
      status.textContent = "Usajili umekamilika. Tunaingia...";
      window.location.href = "member-dashboard.html";
    } catch (error) {
      status.textContent = error.message || "Usajili haukukamilika.";
    } finally {
      button.disabled = false;
    }
  });
}
