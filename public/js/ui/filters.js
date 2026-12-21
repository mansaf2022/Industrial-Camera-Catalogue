// Filter sidebar: search, brand chips, interface / shutter / mono-colour checkboxes,
// min-max sliders for numeric specs, and a working-distance check for 3D.
import { esc, num, inkOn, megapixels, brandStyle } from "../util.js";

/** Numeric filters. Shown only for the listed categories, and only if the values differ. */
export const METRICS = [
  { key: "mp", label: "Resolution (MP)", get: megapixels, cats: ["area", "smart", "code-reader", "3d-area"], digits: 1 },
  { key: "pixels", label: "Line length (px)", get: (c) => c.res_h_px, cats: ["line"], digits: 0 },
  { key: "pixel", label: "Pixel size (µm)", get: (c) => c.pixel_um, cats: ["area", "smart", "code-reader", "line"], digits: 2 },
  { key: "fps", label: "Frame rate (fps)", get: (c) => c.fps_max, cats: ["area", "smart", "code-reader"], digits: 0 },
  { key: "lr", label: "Line / scan rate (kHz)", get: (c) => c.line_rate_khz, cats: ["line", "3d-profiler"], digits: 1 },
  { key: "fovfar", label: "FOV width at far end (mm)", get: (c) => c.fov_far_mm?.[0], cats: ["3d-profiler", "3d-area"], digits: 0 },
];
const IS3D = (cat) => cat === "3d-profiler" || cat === "3d-area";
const SLIDER_STEPS = 200;

export function emptyFilters() {
  return { q: "", brands: new Set(), iface: new Set(), shutter: new Set(), mc: new Set(), ranges: {}, wd: null };
}

const normIface = (s) => s.replace(/\s+/g, " ").trim();

/** Apply every filter except the category (already applied by the caller). */
export function applyFilters(cams, f, cat, brandOf) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return cams.filter((c) => {
    if (words.length) {
      const hay = [c.model, c.family, brandOf(c).name, c.sensor_model, c.sensor_format, c.id, ...(c.variants || []), ...(c.interface || [])].join(" ").toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    if (f.brands.size && !f.brands.has(c.brand)) return false;
    if (f.iface.size && !(c.interface || []).some((i) => f.iface.has(normIface(i)))) return false;
    if (f.shutter.size && !f.shutter.has(c.shutter)) return false;
    if (f.mc.size && !(c.mono_color || []).some((m) => f.mc.has(m))) return false;
    for (const m of METRICS) {
      const r = f.ranges[m.key];
      if (!r || !m.cats.includes(cat)) continue;
      const v = m.get(c);
      if (v == null || v < r[0] - 1e-9 || v > r[1] + 1e-9) return false;
    }
    if (f.wd != null && IS3D(cat)) {
      if (c.clearance_mm == null || f.wd < c.clearance_mm || f.wd > c.clearance_mm + c.range_mm) return false;
    }
    return true;
  });
}

export function activeCount(f) {
  return (f.q ? 1 : 0) + f.brands.size + f.iface.size + f.shutter.size + f.mc.size + Object.keys(f.ranges).length + (f.wd != null ? 1 : 0);
}

const uniq = (a) => [...new Set(a)].sort((x, y) => x.localeCompare(y));

/** Build the sidebar for the cameras in the current category. onChange(rerenderSidebar?) */
// Many brands: show the ones with most cameras (plus any selected) until "Show all" is pressed.
const BRAND_LIMIT = 10;
let showAllBrands = false;
function brandChips(present, cams, f) {
  const count = new Map(present.map((b) => [b.id, cams.filter((c) => c.brand === b.id).length]));
  const top = new Set([...present].sort((a, b) => count.get(b.id) - count.get(a.id)).slice(0, BRAND_LIMIT).map((b) => b.id));
  const shown = showAllBrands || present.length <= BRAND_LIMIT + 2 ? present : present.filter((b) => top.has(b.id) || f.brands.has(b.id));
  const chips = shown.map((b) => {
    const on = f.brands.has(b.id);
    return `<button type="button" class="chip${on ? " on" : ""}" data-brand="${b.id}" aria-pressed="${on}" style="${brandStyle(b)}"><i></i>${esc(b.name)} <span class="count">${count.get(b.id)}</span></button>`;
  }).join("");
  const more = present.length - shown.length;
  return chips + (more > 0 ? `<button type="button" class="link" data-more-brands aria-expanded="false">+ ${more} more brands</button>`
    : showAllBrands && present.length > BRAND_LIMIT + 2 ? `<button type="button" class="link" data-more-brands aria-expanded="true">Show fewer</button>` : "");
}

export function renderFilters(root, { cams, cat, f, brands, onChange }) {
  brands = [...brands].sort((a, b) => a.name.localeCompare(b.name));
  const present = brands.filter((b) => cams.some((c) => c.brand === b.id));
  const ifaces = uniq(cams.flatMap((c) => (c.interface || []).map(normIface)));
  const shutters = uniq(cams.map((c) => c.shutter).filter(Boolean));
  const mcs = uniq(cams.flatMap((c) => c.mono_color || []));
  const metrics = METRICS.filter((m) => m.cats.includes(cat)).map((m) => {
    const vals = cams.map(m.get).filter((v) => v != null);
    return { ...m, lo: Math.min(...vals), hi: Math.max(...vals), n: vals.length };
  }).filter((m) => m.n > 1 && m.hi > m.lo);

  const checks = (name, values, set, label = (v) => v) => values.length < 2 ? "" : `
    <fieldset><legend>${name}</legend>
      ${values.map((v) => `<label class="check"><input type="checkbox" data-group="${name}" value="${esc(v)}"${set.has(v) ? " checked" : ""}> ${esc(label(v))}</label>`).join("")}
    </fieldset>`;

  root.innerHTML = `
    <div class="filters-head">
      <h2>Filters</h2>
      <button type="button" class="link" data-clear>Clear all</button>
    </div>
    <label class="field"><span>Search</span>
      <input type="search" data-q placeholder="Model, sensor, family…" value="${esc(f.q)}" autocomplete="off">
    </label>
    ${present.length ? `<fieldset><legend>Brand</legend><div class="chips">
      ${brandChips(present, cams, f)}
    </div></fieldset>` : ""}
    ${IS3D(cat) ? `<label class="field"><span>Must measure at distance (mm)</span>
      <input type="number" data-wd min="0" step="1" placeholder="e.g. 500" value="${f.wd ?? ""}" inputmode="decimal">
      <small>Keeps sensors whose working range includes this distance.</small></label>` : ""}
    ${metrics.map((m) => {
      const r = f.ranges[m.key] || [m.lo, m.hi];
      const step = (m.hi - m.lo) / SLIDER_STEPS;
      return `<fieldset class="range" data-metric="${m.key}" data-lo="${m.lo}" data-hi="${m.hi}"><legend>${m.label}</legend>
        <div class="range-vals"><output data-out="0">${num(r[0], m.digits)}</output> – <output data-out="1">${num(r[1], m.digits)}</output></div>
        <div class="dual">
          <input type="range" min="${m.lo}" max="${m.hi}" step="${step}" value="${r[0]}" data-i="0" aria-label="${m.label} minimum">
          <input type="range" min="${m.lo}" max="${m.hi}" step="${step}" value="${r[1]}" data-i="1" aria-label="${m.label} maximum">
        </div></fieldset>`;
    }).join("")}
    ${checks("Interface", ifaces, f.iface)}
    ${checks("Shutter", shutters, f.shutter)}
    ${checks("Mono / colour", mcs, f.mc)}
  `;

  // ---- events ----
  root.querySelector("[data-clear]").addEventListener("click", () => {
    Object.assign(f, emptyFilters());
    onChange(true);
  });
  const q = root.querySelector("[data-q]");
  q.addEventListener("input", () => { f.q = q.value; onChange(false); });
  root.querySelectorAll("[data-brand]").forEach((btn) => btn.addEventListener("click", () => {
    const id = btn.dataset.brand;
    f.brands.has(id) ? f.brands.delete(id) : f.brands.add(id);
    const on = f.brands.has(id);
    btn.classList.toggle("on", on); btn.setAttribute("aria-pressed", on);
    onChange(false);
  }));
  root.querySelector("[data-more-brands]")?.addEventListener("click", () => {
    showAllBrands = !showAllBrands;
    renderFilters(root, { cams, cat, f, brands, onChange });
    root.querySelector("[data-more-brands]")?.focus();
  });
  const wd = root.querySelector("[data-wd]");
  wd?.addEventListener("input", () => { f.wd = wd.value === "" ? null : Number(wd.value); onChange(false); });
  const groups = { Interface: f.iface, Shutter: f.shutter, "Mono / colour": f.mc };
  root.querySelectorAll("input[data-group]").forEach((cb) => cb.addEventListener("change", () => {
    const set = groups[cb.dataset.group];
    cb.checked ? set.add(cb.value) : set.delete(cb.value);
    onChange(false);
  }));
  root.querySelectorAll("fieldset.range").forEach((fs) => {
    const m = METRICS.find((x) => x.key === fs.dataset.metric);
    const lo = Number(fs.dataset.lo), hi = Number(fs.dataset.hi);
    const [a, b] = fs.querySelectorAll("input[type=range]");
    const update = (moved) => {
      let x = Number(a.value), y = Number(b.value);
      if (x > y) { if (moved === a) { y = x; b.value = y; } else { x = y; a.value = x; } }
      fs.querySelector('[data-out="0"]').textContent = num(x, m.digits);
      fs.querySelector('[data-out="1"]').textContent = num(y, m.digits);
      const tol = (hi - lo) / SLIDER_STEPS / 2;
      const full = x <= lo + tol && y >= hi - tol;
      if (full) delete f.ranges[m.key]; else f.ranges[m.key] = [x, y];
      onChange(false);
    };
    a.addEventListener("input", () => update(a));
    b.addEventListener("input", () => update(b));
  });
}
