/**
 * /business/stays/pricing: the Monthly / Yearly switch and, on phones, "See everything included".
 * Without JavaScript the page shows yearly prices and the short list on each card.
 */
(function initPricing() {
  const root = document.querySelector("[data-pricing]");
  if (!root) return;
  const sw = root.querySelector("[data-billing-switch]");
  const set = (billing) => {
    root.setAttribute("data-billing", billing);
    if (sw) sw.setAttribute("aria-checked", billing === "y" ? "true" : "false");
  };
  root.querySelectorAll("[data-set-billing]").forEach((btn) => {
    btn.addEventListener("click", () => set(btn.getAttribute("data-set-billing")));
  });
  if (sw) sw.addEventListener("click", () => set(root.getAttribute("data-billing") === "y" ? "m" : "y"));

  const more = root.querySelector("[data-see-all]");
  if (more) {
    more.addEventListener("click", () => {
      root.querySelectorAll("[data-more]").forEach((row) => { row.hidden = false; });
      more.setAttribute("aria-expanded", "true");
      more.hidden = true;
    });
  }
})();
