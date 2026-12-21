// Light / dark toggle. The initial theme is set by an inline script in index.html
// (before CSS paints) so there is no flash; this module wires the button.
const KEY = "theme";

export function initTheme(button) {
  const root = document.documentElement;
  const apply = (t) => {
    root.dataset.theme = t;
    button.setAttribute("aria-label", t === "dark" ? "Switch to light theme" : "Switch to dark theme");
    button.textContent = t === "dark" ? "☀" : "☾";
  };
  apply(root.dataset.theme || "light");
  button.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem(KEY, next); } catch {}
    apply(next);
  });
  // Follow the OS setting until the user picks one.
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch {}
    if (!saved) apply(e.matches ? "dark" : "light");
  });
}
