// App shell: loads the generated data and routes between the views (all state is in the URL hash):
//   #/finder?cat=area&b=basler,cognex&q=imx&s=fps.desc   browse and filter
//   #/find/2?task=defect&w=200…                        questionnaire step
//   #/find/result?…                                      shortlist with reasons
//   #/wizard?app=2d&w=200&h=150&f=0.5...                  requirement -> ranked cameras
//   #/camera/<id>?app=2d&w=...                            one camera, live calculation
import { CATEGORIES, esc } from "./util.js";
import { initTheme } from "./ui/theme.js";
import { renderFilters, applyFilters, emptyFilters, activeCount } from "./ui/filters.js";
import { renderTable, sortRows, COLSETS } from "./ui/table.js";
import { renderFind } from "./ui/find.js";
import { renderWizard } from "./ui/wizard.js";
import { renderCamera, appsFor } from "./ui/detail.js";
import { normalise, fromQuery, toQuery, saveReq, loadReq } from "./ui/reqform.js";
import { getPinned, togglePin, replacePinned, clearPinned, syncPins, renderTray, renderCompare, MAX } from "./ui/compare.js";

const $ = (s) => document.querySelector(s);
const state = { cat: "all", sort: null, f: emptyFilters(), open: new Set() };
let cameras = [], brands = [], brandMap = new Map(), camMap = new Map(), S = null;
let lastList = "#/finder";
let currentView = "finder";
let findShown = null; // the questionnaire step on screen, to move focus only when it changes
const brandOf = (c) => brandMap.get(c.brand) || { name: c.brand, colour_hex: "#888888" };
const SITE = "Industrial Camera Catalogue";

initTheme($("#theme"));
main().catch((err) => {
  console.error(err);
  showView("finder");
  $("#status").innerHTML = location.protocol === "file:"
    ? `This page needs a local web server. In the project folder run <code>python -m http.server 8765 --directory public</code> and open <code>http://localhost:8765</code>.`
    : `Could not load the camera data (${esc(err.message)}).`;
  $("#status").classList.add("error");
});

async function main() {
  const get = (p) => fetch(p, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); });
  const [cams, brs, meta, settings] = await Promise.all(["cameras", "brands", "meta", "settings"].map((n) => get(`data/${n}.json`)));
  cameras = cams; brands = brs; S = settings;
  brandMap = new Map(brs.map((b) => [b.id, b]));
  camMap = new Map(cams.map((c) => [c.id, c]));
  $("#updated").textContent = new Date(meta.built).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  $("#total").textContent = `${meta.count} cameras · ${meta.brands} brands`;
  // Drop pinned ids that no longer exist in the data.
  replacePinned(getPinned().filter((id) => camMap.has(id)));
  document.addEventListener("click", onGlobalClick);
  addEventListener("compare-change", () => {
    syncPins();
    if (currentView === "compare") showCompare(new URLSearchParams());
    else drawTray();
  });
  addEventListener("storage", (e) => { if (e.key === "compare") dispatchEvent(new CustomEvent("compare-change")); });
  addEventListener("beforeprint", beforePrint);
  addEventListener("afterprint", afterPrint);
  $("#filters-toggle").addEventListener("click", () => toggleDrawer());
  $("#filters-close").addEventListener("click", () => toggleDrawer(false));
  $("#scrim").addEventListener("click", () => toggleDrawer(false));
  $("#hero-browse").addEventListener("click", () => {
    $("#tabs").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    $("#results").focus({ preventScroll: true });
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") toggleDrawer(false); });
  addEventListener("hashchange", route);
  route();
}

// ---------- router ----------
function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, query = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  return { view: parts[0] || "finder", arg: parts[1] ? decodeURIComponent(parts[1]) : null, params: new URLSearchParams(query) };
}
function route() {
  const { view, arg, params } = parseHash();
  toggleDrawer(false);
  if (view === "find") showFind(arg, params);
  else if (view === "wizard") showWizard(params);
  else if (view === "compare") showCompare(params, true);
  else if (view === "camera" && camMap.has(arg)) showCamera(camMap.get(arg), params);
  else { if (view === "camera") history.replaceState(null, "", "#/finder"); showFinder(params); }
  drawTray();
  syncPins();
}
function showView(name) {
  currentView = name;
  if (name !== "find") findShown = null;
  for (const v of ["find", "finder", "wizard", "camera", "compare"]) $(`#view-${v}`).hidden = v !== name;
  document.querySelectorAll(".nav a").forEach((a) => a.setAttribute("aria-current", a.dataset.view === name ? "page" : "false"));
}
const drawTray = () => renderTray($("#tray"), { camMap, brandOf, hidden: currentView === "compare" });

// ---------- compare ----------
function showCompare(params, fromRoute = false) {
  showView("compare");
  document.title = `Compare cameras · ${SITE}`;
  // A shared link (#/compare?ids=a,b) replaces the tray with those cameras.
  const ids = (params.get("ids") || "").split(",").map(decodeURIComponent).filter((id) => camMap.has(id)).slice(0, MAX);
  if (fromRoute && ids.length && ids.join() !== getPinned().join()) { replacePinned(ids); return; } // compare-change re-renders
  const pinned = getPinned();
  setHash(pinned.length ? `#/compare?ids=${pinned.map(encodeURIComponent).join(",")}` : "#/compare");
  const req = loadReq();
  renderCompare($("#view-compare"), {
    cams: pinned.map((id) => camMap.get(id)).filter(Boolean), brandOf, S, req,
    wizardHref: req ? `#/wizard?${toQuery(req)}` : "#/wizard",
    onRemove: (id) => togglePin(id),
  });
  drawTray();
}

function onGlobalClick(e) {
  const pin = e.target.closest("[data-pin]");
  if (pin) {
    e.preventDefault();
    if (!togglePin(pin.dataset.pin)) toast(`Compare holds up to ${MAX} cameras. Remove one first.`);
    return;
  }
  const unpin = e.target.closest("[data-unpin]");
  if (unpin) { togglePin(unpin.dataset.unpin); return; }
  if (e.target.closest("[data-clear-compare]")) { clearPinned(); return; }
  const disabled = e.target.closest('a[aria-disabled="true"]');
  if (disabled) { e.preventDefault(); toast("Pin at least 2 cameras to compare."); }
}
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

// ---------- print ----------
let openedForPrint = [];
function beforePrint() {
  $("#print-meta").textContent = `Printed ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · ${location.href}`;
  openedForPrint = [...document.querySelectorAll("details:not([open])")];
  openedForPrint.forEach((d) => (d.open = true));
}
function afterPrint() { openedForPrint.forEach((d) => (d.open = false)); openedForPrint = []; }
const setHash = (h) => { if (location.hash !== h) history.replaceState(null, "", h); };

// ---------- requirement (shared by wizard and camera page) ----------
function currentReq(params, allowedApps) {
  const fromUrl = fromQuery(params);
  let partial = fromUrl.app ? fromUrl : loadReq() || {};
  let app = partial.app;
  if (allowedApps && !allowedApps.includes(app)) { app = allowedApps[0]; partial = {}; }
  return normalise(app || "2d", partial, S);
}

// ---------- questionnaire ----------
function showFind(step, params) {
  const now = step === "result" ? "result" : step || "1", before = findShown;
  showView("find");
  document.title = `${now === "result" ? "Your camera shortlist" : "Find a camera for your project"} · ${SITE}`;
  renderFind($("#view-find"), { step: now, params, cameras, brandOf, S, setHash, onCompare: (ids) => { replacePinned(ids); location.hash = `#/compare?ids=${ids.map(encodeURIComponent).join(",")}`; } });
  if (now === "result") lastList = location.hash;
  const strip = $("#view-find .steps"), current = strip.querySelector("[aria-current]"); // on a phone the steps scroll sideways
  strip.scrollLeft = current.getBoundingClientRect().left - strip.getBoundingClientRect().left - 12;
  if (before !== now) scrollTo(0, 0);
  if (before && before !== now) $("#find-title").focus({ preventScroll: true });
  findShown = now;
}

// ---------- wizard ----------
function showWizard(params) {
  showView("wizard");
  document.title = `Camera calculator · ${SITE}`;
  const draw = (req) => {
    saveReq(req);
    setHash(`#/wizard?${toQuery(req)}`);
    lastList = location.hash;
    renderWizard($("#view-wizard"), {
      cameras, brandOf, S, req,
      href: (id) => `#/camera/${encodeURIComponent(id)}?${toQuery(req)}`,
      onReq: (r, redraw) => {
        saveReq(r);
        setHash(`#/wizard?${toQuery(r)}`);
        lastList = location.hash;
        if (redraw) { draw(r); $(`#view-wizard [data-app="${r.app}"]`)?.focus(); }
      },
    });
  };
  draw(currentReq(params));
}

// ---------- camera page ----------
function showCamera(cam, params) {
  showView("camera");
  const b = brandOf(cam);
  document.title = `${b.name} ${cam.model} · ${SITE}`;
  const base = `#/camera/${encodeURIComponent(cam.id)}`;
  const draw = (req) => {
    saveReq(req);
    setHash(`${base}?${toQuery(req)}`);
    renderCamera($("#view-camera"), {
      cam, brand: b, S, req, backHref: lastList,
      onReq: (r, redraw) => { saveReq(r); setHash(`${base}?${toQuery(r)}`); if (redraw) draw(r); },
    });
    syncPins($("#view-camera"));
  };
  draw(currentReq(params, appsFor(cam.category)));
  scrollTo(0, 0);
}

// ---------- finder ----------
function showFinder(params) {
  showView("finder");
  document.title = `${SITE} – compare 2D, line scan, smart, 3D and code-reader cameras`;
  const cat = params.get("cat");
  state.cat = CATEGORIES.some((c) => c.id === cat) ? cat : "all";
  state.f = emptyFilters();
  state.f.q = params.get("q") || "";
  (params.get("b") || "").split(",").filter((id) => brandMap.has(id)).forEach((id) => state.f.brands.add(id));
  const [key, dir] = (params.get("s") || "").split(".");
  state.sort = key ? { key, dir: dir === "desc" ? "desc" : "asc" } : null;
  // The hero is for the plain start page. A shared link to a filtered list opens straight on the list.
  $("#hero").hidden = params.size > 0;
  renderTabs();
  renderAll(true);
}
function writeFinderHash() {
  const p = new URLSearchParams();
  if (state.cat !== "all") p.set("cat", state.cat);
  if (state.f.brands.size) p.set("b", [...state.f.brands].join(","));
  if (state.f.q) p.set("q", state.f.q);
  if (state.sort) p.set("s", `${state.sort.key}.${state.sort.dir}`);
  setHash(p.toString() ? `#/finder?${p}` : "#/finder");
  lastList = location.hash;
}

function renderTabs() {
  const tabs = $("#tabs");
  tabs.innerHTML = CATEGORIES.map((c) => {
    const n = c.id === "all" ? cameras.length : cameras.filter((x) => x.category === c.id).length;
    const on = c.id === state.cat;
    return `<button type="button" role="tab" id="tab-${c.id}" aria-selected="${on}" aria-controls="results" tabindex="${on ? 0 : -1}" data-cat="${c.id}"${n ? "" : " disabled"}>${c.label} <span class="count">${n.toLocaleString("en")}</span></button>`;
  }).join("");
  const btns = [...tabs.querySelectorAll("button")];
  btns.forEach((b) => b.addEventListener("click", () => selectCat(b.dataset.cat)));
  tabs.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const enabled = btns.filter((b) => !b.disabled);
    let i = enabled.indexOf(document.activeElement);
    i = e.key === "Home" ? 0 : e.key === "End" ? enabled.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + enabled.length) % enabled.length;
    e.preventDefault();
    selectCat(enabled[i].dataset.cat);
    $(`#tab-${enabled[i].dataset.cat}`).focus();
  };
}
function selectCat(cat) {
  if (cat === state.cat) return;
  state.cat = cat;
  const { q, brands: bs } = state.f;            // keep search and brands; ranges/checkboxes are per category
  state.f = { ...emptyFilters(), q, brands: bs };
  if (state.sort && !COLSETS[cat].includes(state.sort.key)) state.sort = null;
  renderTabs();
  renderAll(true);
}

function renderAll(withSidebar) {
  const inCat = state.cat === "all" ? cameras : cameras.filter((c) => c.category === state.cat);
  if (withSidebar) renderFilters($("#filters-body"), { cams: inCat, cat: state.cat, f: state.f, brands, onChange: (full) => renderAll(full) });
  const rows = sortRows(applyFilters(inCat, state.f, state.cat, brandOf), state.sort, state.cat, brandOf);
  renderResults(rows, inCat.length);
  syncPins($("#results-table"));
  writeFinderHash();
}

function renderResults(rows, ofN) {
  const focusedId = document.activeElement?.closest?.("tr.row")?.dataset.id;
  const n = activeCount(state.f);
  $("#filters-toggle").textContent = n ? `Filters (${n})` : "Filters";
  $("#status").classList.remove("error");
  $("#status").textContent = rows.length === ofN ? `${rows.length} camera${rows.length === 1 ? "" : "s"}` : `${rows.length} of ${ofN} cameras match`;
  $("#empty").hidden = rows.length > 0;
  $("#results-table").hidden = rows.length === 0;
  renderTable($("#results-table"), {
    rows, cat: state.cat, sort: state.sort, brandOf, open: state.open,
    onSort: (key) => {
      state.sort = state.sort?.key === key ? (state.sort.dir === "asc" ? { key, dir: "desc" } : null) : { key, dir: "asc" };
      renderAll(false);
      $(`#results-table th button[data-sort="${key}"]`)?.focus();
    },
    onToggle: (id) => {
      state.open.has(id) ? state.open.delete(id) : state.open.add(id);
      renderAll(false);
      const tr = document.querySelector(`#results-table tr.row[data-id="${CSS.escape(id)}"]`);
      tr?.focus({ preventScroll: true });
      // Bring the opened details into view: on the last row they open below the table's scroll area.
      const detailRow = state.open.has(id) ? tr?.nextElementSibling : null;
      const target = detailRow?.classList.contains("detail-row") ? detailRow : tr;
      if (!target) return;
      target.scrollIntoView({ block: "nearest" }); // scrolls the table box (and the page if needed)
      // The page doesn't know about the fixed compare tray, so make sure the target ends above it.
      const trayH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tray-h")) || 0;
      const over = target.getBoundingClientRect().bottom - (innerHeight - trayH) + 8;
      if (over > 0) scrollBy({ top: over, behavior: "smooth" });
    },
  });
  if (focusedId && !document.activeElement?.closest?.("#results-table")) {
    document.querySelector(`#results-table tr.row[data-id="${CSS.escape(focusedId)}"]`)?.focus();
  }
}

function toggleDrawer(force) {
  const open = force ?? !document.body.classList.contains("drawer-open");
  document.body.classList.toggle("drawer-open", open);
  $("#filters-toggle").setAttribute("aria-expanded", open);
  if (open) $("#filters-body input, #filters-body button")?.focus();
}
