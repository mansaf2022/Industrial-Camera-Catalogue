// Small shared helpers. No dependencies.

export const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "area", label: "2D area scan" },
  { id: "line", label: "Line scan" },
  { id: "smart", label: "Smart cameras" },
  { id: "3d-profiler", label: "3D laser profilers" },
  { id: "3d-area", label: "3D snapshot" },
  { id: "code-reader", label: "Code readers" },
];
export const catLabel = (id) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

/** Format a number without trailing zeros: 3.450 -> "3.45", 160 -> "160". */
export function num(v, digits = 2) {
  if (v == null || !Number.isFinite(v)) return "";
  return Number(v.toFixed(digits)).toLocaleString("en-US", { maximumFractionDigits: digits });
}

// ---------- WCAG contrast ----------
function channel(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
export function luminance(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
/** Black or white, whichever reads better on the given background. */
export const inkOn = (bg) => (contrast(bg, "#000000") >= contrast(bg, "#ffffff") ? "#000000" : "#ffffff");

// ---------- brand accent per theme ----------
// The brand's own colour (brands.csv) is kept as published. On screen, dots, chips and borders need
// ≥ 3:1 against the page (WCAG 1.4.11), so a pale colour is darkened for the light theme and a dark one
// lightened for the dark theme — same hue and saturation, only lightness moves, and only as far as needed.
const SURFACE = { light: "#FFFFFF", dark: "#26282C" };
function toHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function toHex([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
export function accentFor(hex, theme, min = 3) {
  const bg = SURFACE[theme];
  if (contrast(hex, bg) >= min) return hex.toUpperCase();
  const [h, s, l0] = toHsl(hex), step = theme === "light" ? -0.01 : 0.01;
  for (let l = l0; l >= 0 && l <= 1; l += step) { const out = toHex([h, s, l]); if (contrast(out, bg) >= min) return out; }
  return theme === "light" ? "#000000" : "#FFFFFF";
}
/** Inline style for any element that carries a brand accent: CSS picks --bl or --bd by theme.
 *  --braw is the published colour: used as the FILL of dots and pills, with the contrast-safe
 *  version (--b) as a thin ring around dots, so e.g. Cognex yellow stays yellow but is still visible. */
export function brandStyle(b) {
  const raw = b.colour_hex.toUpperCase(), l = accentFor(raw, "light"), d = accentFor(raw, "dark");
  return `--bl:${l};--bd:${d};--bli:${inkOn(l)};--bdi:${inkOn(d)};--braw:${raw};--brawi:${inkOn(raw)}`;
}

/** CSV with "|" for lists (same format as data/*.csv). */
export function toCSV(rows, columns) {
  const cell = (v) => {
    if (v == null) return "";
    const s = Array.isArray(v) ? v.join("|") : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}

export const megapixels = (c) => (c.res_h_px && c.res_v_px ? (c.res_h_px * c.res_v_px) / 1e6 : null);
