const loginForm = document.getElementById("memberLoginForm");
const loginStatus = document.getElementById("loginStatus");

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button[type="submit"]');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  submit.disabled = true;
  loginStatus.textContent = "Inakagua...";
  loginStatus.classList.remove("error");

  try {
    const response = await fetch("/api/member/login", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams(new FormData(form)),
      signal: controller.signal
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Imeshindikana kuingia.");
    sessionStorage.setItem("churchMember", JSON.stringify(result));
    window.location.href = "/member-dashboard.html";
  } catch (error) {
    loginStatus.textContent = error.name === "AbortError"
      ? "Seva haijajibu. Hakikisha umefungua http://127.0.0.1:8001/."
      : error.message || "Imeshindikana kuingia.";
    loginStatus.classList.add("error");
  } finally {
    window.clearTimeout(timeout);
    submit.disabled = false;
  }
});
