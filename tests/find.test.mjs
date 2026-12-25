// Run: node --test tests/
// Rules of the questionnaire. Sizing formulas are covered by calc.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { QUESTIONS, appOf, isShown, question, readAnswers, writeAnswers, activeAnswers } from "../public/js/find/questions.js";
import { evaluate, shortlist, derive, specialOf, ipCodes, toReq, canSize } from "../public/js/find/engine.js";

const S = JSON.parse(readFileSync(new URL("../settings.json", import.meta.url), "utf8"));
const level = (c, a, key) => evaluate(c, a, S).find((k) => k.key === key)?.level;
const base = { brand: "b", family: "F", model: "M", status: "current", verify: false, notes: "" };
const area = { ...base, id: "area", category: "area", res_h_px: 1920, res_v_px: 1200, pixel_um: 3.45, shutter: "global", fps_max: 160, interface: ["USB 3.0"], lens_mount: "C-mount", mono_color: ["mono", "color"] };
const smart = { ...area, id: "smart", category: "smart", interface: ["Gigabit Ethernet", "PROFINET"], notes: "IP65/67." };
const reader = { ...smart, id: "reader", category: "code-reader", symbologies: ["Code 128", "Data Matrix"], min_module_mm: 0.2 };
const line = { ...base, id: "line", category: "line", res_h_px: 4096, pixel_um: 7, line_rate_khz: 20, interface: ["Camera Link"], mono_color: ["mono"] };
const profiler = { ...base, id: "prof", category: "3d-profiler", clearance_mm: 100, range_mm: 50, fov_near_mm: [60], fov_far_mm: [90], res_x_um: [20, 30], z_repeat_um: 1, line_rate_khz: 2 };
const snap = { ...base, id: "snap", category: "3d-area", clearance_mm: 400, range_mm: 400, fov_near_mm: [400, 270], fov_far_mm: [770, 550] };

test("the task and movement decide the camera type", () => {
  assert.equal(appOf({}), null);
  assert.equal(appOf({ task: "defect" }), "2d");
  assert.equal(appOf({ task: "defect", motion: "endless" }), "line");
  assert.equal(appOf({ motion: "endless" }), "line");
  assert.equal(appOf({ task: "code", motion: "endless" }), "code");
  assert.equal(appOf({ task: "bin" }), "3d");
  assert.equal(appOf({ task: "other" }), null);
  assert.equal(appOf({ task: "other", view: "height" }), "3d");
  assert.equal(appOf({ task: "defect", view: "height" }), "2d"); // the hidden follow-up is ignored
  assert.equal(level(line, { task: "defect" }, "type"), "fail");
});

test("answers survive the page address, bad ones are dropped", () => {
  const a = { task: "code", codes: ["1d", "qr"], w: 120.5, mod: 0.25 };
  assert.deepEqual(readAnswers(new URLSearchParams(writeAnswers(a))), a);
  assert.deepEqual(readAnswers(new URLSearchParams("w=-5&h=abc&task=nope&codes=1d,x&feat=0&wd=0,5")), { codes: ["1d"], wd: 0.5 });
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
});

test("hidden answers don't count", () => {
  const a = { task: "defect", w: 100, mod: 0.2, codes: ["qr"], motion: "still", v: 500 };
  assert.deepEqual(activeAnswers(a), { task: "defect", w: 100, motion: "still" });
  assert.equal(isShown(question("mod"), { task: "code" }), true);
});

test("figures: 200 x 150 mm, 0.5 mm detail, 500 mm/s", () => {
  const n = derive({ task: "defect", w: 200, h: 150, feat: 0.5, motion: "moving", v: 500, ppm: 120 }, S);
  assert.deepEqual(n.px, [1200, 900]);                       // 200 / (0.5 / 3)
  assert.ok(Math.abs(n.exposureUs - 333.333) < 0.01);        // 0.16667 mm / 500 mm/s
  assert.equal(n.fps, 2);
  assert.deepEqual(derive({ task: "measure", w: 200, feat: 0.5 }, S).px, [2000, null]); // 5 pixels when measuring
  assert.equal(canSize(toReq({ task: "defect", w: 200 }, S)), false);
});

test("smallest detail: met, tight, missed, not asked", () => {
  const a = (feat) => ({ task: "defect", w: 240, h: 150, feat });           // 0.125 mm per pixel, resolves 0.375 mm
  assert.equal(level(area, a(0.5), "feat"), "pass");
  assert.equal(level(area, a(0.4), "feat"), "warn");
  assert.equal(level(area, a(0.3), "feat"), "fail");
  assert.equal(level(area, { task: "defect", w: 240 }, "feat"), undefined);
  assert.equal(evaluate(area, {}, S).length, 0);
});

test("missing data is never a pass and never removes a camera", () => {
  const bare = { ...area, shutter: undefined, fps_max: undefined, mono_color: undefined, interface: undefined };
  const a = { task: "defect", motion: "moving", ppm: 60, col: "yes", link: ["usb"], wet: "jets" };
  for (const key of ["motion", "ppm-rate", "col", "link", "wet"]) assert.equal(level(bare, a, key), "unknown", key);
  assert.equal(shortlist([bare], a, S).fits.length, 1);
  assert.equal(level(snap, { task: "height", feat: 1, z: 100 }, "feat"), "unknown");
  assert.equal(level(snap, { task: "height", feat: 1, z: 100 }, "z"), "unknown");
});

test("moving parts, colour, pace", () => {
  assert.equal(level({ ...area, shutter: "rolling" }, { task: "defect", motion: "moving" }, "motion"), "warn");
  assert.equal(level({ ...area, mono_color: ["mono"] }, { task: "defect", col: "yes" }, "col"), "fail");
  assert.equal(level({ ...area, fps_max: 1 }, { task: "defect", ppm: 120 }, "ppm-rate"), "fail");
});

test("code reading", () => {
  const a = { task: "code", codes: ["1d", "dm", "qr"], w: 100, h: 60, mod: 0.25 };
  assert.equal(level(reader, a, "codes.1d"), "pass");
  assert.equal(level(reader, a, "codes.dm"), "pass");
  assert.equal(level(reader, a, "codes.qr"), "unknown");
  assert.equal(level(reader, { ...a, mod: 0.15 }, "min"), "fail");
  assert.equal(level(area, a, "soft"), "warn");
  assert.equal(toReq({ task: "code", codes: ["1d"] }, S).code_type, "1d");
  assert.equal(toReq(a, S).code_type, "2d");                 // the stricter of the two
});

test("line scan and profilers: a coarser spacing along the movement is a caution, not a miss", () => {
  const a = { task: "defect", motion: "endless", w: 400, feat: 0.6 };        // own pixel 0.0977 mm, 0.2 mm is enough
  assert.equal(level(line, { ...a, v: 1000 }, "rate"), "pass");              // 10.2 kHz
  assert.equal(level(line, { ...a, v: 3000 }, "rate"), "warn");              // 30.7 kHz own, 15 kHz enough
  assert.equal(level(line, { ...a, v: 5000 }, "rate"), "fail");              // 25 kHz needed
  assert.equal(level(profiler, { task: "height", motion: "still" }, "rate"), "warn");
  assert.equal(level(profiler, { task: "height", w: 200 }, "fov"), "fail");
  assert.equal(level(profiler, { task: "height", ht: 80 }, "range"), "fail");
  assert.equal(level(profiler, { task: "height", z: 10 }, "z"), "warn");     // repeatability only
});

test("special cameras", () => {
  const swir = { ...area, model: "X SWIR" }, polOption = { ...area, notes: "Polarized variant X-PM" };
  assert.equal(specialOf(swir).kind, "swir");
  assert.equal(specialOf({ ...smart, notes: "white/red/IR/UV LEDs" }), null); // that is the light, not the sensor
  assert.equal(level(swir, { task: "defect" }, "spec"), "warn");
  assert.equal(level(area, { task: "defect", spec: "swir" }, "spec"), "fail");
  assert.equal(level(swir, { task: "defect", spec: "swir" }, "spec"), "pass");
  assert.equal(level(polOption, { task: "defect" }, "spec"), undefined);
  assert.equal(level(polOption, { task: "defect", spec: "pol" }, "spec"), "warn");
});

test("protection, connection, cable, PLC", () => {
  assert.deepEqual(ipCodes({ notes: "Housing IP65/67, IP69K with tube." }), ["65", "67", "69"]);
  assert.equal(level(smart, { wet: "jets" }, "wet"), "pass");
  assert.equal(level(smart, { wet: "washdown" }, "wet"), "warn");
  assert.equal(level(area, { link: ["eth"] }, "link"), "fail");
  assert.equal(level(area, { link: ["usb", "eth"] }, "link"), "pass");
  assert.equal(level(area, { cab: 10 }, "cab"), "warn");
  assert.equal(level(smart, { cab: 50 }, "cab"), "pass");
  assert.equal(level({ ...area, interface: ["5 GigE"] }, { link: ["eth"] }, "link"), "fail");
  assert.equal(level(smart, { net: ["PROFINET", "IO-Link"] }, "net.PROFINET"), "pass");
  assert.equal(level(smart, { net: ["PROFINET", "IO-Link"] }, "net.IO-Link"), "unknown");
  assert.equal(level(area, { task: "defect", proc: "inside" }, "proc"), "fail");
});

test("order: fewest open points, then smallest, and equal cameras from different brands first", () => {
  const cam = (id, brand, w, extra = {}) => ({ ...area, id, brand, res_h_px: w, ...extra });
  const a = { task: "defect", w: 100, h: 60, feat: 1, motion: "moving" };
  const cams = [cam("a1", "a", 1920), cam("a2", "a", 1930), cam("b1", "b", 1940), cam("c1", "c", 1000, { shutter: "rolling" }), cam("d1", "d", 9000)];
  assert.deepEqual(shortlist(cams, a, S).fits.map((x) => x.cam.id), ["a1", "b1", "a2", "d1", "c1"]);
});

test("the published data works with every task", () => {
  const cams = JSON.parse(readFileSync(new URL("../public/data/cameras.json", import.meta.url), "utf8"));
  for (const o of question("task").options) for (const m of question("motion").options) {
    const s = shortlist(cams, { task: o.id, view: "flat", motion: m.id, w: 100, h: 80, feat: 0.5, mod: 0.3, clen: 15, codes: ["dm"], ht: 20, z: 200, v: 200, ppm: 60, wd: 400, wet: "jets", cab: 5, net: ["PROFINET"], col: "yes" }, S);
    assert.equal(s.fits.length + s.removed.length, cams.length);
    assert.ok(s.fits.length > 0, `${o.id}/${m.id}`);
    for (const x of [...s.fits, ...s.removed]) for (const k of x.checks) assert.ok(k.level && !/NaN|undefined|Infinity|null/.test(k.text), `${x.cam.id}: ${JSON.stringify(k)}`);
  }
});
