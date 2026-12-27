// node --test tests/engine.test.mjs   (données synthétiques uniquement)
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
globalThis.window = {};
const require = createRequire(import.meta.url);
const vm = await import("node:vm");
const fs = await import("node:fs");
for (const f of ["engine-cgm", "engine-ride", "engine-fuel"]) vm.runInThisContext(fs.readFileSync(new URL(`../js/${f}.js`, import.meta.url), "utf8"));
const C = window.GlycoCGM, R = window.GlycoRide;
const T0 = new Date("2026-03-02T00:00:00").getTime(), MIN = 60000;
const series = (n, f, start = T0) => Array.from({ length: n }, (_, m) => ({ ts: start + m * MIN, g: Math.round(f(m)), source: "ble-1m", sid: "S1", age: 5000 + m }));

test("lit un export Juggluco avec capteur et âge", () => {
  const tsv = "Sensorid\tnr\tUnixTime\tYYYY-mm-ddTHH:MM:SS\tTZ\tMin\tmg/dL\tRate\tChangeLabel\nABC\t1\t1772406000\t2026-03-02T00:00:00\t1\t108\t122\t+0.56\tSTABLE\nABC\t2\t1772406060\t2026-03-02T00:01:00\t1\t109\t126\t+0.72\tSTABLE\n";
  const p = C.parseCGMFile(tsv, "x.tsv").points;
  assert.equal(p.length, 2); assert.equal(p[0].g, 122); assert.equal(p[0].sid, "ABC");
  assert.equal(C.getSensors(p)[0].start, 1772406000000 - 108 * MIN);
});

test("creux nocturne abrupt : écarté ; baisse lente : conservée", () => {
  const dip = (m) => (m >= 180 && m < 200 ? 90 - (m - 180) * 1.8 : m >= 200 && m < 208 ? 54 + (m - 200) * 4.5 : 90);
  assert.equal(C.detectArtefacts(series(360, dip)).filter((e) => e.kind === "compression").length, 1);
  const slow = (m) => 90 - 30 * Math.exp(-(((m - 180) / 70) ** 2));
  assert.equal(C.detectArtefacts(series(360, slow)).length, 0);
});

test("recolle un départ non enregistré à la sortie qui suit", () => {
  const rides = [
    { id: "b", date: "2026-03-02", startTs: T0 + 615 * MIN, elapsedMin: 120, durationMin: 118, kj: 1500, carbsGH: 80 },
    { id: "a", date: "2026-03-02", startTs: T0 + 600 * MIN, elapsedMin: 15, durationMin: 15, kj: 0, manual: true },
    { id: "c", date: "2026-03-02", startTs: T0 + 900 * MIN, elapsedMin: 60, durationMin: 60, kj: 700 }];
  const o = R.buildOutings({ rides });
  assert.equal(o.length, 2); assert.equal(o[0].id, "b"); assert.equal(o[0].start, T0 + 600 * MIN);
  assert.equal(o[0].estimatedStart, true); assert.equal(o[0].carbsGH, 80);
});

test("mesure le pic de départ et la dérive", () => {
  const f = (m) => (m < 600 ? 100 : 100 + 60 * Math.exp(-(((m - 630) / 12) ** 2)) - Math.max(0, m - 700) * 0.1);
  const [o] = R.buildOutings({ rides: [{ id: "x", date: "2026-03-02", startTs: T0 + 600 * MIN, elapsedMin: 240, kj: 3000 }] });
  const a = R.analyzeOuting(o, series(1100, f));
  assert.ok(Math.abs(a.startPeak.min - 30) <= 1); assert.ok(Math.abs(a.startPeak.delta - 60) <= 2); assert.ok(a.drift < -8 && a.drift > -16);
});

test("probabilité de Jeffreys", () => {
  const b = R.betaSummary(8, 9);
  assert.equal(b.p, 85); assert.ok(b.lo >= 69 && b.lo <= 71 && b.hi >= 96);
});

test("un test A/B ne conclut pas avant 3 sorties par bras", () => {
  const row = (arm, d) => ({ o: { arm }, a: { startPeak: { delta: d } } });
  const s = (rows) => R.testResults(rows).find((t) => t.id === "S1").tone;
  assert.equal(s([row("S1-A", 80), row("S1-B", 20)]), "cobalt");
  assert.equal(s([80, 75, 90].map((d) => row("S1-A", d)).concat([20, 30, 25].map((d) => row("S1-B", d)))), "moss");
  assert.equal(s([80, 30, 90].map((d) => row("S1-A", d)).concat([20, 85, 25].map((d) => row("S1-B", d)))), "amber");
});

test("type de séance : les minutes dures comptent, pas la moyenne", () => {
  const ride = (w) => ({ id: "x", date: "2026-03-02", startTs: T0 + 600 * MIN, elapsedMin: 120, kj: 1500, ftp: 300, zone: "Z2", stream: Array.from({ length: 120 }, (_, m) => ({ ts: T0 + (600 + m) * MIN, watts: w(m) })) });
  const cls = (w) => R.buildOutings({ rides: [ride(w)] })[0].cls;
  assert.equal(cls(() => 190), "courte");
  assert.equal(cls((m) => (m % 30 < 4 ? 340 : 170)), "intense");
  assert.equal(cls((m) => (m < 45 ? 245 : 180)), "tempo");
});

test("un palier de débit demande deux sorties confortables", () => {
  const row = (gh, gi) => ({ o: { cls: "intense", carbsGH: gh, durMin: 90, gi, giKnown: gi != null } });
  const valid = (rows) => R.fuelLadder(rows).find((l) => l.key === "intense");
  assert.equal(valid([row(110, 0), row(130, 0)]).valid, null);
  assert.equal(valid([row(110, 0), row(112, 1), row(130, null)]).valid, 110);
  assert.equal(valid([row(110, 0), row(110, 1)]).next, 120);
  assert.equal(valid([row(130, 0), row(130, 1), row(130, 3), row(130, 4)]).valid, null);
});

test("débit prescrit selon la séance, réglable, chaleur prudente", () => {
  const F = window.GlycoFuel, g = (o) => F.computeRidePlan({ durationMin: 180, tempC: 10, ...o }).targetGH;
  assert.equal(g({ zone: "Z2" }), 90); assert.equal(g({ zone: "Z2", durationMin: 100 }), 70);
  assert.equal(g({ zone: "Tempo" }), 110); assert.equal(g({ zone: "SV2/PMA" }), 130); assert.equal(g({ zone: "MAX" }), 150);
  assert.equal(g({ zone: "SV2/PMA", strategy: { intense: 120 } }), 120);
  assert.ok(g({ zone: "SV2/PMA", tempC: 30, validatedGH: 110 }) <= 110);
  assert.ok(F.computeRidePlan({ zone: "SV2/PMA", durationMin: 180, tempC: 10, validatedGH: 90 }).stepNote);
});

test("bilan : consommé moins ingéré, jamais négatif", () => {
  assert.deepEqual(R.carbBalance({ carbsUsed: 316, carbsGH: 130, durMin: 85 }), { used: 316, taken: 184, left: 132, fists: 3 });
  assert.equal(R.carbBalance({ carbsUsed: 100, carbsGH: 90, durMin: 180 }).left, 0);
  assert.equal(R.carbBalance({ carbsUsed: null, carbsGH: 90, durMin: 180 }), null);
});
