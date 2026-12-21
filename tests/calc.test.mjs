// Run: node --test tests/
// Expected values are worked out by hand in the comments.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as C from "../public/js/calc.js";

const S = JSON.parse(readFileSync(new URL("../settings.json", import.meta.url), "utf8"));
const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);
const level = (res, key) => res.checks.find((c) => c.key === key)?.level;

// Sample cameras (copied from data/, so the tests don't depend on the build).
const basler = { id: "basler-x", category: "area", res_h_px: 1920, res_v_px: 1200, pixel_um: 3.45, shutter: "global", fps_max: 160 };
const rolling = { ...basler, id: "rolling", shutter: "rolling" };
const dm3812 = { id: "dm", category: "code-reader", res_h_px: 4096, res_v_px: 3000, pixel_um: 2.74, fps_max: 23 };
const ls2k = { id: "ls", category: "line", res_h_px: 2048, pixel_um: 7, line_rate_khz: 169 };
const g2520 = { id: "g", category: "3d-profiler", clearance_mm: 47.5, range_mm: 25, fov_near_mm: [25], fov_far_mm: [32.5], res_x_um: [13, 17], z_repeat_um: 0.4, line_rate_khz: 1.6 };
const nano = { id: "n", category: "3d-area", res_h_px: 2400, res_v_px: 1800, clearance_mm: 400, range_mm: 400, fov_near_mm: [400, 270], fov_far_mm: [770, 550], z_repeat_um: 100 };

test("basic formulas", () => {
  assert.equal(C.requiredPixels(200, 0.5, 3), 1200);            // 200 / (0.5/3) = 1200
  close(C.objectPixel(300, 2048), 0.146484375);
  close(C.focalLength(6.624, 500, 200), 16.56);                 // 6.624 × 500 / 200
  assert.equal(C.nearestLens(16.56, S.lens_focal_lengths_mm), 16);
  close(C.lineRateKhz(1000, 0.1), 10);                          // 1000 mm/s ÷ 0.1 mm = 10 000 lines/s
  close(C.blurPx(500, 200, 0.1), 1);                            // 500 × 200e-6 / 0.1
  close(C.maxExposureUs(500, 0.1, 1), 200);
  close(C.ppm(0.25, 0.025), 10);
  close(C.readsPerPass(80, 15, 500, 23), 2.99);                 // 65/500 × 23
  close(C.at([13, 17], 0.5), 15);
  close(C.at([8], 0.9), 8);
  assert.equal(C.at(null, 0.5), null);
});

test("2D area: Basler 1920×1200 on a 200×150 mm FOV", () => {
  const r = C.evaluate(basler, { app: "2d", fov_w: 200, fov_h: 150, feature: 0.5, wd: 500, speed: 0 }, S);
  // width limits: 200/1920 = 0.10417; height 150/1200 = 0.125 -> height limits, objPx 0.125
  close(r.derived.objPx, 0.125);
  close(r.derived.fov[0], 240);
  close(r.derived.smallest, 0.375);                             // 0.125 × 3
  assert.equal(r.status, "pass");
  // 6.624 mm × 500 / 240 = 13.8 mm -> nearest 12 mm
  close(r.derived.focal, 13.8);
  assert.equal(r.derived.lens, 12);
  const tight = C.evaluate(basler, { app: "2d", fov_w: 200, fov_h: 150, feature: 0.3, wd: 500 }, S);
  assert.equal(tight.status, "fail");
  assert.equal(level(tight, "res"), "fail");
});

test("2D area: motion blur and rolling shutter", () => {
  const req = { app: "2d", fov_w: 200, fov_h: 150, feature: 0.5, wd: 500, speed: 500, exposure_us: 200 };
  const r = C.evaluate(basler, req, S);
  close(r.derived.blur, 0.8);                                   // 500 × 200e-6 / 0.125
  close(r.derived.maxExp, 250);
  assert.equal(r.status, "pass");
  assert.equal(C.evaluate(basler, { ...req, exposure_us: 400 }, S).status, "fail"); // 1.6 px
  assert.equal(C.evaluate(rolling, req, S).status, "warn");
});

test("code reading: DM3812, 0.25 mm modules, 500 mm/s", () => {
  const req = { app: "code", fov_w: 100, fov_h: 80, code_type: "2d", module: 0.25, code_len: 15, speed: 500 };
  const r = C.evaluate(dm3812, req, S);
  // objPx = max(100/4096, 80/3000) = 0.026667; ppm = 9.375
  close(r.derived.ppm, 9.375);
  // reads = (80 - 15) / 500 × 23 = 2.99 -> fails the 3-read target
  close(r.derived.reads, 2.99);
  assert.equal(level(r, "reads"), "fail");
  assert.equal(C.evaluate(dm3812, { ...req, speed: 400 }, S).status, "pass"); // 3.74 reads
  assert.equal(level(C.evaluate(dm3812, { ...req, module: 0.05 }, S), "ppm"), "fail"); // 1.9 ppm
});

test("line scan: 2K line on a 300 mm web at 1 m/s", () => {
  const r = C.evaluate(ls2k, { app: "line", fov_w: 300, feature: 0.5, wd: 600, speed: 1000 }, S);
  close(r.derived.objPx, 0.146484375);
  close(r.derived.lineRate, 6.8266667, 1e-6);                   // 1000 / 0.14648 / 1000
  assert.equal(r.status, "pass");
  assert.equal(C.evaluate(ls2k, { app: "line", fov_w: 300, feature: 0.5, speed: 30000 }, S).status, "fail"); // 205 kHz
  assert.equal(C.evaluate(ls2k, { app: "line", fov_w: 300, feature: 0.5, speed: 0 }, S).status, "warn");
});

test("3D profiler: Gocator 2520, auto distance", () => {
  const req = { app: "3d", fov_w: 30, height: 5, feature: 0.1, z_step: 20, wd: 0, speed: 20 };
  const r = C.evaluate(g2520, req, S);
  // fits at t = (30 - 25) / 7.5 = 0.6667 -> top = 47.5 + 16.667 = 64.167
  close(r.derived.top, 64.1666667, 1e-6);
  // bottom t1 = (69.167 - 47.5)/25 = 0.86667 -> X res = 13 + 4 × 0.86667 = 16.467 µm
  close(r.derived.xy, 16.4666667, 1e-6);
  // 3 × 16.47 µm = 49 µm ≤ 100 µm; Z 0.4 µm ≤ 20; scan 20 / 0.016467 / 1000 = 1.215 kHz ≤ 1.6
  close(r.derived.scanRate, 1.2145749, 1e-6);
  assert.equal(r.status, "pass");
  assert.equal(level(C.evaluate(g2520, { ...req, speed: 30 }, S), "rate"), "fail");          // 1.82 kHz
  assert.equal(level(C.evaluate(g2520, { ...req, fov_w: 40 }, S), "fov"), "fail");           // wider than 32.5 mm
  assert.equal(level(C.evaluate(g2520, { ...req, height: 30 }, S), "range"), "fail");        // taller than 25 mm range
  assert.equal(level(C.evaluate(g2520, { ...req, wd: 40 }, S), "range"), "fail");            // closer than clearance
});

test("3D area: Mech-Eye NANO ULTRA, rotated part and estimated XY", () => {
  // Part 300 × 450 mm: fits when rotated (450 along the 400→770 axis)
  const req = { app: "3d", fov_w: 300, fov_h: 450, height: 50, feature: 1, z_step: 200, wd: 0, speed: 0 };
  const r = C.evaluate(nano, req, S);
  // unrotated: width 300 fits at 0, length 450 on 270→550 axis needs t=0.643; rotated: 450 on 400→770 -> t=0.135, 300 on 270→550 -> t=0.107 -> 0.135
  close(r.derived.top, 400 + 0.1351351 * 400, 1e-4);
  assert.equal(level(r, "fov"), "pass");
  // XY estimated from FOV width at bottom / 2400 px
  assert.ok(r.derived.xy > 200 && r.derived.xy < 300);
  assert.equal(r.status, "pass");
  assert.equal(C.evaluate(nano, { ...req, speed: 100 }, S).status, "warn");
  assert.equal(level(C.evaluate(nano, { ...req, z_step: 50 }, S), "z"), "fail");
});

test("code reader without published pixel size: pixel checks still run, no lens estimate", () => {
  const noPx = { ...dm3812, pixel_um: undefined };
  const req = { app: "code", fov_w: 100, fov_h: 80, code_type: "2d", module: 0.25, code_len: 15, speed: 400, wd: 300 };
  const r = C.evaluate(noPx, req, S);
  close(r.derived.ppm, 9.375);
  assert.equal(r.status, "pass");
  assert.equal(r.derived.sensor, undefined);
  assert.equal(r.derived.focal, undefined);
});

test("missing data gives 'unknown', not pass", () => {
  const r = C.evaluate({ id: "x", category: "area", res_h_px: 1000 }, { app: "2d", fov_w: 100, feature: 1 }, S);
  assert.equal(r.status, "unknown");
});

test("ranking: passing first, then fewest failures, then smallest sensor", () => {
  const big = { ...basler, id: "big", res_h_px: 4096, res_v_px: 3000 };
  // Static part, 0.5 mm feature: all three pass; the two 1920×1200 cameras come before the 12 MP one.
  const ranked = C.rank([big, rolling, basler], { app: "2d", fov_w: 200, fov_h: 150, feature: 0.5, speed: 0 }, S);
  assert.deepEqual(ranked.map((x) => x.cam.id), ["rolling", "basler-x", "big"]);
  assert.ok(ranked.every((x) => x.status === "pass"));
  // 0.2 mm feature: only the 12 MP camera passes, so it moves to the top.
  const tight = C.rank([basler, big], { app: "2d", fov_w: 200, fov_h: 150, feature: 0.2, speed: 0 }, S);
  assert.deepEqual(tight.map((x) => [x.cam.id, x.status]), [["big", "pass"], ["basler-x", "fail"]]);
  // Moving part: the rolling-shutter camera drops below the global-shutter one (warn after pass).
  const moving = C.rank([rolling, basler], { app: "2d", fov_w: 200, fov_h: 150, feature: 0.5, speed: 100 }, S);
  assert.deepEqual(moving.map((x) => x.status), ["pass", "warn"]);
});
