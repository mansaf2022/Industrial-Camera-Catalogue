// Requirements wizard: pick an application, enter the requirement, see what it needs
// and every matching camera ranked, with the reason each one fails.
import { esc, num, catLabel, brandStyle } from "../util.js";
import { APPS, rank, requiredPixels } from "../calc.js";
import { renderForm, normalise } from "./reqform.js";
import { pinButton, syncPins } from "./compare.js";

const STATUS = {
  pass: ["Meets", "ok"], warn: ["Meets, with a caution", "caution"], unknown: ["Can't tell (missing data)", "unknown"], fail: ["Doesn't meet", "bad"],
};
export const badge = (s) => `<span class="badge ${STATUS[s][1]}">${STATUS[s][0]}</span>`;
const APP_HELP = {
  "2d": "Inspect or measure parts in a single image.",
  code: "Read 1D barcodes or 2D codes (Data Matrix, QR).",
  line: "Continuous material or long parts moving past a line.",
  "3d": "Measure height, volume or shape.",
};

/** Camera-independent requirement summary. */
function needs(r, S) {
  const rows = [];
  if (r.app === "2d") {
    const op = r.feature / r.ppf;
    const px = [requiredPixels(r.fov_w, r.feature, r.ppf), r.fov_h > 0 ? requiredPixels(r.fov_h, r.feature, r.ppf) : null];
    rows.push(["Object pixel", `≤ ${num(op, 4)} mm`], ["Sensor pixels", px[1] ? `≥ ${px[0]} × ${px[1]}` : `≥ ${px[0]} across`]);
    if (px[1]) rows.push(["Resolution", `≥ ${num((px[0] * px[1]) / 1e6, 1)} MP`]);
    if (r.speed > 0) rows.push(["Max exposure", `${num(((S.blur_px_max * op) / r.speed) * 1e6, 0)} µs for ≤ ${S.blur_px_max} px blur`]);
  } else if (r.app === "code") {
    const t = S.ppm[r.code_type === "1d" ? "1d" : "2d"];
    const op = r.module / t.min;
    rows.push(["Object pixel", `≤ ${num(op, 4)} mm (${t.min} px per ${r.code_type === "1d" ? "bar" : "module"})`]);
    rows.push(["Sensor pixels", `≥ ${Math.ceil(r.fov_w / op)} × ${Math.ceil(r.fov_h / op)}`]);
    if (r.speed > 0 && r.fov_h > r.code_len) rows.push(["Frame rate", `≥ ${num((S.reads_per_pass_min * r.speed) / (r.fov_h - r.code_len), 1)} fps for ${S.reads_per_pass_min} reads per pass`]);
    if (r.speed > 0) rows.push(["Max exposure", `${num(((S.blur_px_max * op) / r.speed) * 1e6, 0)} µs`]);
  } else if (r.app === "line") {
    const op = r.feature / r.ppf;
    rows.push(["Object pixel", `≤ ${num(op, 4)} mm`], ["Line length", `≥ ${requiredPixels(r.fov_w, r.feature, r.ppf)} px`]);
    if (r.speed > 0) rows.push(["Line rate", `≥ ${num(r.speed / op / 1000, 1)} kHz at that pixel size`]);
  } else {
    const xy = (r.feature / r.ppf) * 1000;
    rows.push(["FOV", `≥ ${num(r.fov_w, 0)} mm${r.fov_h > 0 ? ` × ${num(r.fov_h, 0)} mm (snapshot)` : ""}`], ["Measurement range", `≥ ${num(r.height, 1)} mm`],
      ["XY resolution", `≤ ${num(xy, 1)} µm`], ["Z resolution", `≤ ${num(r.z_step, 1)} µm`]);
    if (r.speed > 0) rows.push(["Profile rate", `≥ ${num(r.speed / xy, 2)} kHz (profilers)`]);
  }
  return `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`;
}

function issueText(x) { return `${x.label}: ${x.value}${x.need ? ` (need ${x.need})` : ""}${x.level !== "fail" && x.note ? ` – ${x.note}` : ""}`; }

export function renderWizard(root, { cameras, brandOf, S, req, onReq, href }) {
  root.innerHTML = `
    <div class="page-head"><h2>Calculator</h2><p class="muted">Enter exact figures. Every camera of the right type is checked and ranked. New to cameras? <a href="#/find">Answer a few questions</a> instead.</p></div>
    <div class="app-pick" role="radiogroup" aria-label="Application">
      ${Object.entries(APPS).map(([k, a]) => `<button type="button" role="radio" aria-checked="${k === req.app}" data-app="${k}" class="app-card">
        <strong>${esc(a.label)}</strong><span>${esc(APP_HELP[k])}</span><small>${a.cats.map(catLabel).join(" · ")}</small></button>`).join("")}
    </div>
    <div class="wiz-grid">
      <section class="card"><h3>Your requirement</h3><div data-form></div></section>
      <section class="card"><h3>What that needs</h3><div data-needs></div><p class="note">Independent of any camera. Thresholds come from the site settings.</p></section>
    </div>
    <section class="card">
      <div class="card-bar"><h3 data-count>Cameras</h3>
        <label class="check"><input type="checkbox" data-showfail> Show cameras that don't meet it</label></div>
      <div data-results></div>
    </section>`;

  const form = root.querySelector("[data-form]");
  const showFail = root.querySelector("[data-showfail]");
  const update = () => {
    root.querySelector("[data-needs]").innerHTML = needs(req, S);
    const pool = cameras.filter((c) => APPS[req.app].cats.includes(c.category));
    const ranked = rank(pool, req, S);
    const good = ranked.filter((x) => x.status === "pass" || x.status === "warn").length;
    root.querySelector("[data-count]").textContent = `${good} of ${pool.length} cameras meet this`;
    const shown = showFail.checked ? ranked : ranked.filter((x) => x.status !== "fail");
    root.querySelector("[data-results]").innerHTML = shown.length ? `<ul class="ranked">${shown.map(({ cam, status, checks }) => {
      const b = brandOf(cam);
      const issues = checks.filter((x) => x.level !== "pass");
      const passed = checks.filter((x) => x.level === "pass");
      return `<li style="${brandStyle(b)}">
        <a class="ranked-link" href="${href(cam.id)}">
          <div class="ranked-main"><span class="brand-tag"><i></i>${esc(b.name)}</span>
            <strong>${esc(cam.model)}</strong>${cam.verify ? ' <span class="verify">verify</span>' : ""}
            <span class="muted small">${esc(catLabel(cam.category))}</span></div>
          ${badge(status)}
        </a>
        <div class="ranked-pin">${pinButton(cam.id)}</div>
        ${passed.length ? `<div class="ranked-vals">${passed.map((x) => `<span>${esc(x.label)} <b>${esc(x.value)}</b></span>`).join("")}</div>` : ""}
        ${issues.length ? `<ul class="issues">${issues.map((x) => `<li class="${x.level}">${esc(issueText(x))}</li>`).join("")}</ul>` : ""}
      </li>`;
    }).join("")}</ul>`
      : `<p class="empty">No camera in the data meets this yet. Tick "show cameras that don't meet it" to see how close they get.</p>`;
    syncPins(root);
  };

  root.querySelectorAll("[data-app]").forEach((btn) => btn.addEventListener("click", () => {
    if (btn.dataset.app === req.app) return;
    onReq(normalise(btn.dataset.app, {}, S), true);
  }));
  root.querySelector(".app-pick").addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const keys = Object.keys(APPS);
    const i = (keys.indexOf(req.app) + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1) + keys.length) % keys.length;
    e.preventDefault();
    onReq(normalise(keys[i], {}, S), true);
    root.querySelector(`[data-app="${keys[i]}"]`)?.focus();
  });
  showFail.addEventListener("change", update);
  renderForm(form, req, (r) => { onReq(r, false); update(); });
  update();
}
