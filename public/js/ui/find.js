// Questionnaire view: one step at a time with a live sketch and count, then a shortlist with reasons.
// All answers are in the page address, and also kept in this browser so a reload doesn't lose them.
import { esc, num, brandStyle, catLabel } from "../util.js";
import { keySpec } from "./table.js";
import { pinButton, syncPins } from "./compare.js";
import { toQuery, saveReq } from "./reqform.js";
import { APPS } from "../calc.js";
import { STEPS, question, appOf, isShown, textFor, activeAnswers, readAnswers, writeAnswers, parseAnswer, mattersFor, answerText } from "../find/questions.js";
import { shortlist, canSize, kit, PICKS } from "../find/engine.js";

const KEY = "camera-find";
const MORE = 20, NEAR = 30; // cameras added by "Show more", and near misses listed
const LEVEL = { pass: "Met", warn: "Check", unknown: "Ask the maker", info: "Note", fail: "Not met" };
const int = (n) => n.toLocaleString("en");
const plural = (n, one, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;

export const findHash = (step, a) => { const q = writeAnswers(a); return `#/find/${step}${q ? `?${q}` : ""}`; };
const save = (a) => { try { localStorage.setItem(KEY, writeAnswers(a)); } catch {} };
function savedAnswers() { try { return readAnswers(new URLSearchParams(localStorage.getItem(KEY) || "")); } catch { return {}; } }

/** ctx: { step, params, cameras, brandOf, S, setHash, onCompare } */
export function renderFind(root, ctx) {
  const fromUrl = readAnswers(ctx.params);
  const a = Object.keys(fromUrl).length ? fromUrl : savedAnswers();
  save(a);
  const go = (step) => { location.hash = findHash(step, a); };
  const reset = () => { save({}); if (location.hash === "#/find/1") renderFind(root, { ...ctx, params: new URLSearchParams() }); else location.hash = "#/find/1"; };
  if (ctx.step === "result") {
    ctx.setHash(findHash("result", a));
    renderResult(root, a, { ...ctx, go, reset });
    return;
  }
  const i = Math.min(Math.max(parseInt(ctx.step, 10) || 1, 1), STEPS.length) - 1;
  ctx.setHash(findHash(i + 1, a));
  renderStep(root, a, i, { ...ctx, go, reset });
}

// ---------- steps ----------
const progress = (i, a) => { const on = activeAnswers(a); return `<nav aria-label="Questionnaire steps"><ol class="steps">${STEPS.map((s, n) => {
  const done = s.questions.some((q) => on[q.id] !== undefined);
  return `<li><button type="button" data-go="${n + 1}"${n === i ? ' aria-current="step"' : ""} class="${done ? "done" : ""}">${esc(s.title)}${done ? '<span class="sr-only"> (answered)</span>' : ""}</button></li>`;
}).join("")}<li><button type="button" data-go="result"${i === -1 ? ' aria-current="step"' : ""}>Shortlist</button></li></ol></nav>`; };

function field(q, a) {
  const v = a[q.id], id = `q-${q.id}`, help = textFor(q.help, a), why = mattersFor(q, a), hide = isShown(q, a) ? "" : " hidden";
  const hints = [help && "help", why.length && "why"].filter(Boolean);
  const extra = `${help ? `<p class="q-help" id="${id}-help">${esc(help)}</p>` : ""}${why.length ? `<div class="q-why" id="${id}-why">${why.map((m) => `<p><strong>${esc(m.who)}:</strong> ${esc(m.text)}</p>`).join("")}</div>` : ""}`;
  const described = hints.length ? ` aria-describedby="${hints.map((h) => `${id}-${h}`).join(" ")}"` : "";
  if (q.type === "number") {
    return `<div class="q q-num" data-box="${q.id}"${hide}><label for="${id}">${esc(textFor(q.label, a))}</label>
      <div class="unit-input"><input id="${id}" data-q="${q.id}" type="number" inputmode="decimal" step="any" min="0" value="${v ?? ""}"${described}><span>${esc(q.unit)}</span></div>
      <p class="q-error" id="${id}-error" role="alert" hidden>Enter a number above 0.</p>${extra}</div>`;
  }
  const type = q.type === "multi" ? "checkbox" : "radio", on = [].concat(v ?? []);
  return `<fieldset class="q" data-box="${q.id}"${hide}${described}><legend>${esc(textFor(q.label, a))}</legend>${extra}
    <div class="opts">${q.options.map((o) => `<label class="opt"><input type="${type}" name="${id}" data-q="${q.id}" value="${o.id}"${on.includes(o.id) ? " checked" : ""}><span>${esc(o.label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ""}</span></label>`).join("")}</div>
    ${q.type === "choice" ? `<button type="button" class="link small" data-unset="${q.id}"${v === undefined ? " hidden" : ""}>Clear this answer</button>` : ""}</fieldset>`;
}

function renderStep(root, a, i, { cameras, S, setHash, go, reset }) {
  const step = STEPS[i], last = i === STEPS.length - 1;
  root.innerHTML = `
    <div class="page-head"><h2 tabindex="-1" id="find-title">${i === 0 ? "Find a camera for your project" : esc(step.title)}</h2>
      <p class="muted">${i === 0 ? "Answer what you know. Cameras that can't do the job drop out, and you get a shortlist with reasons." : esc(step.intro)}</p></div>
    ${progress(i, a)}
    <div class="ask-grid">
      <form class="card ask" novalidate>
        <div class="q-list">${step.questions.map((q) => field(q, a)).join("")}</div>
        <div class="ask-nav">
          ${i ? `<button type="button" class="btn" data-go="${i}">Back</button>` : ""}
          <button type="submit" class="btn primary">${last ? "See the shortlist" : "Next"}</button>
          ${last ? "" : `<button type="button" class="link" data-go="result">Skip to the shortlist</button>`}
        </div>
      </form>
      <aside class="card so-far" aria-label="Result so far">
        <div data-sketch></div><div id="so-far" aria-live="polite"></div>
        <button type="button" class="link small" data-reset>Start again</button></aside>
    </div>`;

  const update = () => {
    save(a);
    setHash(findHash(i + 1, a));
    for (const q of step.questions) root.querySelector(`[data-box="${q.id}"]`).hidden = !isShown(q, a);
    root.querySelector("[data-sketch]").innerHTML = sketch(a);
    root.querySelector("#so-far").innerHTML = soFar(shortlist(cameras, a, S), a, cameras.length);
  };
  update();

  root.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); go(last ? "result" : i + 2); });
  root.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => go(b.dataset.go)));
  root.querySelector("[data-reset]").addEventListener("click", reset);
  root.querySelectorAll("[data-unset]").forEach((b) => b.addEventListener("click", () => {
    const boxes = [...root.querySelectorAll(`input[data-q="${b.dataset.unset}"]`)];
    boxes.forEach((x) => (x.checked = false));
    delete a[b.dataset.unset];
    b.hidden = true;
    boxes[0].focus();
    update();
  }));
  root.querySelectorAll("[data-q]").forEach((el) => el.addEventListener("input", () => {
    const q = question(el.dataset.q);
    const raw = q.type === "number" ? el.value : [...root.querySelectorAll(`[data-q="${q.id}"]:checked`)].map((x) => x.value).join(",");
    const v = parseAnswer(q, raw);
    if (v === undefined) delete a[q.id]; else a[q.id] = v;
    if (q.type === "number") {
      const bad = v === undefined && (raw.trim() !== "" || el.validity.badInput);
      root.querySelector(`#q-${q.id}-error`).hidden = !bad;
      el.setAttribute("aria-invalid", bad);
    } else root.querySelector(`[data-unset="${q.id}"]`)?.removeAttribute("hidden");
    update();
  }));
}

/** A small drawing of the job that fills in with the answers. Not to scale. */
function sketch(answers) {
  const a = activeAnswers(answers), app = appOf(a), mm = (v) => `${num(v, 2)} mm`;
  const label = (x, y, text, anchor = "middle") => `<text x="${x}" y="${y}" text-anchor="${anchor}">${esc(text)}</text>`;
  const part = app === "line" ? '<path class="sk-part" d="M20 122H260V150H20Z"/>'
    : app === "3d" ? '<path class="sk-part" d="M84 140V124H118V108H162V124H196V140Z"/>' : '<rect class="sk-part" x="84" y="130" width="112" height="12"/>';
  const beam = app === "line" || app === "3d" ? '<path class="sk-beam" d="M140 50L62 140H218Z"/><path class="sk-line" d="M62 140H218"/>' : '<path class="sk-beam" d="M131 50H149L218 140H62Z"/>';
  const onPart = app === "code" ? [0, 5, 8, 14, 18, 21].map((x) => `<path class="sk-mark" d="M${128 + x} 131.5v9"/>`).join("") : app === "3d" ? "" : '<circle class="sk-spot" cx="154" cy="136" r="3.5"/>';
  const arrow = a.motion && a.motion !== "still" ? `<path class="sk-dim" d="M226 158H262M256 154L262 158L256 162"/>${label(262, 176, a.v ? `${num(a.v, 0)} mm/s` : "moving", "end")}` : "";
  const words = [app && APPS[app].label, a.w && `${mm(a.w)} wide`, a.wd && `${mm(a.wd)} away`].filter(Boolean).join(", ");
  return `<svg class="sketch" viewBox="0 0 280 184" role="img" aria-label="Sketch of your job${words ? `: ${esc(words)}` : ""}">
    <path class="sk-dim" d="M20 142.5H260"/>${part}${beam}${onPart}
    <rect class="sk-cam" x="118" y="10" width="44" height="28" rx="3"/><rect class="sk-lens" x="129" y="38" width="22" height="12"/>
    <path class="sk-dim" d="M62 152V164M218 152V164M62 158H218"/>${label(140, 176, a.w ? mm(a.w) : "width?")}
    <path class="sk-dim" d="M44 50V140M38 50H50M38 140H50"/>${label(51, 64, a.wd ? mm(a.wd) : "distance?", "start")}
    ${a.feat && app !== "3d" ? `<path class="sk-dim" d="M157 133L190 96"/>${label(192, 92, mm(a.feat), "start")}` : ""}${a.ht && app === "3d" ? `<path class="sk-dim" d="M204 108V140M200 108H208M200 140H208"/>${label(214, 104, mm(a.ht), "start")}` : ""}
    ${arrow}</svg>`;
}

/** Figures worked out from the answers: [label, value, note]. */
function figures({ req: r, op, px, mp, lineKhz, exposureUs, fps }) {
  return [
    op && ["One pixel covers", `${num(op, 3)} mm or less`, r.app === "code" ? "" : `${r.ppf} pixels across the detail`],
    px && [r.app === "line" ? "Pixels in the line" : "Pixels needed", `${px.map((x) => x && int(x)).filter(Boolean).join(" × ")}${px.length > 1 && !px[1] ? " across" : ""}`, mp ? `${num(mp, 1)} megapixels` : ""],
    lineKhz && ["Scan rate", `${num(lineKhz, 1)} kHz or more`, ""],
    exposureUs && ["Longest exposure", `${num(exposureUs, 0)} µs`, "to keep the picture sharp"],
    fps && ["Pictures per second", num(fps, 1), ""],
  ].filter(Boolean);
}
const figureList = (rows) => (rows.length ? `<dl class="figs">${rows.map(([k, v, n]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}${n ? `<small>${esc(n)}</small>` : ""}</dd></div>`).join("")}</dl>` : "");
const reasonList = (reasons) => `<ul class="cuts">${reasons.map((r) => `<li><span>${esc(r.label)}</span><b>${int(r.count)}</b></li>`).join("")}</ul>`;

function soFar(s, a, total) {
  return `<p class="big-count"><strong>${int(s.fits.length)}</strong> of ${int(total)} cameras still fit</p>
    ${s.app ? `<p class="small">Types for this job: ${esc(APPS[s.app].cats.map(catLabel).join(", "))}.</p>` : ""}
    ${figureList(figures(s.need))}
    ${s.reasons.length ? `<h3>Removed so far</h3>${reasonList(s.reasons.slice(0, 5))}` : ""}`;
}

// ---------- result ----------
const ORDER = { fail: 0, warn: 1, unknown: 2, pass: 3, info: 4 };
const byLevel = (checks) => [...checks].sort((x, y) => ORDER[x.level] - ORDER[y.level]);
const checkList = (checks) => `<ul class="why">${checks.map((k) => `<li class="${k.level}"><span class="lvl">${LEVEL[k.level]}</span><span><strong>${esc(k.label)}:</strong> ${esc(k.text)}</span></li>`).join("")}</ul>`;

function cameraCard(x, { brandOf, gapKeys, open, href }) {
  const b = brandOf(x.cam), checks = byLevel(x.checks.filter((k) => !gapKeys.has(k.key))), n = (l) => checks.filter((k) => k.level === l).length;
  const tally = [["ok", n("pass"), "met"], ["caution", n("warn"), "to check"], ["unknown", n("unknown"), "to ask"]]
    .filter(([, k]) => k).map(([cls, k, t]) => `<span class="badge ${cls}">${k} ${t}</span>`).join("");
  return `<li style="${brandStyle(b)}">
    <a class="ranked-link" href="${href(x.cam.id)}"><span class="ranked-main"><span class="brand-tag"><i></i>${esc(b.name)}</span> <strong>${esc(x.cam.model)}</strong> <span class="muted">${esc(catLabel(x.cam.category))}</span></span></a>
    <span class="ranked-pin no-print">${pinButton(x.cam.id)}</span>
    <div class="ranked-vals">${esc(keySpec(x.cam))}${x.cam.verify ? ' <span class="verify" title="Contains an inferred or second-hand value. See the camera page.">verify</span>' : ""}</div>
    ${checks.length ? `<details${open ? " open" : ""}><summary>${tally || "Notes"}</summary>${checkList(checks)}</details>` : ""}</li>`;
}

const summaryRows = (answers) => { const a = activeAnswers(answers); return STEPS.map((s, i) => ({ step: i + 1, title: s.title, rows: s.questions.filter((q) => a[q.id] !== undefined).map((q) => [textFor(q.label, a), answerText(q, a[q.id])]) })).filter((g) => g.rows.length); };
const FINAL = "This is a first selection from published data. Ask the makers about the open points, and test with real parts, lens and light before ordering.";

/** Plain text for an email or a project file. */
export function resultText(s, a, brandOf) {
  return [
    "Camera requirement", ...summaryRows(a).flatMap((g) => g.rows.map(([k, v]) => `- ${k.replace(/\?$/, "")}: ${v}`)),
    ...figures(s.need).map(([k, v, n]) => `- ${k}: ${v}${n ? ` (${n})` : ""}`),
    "", `Shortlist (first ${Math.min(PICKS, s.fits.length)} of ${int(s.fits.length)} that fit)`,
    ...s.fits.slice(0, PICKS).map((x) => `- ${brandOf(x.cam).name} ${x.cam.model}: ${keySpec(x.cam)}\n${byLevel(x.checks).map((k) => `    ${LEVEL[k.level]}: ${k.label}, ${k.text}`).join("\n")}\n    Source: ${x.cam.source_url}`),
    "", FINAL,
  ].join("\n");
}

/** The two answers that decide most, when they are missing: [text, step]. */
function missing(a, app) {
  if (!app) return [["what the camera should do", 1]];
  return [a.w == null && ["the width it must see", 2], app === "code" ? a.mod == null && ["the size of the code", 2] : a.feat == null && ["the smallest detail", 2], app === "line" && a.v == null && ["the speed", 3]].filter(Boolean);
}

function renderResult(root, a, { cameras, brandOf, S, go, reset, onCompare }) {
  const s = shortlist(cameras, a, S), gapKeys = new Set(s.gaps.map((g) => g.key)), answered = Object.keys(activeAnswers(a)).length;
  const lacks = missing(activeAnswers(a), s.app), req = canSize(s.need.req) ? s.need.req : null;
  if (req) saveReq(req); // the camera page and Compare then check against this job
  const href = (id) => `#/camera/${encodeURIComponent(id)}${req ? `?${toQuery(req)}` : ""}`;
  const alone = s.reasons.filter((r) => r.alone && r.key !== "type").sort((x, y) => y.alone - x.alone);
  const near = s.removed.filter((x) => x.fail === 1 && !x.checks.some((k) => k.key === "type")).sort((x, y) => x.warn + x.unknown - y.warn - y.unknown).slice(0, NEAR);
  const needs = kit(a), none = !s.fits.length;
  let shown = PICKS;
  root.innerHTML = `
    <div class="page-head"><h2 tabindex="-1" id="find-title">${!answered ? "No answers yet" : none ? "No camera fits all of this" : `${plural(s.fits.length, "camera fits", "cameras fit")} what you told us`}</h2>
      <p class="muted">${!answered ? "Every camera still fits. Answer a few questions to get a shortlist." : none ? "Change the requirement that matters least, or split the area between two cameras."
        : "Cameras with the fewest open points come first, then the smallest that does the job. Where several are equal, the top places go to different brands."}</p></div>
    ${progress(-1, a)}
    ${lacks.length && answered ? `<p class="callout">This list is only a rough start without ${lacks.map(([t, n]) => `<button type="button" class="link" data-go="${n}">${esc(t)}</button>`).join(" and ")}.</p>` : ""}
    ${none && alone.length ? `<section class="card near"><h3>What stands in the way</h3><ul>${alone.map((r) => `<li>Only <strong>${esc(r.label.toLowerCase())}</strong> rules out ${plural(r.alone, "camera")}.</li>`).join("")}</ul></section>` : ""}
    <div class="ask-grid result-grid">
      <div>
        ${s.gaps.length ? `<p class="callout"><strong>Ask the maker about these.</strong> We have no value for any fitting camera: ${esc(s.gaps.map((g) => g.label).join(", "))}.</p>` : ""}
        ${!none && answered ? `<ol class="ranked" id="fits"></ol><div class="ask-nav no-print"><button type="button" class="btn" data-more></button></div>` : ""}
        ${!answered ? `<p><button type="button" class="btn primary" data-go="1">Start the questions</button></p>` : ""}
        ${s.removed.length ? `<details class="card gone"><summary>${plural(s.removed.length, "camera")} removed, and why</summary>
          <p class="note">One camera can miss several requirements. A missing value never removes a camera.</p>${reasonList(s.reasons)}
          ${near.length ? `<h3>Missed by one point</h3><ul class="gone-list">${near.map((x) => { const k = x.checks.find((c) => c.level === "fail"); return `<li><a href="${href(x.cam.id)}">${esc(brandOf(x.cam).name)} ${esc(x.cam.model)}</a> <span class="muted">${esc(k.label)}: ${esc(k.text)}</span></li>`; }).join("")}</ul>` : ""}</details>` : ""}
      </div>
      <aside class="side">
        <section class="card"><h3>Your requirement</h3>
          ${figureList(figures(s.need))}
          ${summaryRows(a).map((g) => `<div class="sum"><div class="sum-head"><h4>${esc(g.title)}</h4><button type="button" class="link small no-print" data-go="${g.step}" aria-label="Change ${esc(g.title.toLowerCase())}">Change</button></div>
            <dl>${g.rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></div>`).join("")}
          <div class="head-actions no-print">
            ${s.fits.length > 1 && answered ? `<button type="button" class="btn" data-compare>Compare the first ${Math.min(3, s.fits.length)}</button>` : ""}
            ${answered ? '<button type="button" class="btn" data-copy>Copy as text</button><button type="button" class="btn" data-print>Print</button>' : ""}
            <button type="button" class="link small" data-reset>Start again</button>
          </div></section>
        ${needs.length ? `<section class="card"><h3>What else you need</h3><dl class="kit">${needs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></section>` : ""}
        ${answered ? `<section class="card"><h3>Before you order</h3><p class="last">${FINAL}</p></section>` : ""}
      </aside>
    </div>`;

  const list = root.querySelector("#fits"), more = root.querySelector("[data-more]");
  const draw = () => {
    if (!list) return;
    list.innerHTML = s.fits.slice(0, shown).map((x, n) => cameraCard(x, { brandOf, gapKeys, href, open: n < 3 })).join("");
    const left = s.fits.length - shown;
    more.parentElement.hidden = left <= 0;
    more.textContent = `Show ${Math.min(MORE, left)} more of ${int(left)}`;
    syncPins(root);
  };
  draw();
  more?.addEventListener("click", () => {
    const from = shown;
    shown += MORE;
    draw();
    list.children[from]?.querySelector("a")?.focus();
  });
  root.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => go(b.dataset.go)));
  root.querySelector("[data-reset]").addEventListener("click", reset);
  root.querySelector("[data-print]")?.addEventListener("click", () => print());
  root.querySelector("[data-compare]")?.addEventListener("click", () => onCompare(s.fits.slice(0, 3).map((x) => x.cam.id)));
  root.querySelector("[data-copy]")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    try { await navigator.clipboard.writeText(resultText(s, a, brandOf)); btn.textContent = "Copied"; } catch { btn.textContent = "Copy failed"; }
    setTimeout(() => (btn.textContent = "Copy as text"), 2000);
  });
}
