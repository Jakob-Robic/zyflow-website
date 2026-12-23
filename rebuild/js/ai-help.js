/**
 * /ai: the ChatGPT / Claude switch above the steps, and the Copy buttons beside the
 * questions and the server address. "Copied" shows only when the browser did copy.
 */
(function initAiHelp() {
  const picks = document.querySelectorAll("[data-ai-pick]");
  const steps = document.querySelectorAll("[data-ai-steps]");
  picks.forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.getAttribute("data-ai-pick");
      picks.forEach((other) => {
        other.classList.toggle("is-on", other === btn);
        other.setAttribute("aria-pressed", other === btn ? "true" : "false");
      });
      steps.forEach((list) => { list.hidden = list.getAttribute("data-ai-steps") !== name; });
    });
  });

  let copied = null;
  let timer = 0;
  const reset = () => {
    clearTimeout(timer);
    if (copied) copied.classList.remove("is-copied");
    copied = null;
  };
  document.querySelectorAll("[data-ai-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = btn.closest("[data-ai-row]").querySelector("[data-ai-text]").textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        return;
      }
      reset();
      copied = btn;
      btn.classList.add("is-copied");
      timer = setTimeout(reset, 1800);
    });
  });
})();
