// node --test tests/engine.test.mjs   (données synthétiques uniquement)
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
globalThis.window = {};
const require = createRequire(import.meta.url);
const vm = await import("node:vm");
const fs = await import("node:fs");
for (const f of ["profiles", "api-clients", "engine-cgm", "engine-ride", "engine-fuel", "day-export"]) vm.runInThisContext(fs.readFileSync(new URL(`../js/${f}.js`, import.meta.url), "utf8"));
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

test("probabilité A/B : neutre à égalité, sens respecté, étude prudente, conflit signalé", () => {
  const S = (id) => R.TESTS.find((t) => t.id === id);
  assert.ok(Math.abs(R.compareArms([50, 60, 70], [50, 60, 70], S("S1")).own.p - 0.5) < 0.01);
  assert.ok(R.compareArms([80, 85, 90], [40, 45, 50], S("S1")).own.p > 0.95, "S1 : plus bas = mieux");
  assert.ok(R.compareArms([80, 85, 90], [40, 45, 50], S("S3")).own.p < 0.2, "S3 : plus haut = mieux");
  const s3 = R.compareArms([80, 85, 90], [82, 87, 92], S("S3"));
  assert.ok(s3.study.p > s3.own.p && s3.own.lo < s3.own.mean && s3.own.mean < s3.own.hi);
  assert.ok(R.compareArms([], [], S("S3")).study.p > 0.6 && !R.compareArms([], [], S("S1")).study);
  const row = (arm, g) => ({ o: { arm, armPlanned: true }, a: { startLow: { g } } });
  const bad = R.testResults([90, 95, 92].map((g) => row("S3-A", g)).concat([60, 62, 58].map((g) => row("S3-B", g)))).find((t) => t.id === "S3");
  assert.ok(bad.warn.some((w) => w.includes("contre l'étude")) && !bad.warn.some((w) => w.includes("après coup")));
});

test("bras tiré avant la sortie : posé sur la première sortie suivante, une seule fois", () => {
  const at = T0 + 500 * MIN, ride = (id, m, arm) => ({ id, startTs: T0 + m * MIN, testArm: arm });
  const st = { plannedArm: { arm: "S3-B", at }, rides: [ride("c", 900), ride("a", 400), ride("b", 600)] };
  assert.equal(R.applyPlan(st), true);
  assert.deepEqual(st.rides.map((r) => r.testArm), [undefined, undefined, "S3-B"]);
  assert.equal(st.plannedArm, null); assert.equal(R.applyPlan(st), false);
  assert.equal(R.drawArm({ valuesA: [1, 2], valuesB: [1] }), "B");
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

test("ressenti et performance s'affichent à côté du verdict", () => {
  const stream = Array.from({ length: 100 }, (_, m) => ({ ts: T0 + (600 + m) * MIN, watts: 200, hr: 125 }));
  const [o] = R.buildOutings({ rides: [{ id: "x", date: "2026-03-02", startTs: T0 + 600 * MIN, elapsedMin: 100, kj: 1200, ftp: 320, icuRpe: 4, giScore: 1, testArm: "S3-B", stream }] });
  assert.equal(o.eff, 1.6); assert.equal(o.rpe, 4);
  const t = R.testResults([{ o, a: { startLow: { g: 90 } } }]).find((x) => x.id === "S3");
  assert.deepEqual(t.extra.map((x) => x.B?.med), [1, 4, 1.6]); assert.equal(t.tone, "cobalt");
});

test("export d'une journée : contenu, inconnues signalées, aucun secret", () => {
  const day = "2026-03-02", stream = Array.from({ length: 120 }, (_, m) => ({ ts: T0 + (600 + m) * MIN, watts: 210, hr: 130 }));
  const state = {
    cgmPoints: series(1440, (m) => 100 + (m > 480 && m < 560 ? 60 * Math.sin(((m - 480) / 80) * Math.PI) : 0)),
    rides: [{ id: "r", icuId: "i999", name: "Sortie | test", date: day, startTs: T0 + 600 * MIN, elapsedMin: 120, kj: 1500, ftp: 400, stream }],
    fuelLog: [{ id: "f", ts: T0 + 630 * MIN, g: 30, name: "Gel" }, { id: "g", ts: T0 + 2000 * MIN, g: 99, name: "Lendemain" }],
    meals: [], dayNotes: { [day]: { text: "jambes lourdes", at: 1 } }, settings: { icuApiKey: "SECRET1", icuAthleteId: "i123", gistToken: "SECRET2" }
  };
  const md = window.GlycoExport.buildMarkdown(state, day);
  for (const x of ["jambes lourdes", "Sortie / test", "10:30 | Prise | Gel, 30 g", "débit inconnu", "**sans réponse**", "Origine : inconnue"]) assert.ok(md.includes(x), x);
  for (const x of ["SECRET", "i123", "i999", "Lendemain", "NaN", "undefined", "null"]) assert.ok(!md.includes(x), x);
  const csv = window.GlycoExport.buildCsv(state, day).trim().split("\n");
  assert.equal(csv.length, 1441); assert.equal(csv[0], "heure,glycemie_mgdl,watts,fc_bpm,glucides_g");
  assert.equal(csv[1 + 630], "10:30,100,210,130,30");
  assert.ok(window.GlycoExport.buildMarkdown({ ...state, cgmPoints: [], rides: [] }, "2026-03-05").includes("Aucune mesure"));
});

test("questions : aujourd'hui et hier seulement, les autres restent dans l'export", () => {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const row = (days) => ({ o: { id: "o" + days, start: now.getTime() - days * 1440 * MIN, end: now.getTime() - days * 1440 * MIN + 60 * MIN, durMin: 60, carbsGH: null, cls: "courte" }, a: {} });
  const q = R.buildQuestions([row(0), row(1), row(6)], [], [], { answered: { fuel_o0: "passé" } });
  assert.deepEqual(q.list.map((x) => x.id), ["fuel_o1"]); assert.equal(q.all.length, 3);
});

test("pack : une sortie absente de GlycoLab vient d'Intervals, sans modifier l'état", () => {
  const state = { cgmPoints: series(1440, (m) => 100 + (m > 610 && m < 680 ? 50 * Math.sin(((m - 610) / 70) * Math.PI) : 0)), rides: [], meals: [], fuelLog: [], rev: 3 };
  const before = window.GlycoExport.buildMarkdown(state, "2026-03-02", { brief: true });
  assert.ok(before.includes("Aucune sortie") && before.includes("hors-sortie"));
  const time = Array.from({ length: 7200 }, (_, i) => i);
  const act = { id: "i1", type: "Ride", name: "Longue", start_date_local: "2026-03-02T10:00:00", moving_time: 7200, elapsed_time: 7200, icu_joules: 1.5e6, icu_ftp: 400, icu_rpe: 4 };
  const full = window.GlycoExport.withIntervals(state, [{ activity: act, streams: { time, watts: time.map(() => 210), heartrate: time.map(() => 130) } }], [{ id: "2026-03-02", hrv: 101 }]);
  const md = window.GlycoExport.buildMarkdown(full, "2026-03-02", { brief: true });
  for (const x of ["### Longue, 10:00 à 12:00", "(sortie)", "RPE : 4/10", "HRV : 101"]) assert.ok(md.includes(x), x);
  assert.ok(!md.includes("Aucune sortie")); assert.equal(state.rides.length, 0);
  const noted = window.GlycoExport.withIntervals({ ...state, rides: [{ id: "a", icuId: "i1", startTs: T0 + 600 * MIN, elapsedMin: 120, carbsGH: 90, ftp: null, stream: [] }] }, [{ activity: act, streams: { time, watts: time.map(() => 210) } }]);
  assert.equal(noted.rides.length, 1); assert.equal(noted.rides[0].carbsGH, 90); assert.equal(noted.rides[0].ftp, 400); assert.equal(noted.rides[0].stream.length, 120);
  assert.equal(window.GlycoExport.withIntervals(full, [{ activity: act }]).rides.length, 1);
});

test("export : eau, pesée et sudation", () => {
  const md = (x) => window.GlycoExport.buildMarkdown({ cgmPoints: series(1440, () => 100), rides: [{ id: "a", name: "S", date: "2026-03-02", startTs: T0 + 600 * MIN, elapsedMin: 120, durationMin: 120, carbsGH: 90, ...x }], meals: [], fuelLog: [] }, "2026-03-02", { brief: true });
  assert.ok(md({}).includes("Hydratation : non renseignée"));
  const s = md({ waterMlH: 750, weightPreKg: 70, weightPostKg: 69.5 });
  for (const x of ["1.5 L (750 mL/h)", "12 g/100 mL", "sudation : 1 L/h"]) assert.ok(s.includes(x), x);
});

/* ---------- Profils et champ Edge ---------- */
const P = window.GlycoProfiles;
function memoryStore(init = {}) {
  const m = new Map(Object.entries(init));
  window.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  return m;
}
const packed = (sid) => JSON.stringify({ cgmPacked: C.packPoints(series(30, () => 100).map((p) => ({ ...p, sid }))) });

test("profils : le principal garde sa clé, les autres ont la leur", () => {
  const m = memoryStore({ glycolab_state_v2: packed("S1") });
  assert.equal(P.keyOf(P.read().active), "glycolab_state_v2");
  const before = m.get("glycolab_state_v2");
  const id = P.create("Léa");
  P.activate(id);
  assert.equal(P.read().active, id);
  assert.notEqual(P.keyOf(id), "glycolab_state_v2");
  assert.throws(() => P.create("léa"), /déjà utilisé/);
  assert.throws(() => P.remove(P.MAIN));
  m.set(P.keyOf(id), packed("S9"));
  P.remove(id);
  assert.equal(P.read().active, P.MAIN);
  assert.equal(m.has(P.keyOf(id)), false);
  assert.equal(m.get("glycolab_state_v2"), before);
});

test("profils : registre abîmé, retour au principal", () => {
  memoryStore({ glycolab_profiles_v1: "{abîmé" });
  assert.equal(P.read().active, P.MAIN);
  memoryStore({ glycolab_profiles_v1: JSON.stringify({ active: "pinconnu", list: null }) });
  assert.equal(P.read().active, P.MAIN);
});

test("profils : le capteur d'une autre personne est reconnu", () => {
  memoryStore({ glycolab_state_v2: packed("S1") });
  const id = P.create("Léa"), pts = (sid) => series(5, () => 90).map((p) => ({ ...p, sid }));
  assert.equal(P.ownerOf(pts("S1"), [], id).id, P.MAIN);
  assert.equal(P.ownerOf(pts("S2"), [], id), null);
  assert.equal(P.ownerOf(pts("S1"), pts("S1"), P.MAIN), null);
  assert.match(P.mismatch({ name: "Léa", points: [] }, { name: "Tom", points: [] }), /Tom/);
  assert.match(P.mismatch({ name: "", points: pts("S1") }, { points: pts("S2") }), /aucun capteur/);
  assert.equal(P.mismatch({ name: "Léa", points: pts("S1") }, { points: [...pts("S1"), ...pts("S2")] }), "");
  assert.equal(P.mismatch({ name: "", points: [] }, { name: "Tom", points: pts("S2") }), "");
});

test("échelle : un débutant ne reçoit pas 90 g/h comme premier palier", () => {
  assert.equal(R.fuelLadder([], 60)[0].next, 70);
  assert.equal(R.fuelLadder([])[0].next, 90);
});

test("champ Edge : lisible, secret exigé, trop ancien, adresse refusée", async () => {
  const real = globalThis.fetch, now = Date.now(), check = window.GlycoAPIs.edgeCheck;
  const answer = (status, body) => { globalThis.fetch = async (u) => { assert.ok(!/token|secret/.test(u)); return { ok: status === 200, status, json: async () => body }; }; };
  try {
    answer(200, [{ sgv: 104, date: now - 60000 }]);
    assert.equal((await check("", now)).ok, true);
    answer(403);
    assert.equal((await check("", now)).code, 403);
    answer(200, [{ sgv: 104, date: now - 3600000 }]);
    assert.equal((await check("", now)).ok, false);
    assert.match((await check("http://192.168.1.5:17580", now)).message, /127\.0\.0\.1/);
  } finally { globalThis.fetch = real; }
});

test("rééquilibrage : la sortie est exclue, la baisse est mesurée, les jours vides ignorés", () => {
  const D = 1440, start = T0 + 0;
  const pts = series(14 * D, (m) => { const h = (m % D) / 60; return h >= 10 && h < 12 ? 190 : m < 7 * D ? 125 : 110; }, start);
  const outings = Array.from({ length: 14 }, (_, i) => ({ start: start + (i * D + 600) * MIN, end: start + (i * D + 720) * MIN }));
  const nights = Array.from({ length: 14 }, (_, i) => ({ date: C.toDateKey(start + (i * D + 720) * MIN), mean: i < 7 ? 120 : 105, warmup: false }));
  const w = R.balance(pts, outings, nights);
  assert.deepEqual(w.map((x) => [x.days, x.mean, x.night, x.over140]), [[7, 125, 120, 0], [7, 110, 105, 0]]);
  assert.ok(R.balance(pts, [], nights)[1].over140 >= 8);
  assert.equal(R.balance(pts.slice(0, 3 * D), [], []).length, 0);
  assert.ok(R.offBikeGuides([], [], [], "2026-03-02", { goal: "equilibre" }).some((g) => g.t === "Ordre du repas"));
  assert.ok(!R.offBikeGuides([], [], [], "2026-03-02").some((g) => g.t === "Ordre du repas"));
});

test("objectif : tests, constats, questions et paliers suivent la personne", () => {
  const ids = (g) => R.testsFor(g).map((t) => t.id);
  assert.deepEqual(ids("perf"), ["S1", "S2", "S3", "S4", "S5", "S6", "S7"]);
  assert.deepEqual(ids("equilibre"), ["S1", "S2", "E1", "E2", "E3", "E4"]);
  assert.ok(R.testsFor("equilibre").filter((t) => /nuit/.test(t.metric)).every((t) => t.better === "bas"));
  const f = [{ id: "nuit", test: "S5", action: "x" }];
  assert.equal(R.adaptFindings(f, "perf", [])[0].test, "S5");
  assert.match(R.adaptFindings(f, "equilibre", [{ below70: 0 }])[0].action, /Rien à corriger/);
  assert.equal(R.adaptFindings(f, "equilibre", [{ below70: 30 }])[0].action, "x");
  const today = C.toDateKey(Date.now());
  const nights = ["2026-03-02", "2026-03-03", "2026-03-04", today].map((date, i) => ({ date, mean: i === 3 ? 125 : 105, below70: 0, warmup: false }));
  const ask = (goal) => R.buildQuestions([], [], nights, { style: { goal } }).all.map((q) => q.id);
  assert.deepEqual(ask("equilibre"), ["high_" + today]);
  assert.deepEqual(ask("perf"), []);
  assert.equal(R.fuelLadder([], 90, 90)[0].next, 90);
  assert.equal(R.fuelLadder([], 60, 60)[0].next, null);
});

test("export du jour : l'objectif de rééquilibrage est écrit", () => {
  const st = (goal) => ({ cgmPoints: series(1440, () => 100), rides: [], fuelLog: [], meals: [], profile: {}, settings: {}, style: { goal, walk: "assis" } });
  const md = (g) => window.GlycoExport.buildMarkdown(st(g), "2026-03-02");
  assert.match(md("equilibre"), /Objectif : faire baisser/);
  assert.doesNotMatch(md("perf"), /Objectif : faire baisser/);
});
