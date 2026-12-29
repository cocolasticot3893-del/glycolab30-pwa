/* Export d'une journée, pour en discuter avec Claude, Gemini ou un autre assistant.
   Calcul local, sans IA ni réseau. Aucune clé, aucun identifiant de compte dans le fichier. */
window.GlycoExport = (() => {
  "use strict";
  const MIN = 60000;
  const C = () => window.GlycoCGM;
  const R = () => window.GlycoRide;
  const bounds = (dk) => {
    const a = new Date(dk + "T00:00:00"), b = new Date(a);
    b.setDate(b.getDate() + 1);
    return [a.getTime(), b.getTime()];
  };
  const hm = (ts) => new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const n1 = (v, d = 0) => (v == null || !Number.isFinite(Number(v)) ? "" : String(+Number(v).toFixed(d)));
  const has = (v) => v != null && v !== "";
  const line = (list) => list.filter(([, v]) => has(v)).map(([k, v]) => `${k} : ${v}`).join(" | ");
  const cell = (v) => String(v ?? "").replace(/\|/g, "/").replace(/\s*\n\s*/g, " ").trim();
  const table = (head, rows) => [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map((v) => cell(v) || "—").join(" | ")} |`)];

  /* Tout ce qui concerne la journée, rassemblé une fois */
  function collect(state, dk) {
    const [from, to] = bounds(dk), ov = R().overview(state);
    const inDay = (ts) => ts >= from && ts < to;
    const pts = C().slice(state.cgmPoints, from, to);
    return {
      dk, from, to, pts,
      arts: C().detectArtefacts(state.cgmPoints).filter((e) => e.to >= from && e.from < to),
      sensor: pts.length ? C().sensorAt(state.cgmPoints, pts[pts.length - 1].ts) : null,
      rows: ov.rows.filter((r) => r.o.start < to && r.o.end >= from),
      night: ov.nights.find((n) => n.date === dk) || null,
      peaks: ov.excursions.filter((e) => inDay(e.ts)),
      questions: ov.questions.all.filter((q) => inDay(q.ts)),
      intakes: (state.fuelLog || []).filter((f) => inDay(f.ts)),
      meals: (state.meals || []).filter((m) => m.date === dk).map((m) => ({ ...m, ts: new Date(`${m.date}T${m.time || "12:00"}:00`).getTime() })),
      note: (state.dayNotes || {})[dk]?.text || ""
    };
  }

  /* Série commune : glycémie, effort et prises par tranche */
  function series(d, stepMin) {
    const n = Math.round((d.to - d.from) / (stepMin * MIN));
    const bins = Array.from({ length: n }, (_, i) => ({ ts: d.from + i * stepMin * MIN, g: [], watts: [], hr: [], ve: [], rf: [], core: [], dfa: [], carbs: 0, art: false }));
    const at = (ts) => bins[Math.floor((ts - d.from) / (stepMin * MIN))];
    for (const p of d.pts) at(p.ts)?.g.push(p.g);
    for (const r of d.rows) for (const part of r.o.parts) for (const s of part.stream || []) {
      const b = at(s.ts);
      if (!b) continue;
      for (const [k, src] of [["watts", "watts"], ["hr", "hr"], ["ve", "ve"], ["rf", "rf"], ["core", "coreTemp"], ["dfa", "dfa"]]) if (s[src] != null) b[k].push(s[src]);
    }
    for (const f of d.intakes) { const b = at(f.ts); if (b) b.carbs += f.g || 0; }
    for (const e of d.arts) for (const b of bins) if (b.ts + stepMin * MIN > e.from && b.ts <= e.to) b.art = true;
    return bins;
  }

  const COLS = ["heure", "glycemie_mgdl", "artefact", "watts", "fc_bpm", "ve_l_min", "resp_min", "core_c", "dfa_a1", "glucides_g"];
  function csvRows(bins) {
    const used = bins.filter((b) => b.g.length || b.watts.length || b.hr.length || b.carbs);
    const val = (b) => [hm(b.ts), n1(avg(b.g)), b.art ? "1" : "", n1(avg(b.watts)), n1(avg(b.hr)), n1(avg(b.ve)), n1(avg(b.rf)), n1(avg(b.core), 2), n1(avg(b.dfa), 2), b.carbs ? n1(b.carbs) : ""];
    const rows = used.map(val);
    // Colonnes vides de la journée : retirées
    const keep = COLS.map((_, i) => i < 2 || rows.some((r) => r[i] !== ""));
    return [COLS, ...rows].map((r) => r.filter((_, i) => keep[i]).join(","));
  }
  const buildCsv = (state, dk) => csvRows(series(collect(state, dk), 1)).join("\n") + "\n";

  /* Repères d'un jour, hors artefacts */
  function dayStats(state, dk) {
    const [from, to] = bounds(dk), pts = C().slice(state.cgmPoints || [], from, to);
    if (!pts.length) return null;
    const arts = C().detectArtefacts(state.cgmPoints), ok = pts.filter((p) => !arts.some((e) => p.ts >= e.from && p.ts <= e.to));
    const g = (ok.length ? ok : pts).map((p) => p.g);
    return { n: pts.length, mean: Math.round(avg(g)), min: Math.min(...g), max: Math.max(...g), below70: +((100 * g.filter((v) => v < 70).length) / g.length).toFixed(1) };
  }

  /* État enregistré sur cet appareil, lu sans le modifier : sert au pack complet ouvert depuis PhysioPulse */
  function fromStorage() {
    try {
      const s = JSON.parse(localStorage.getItem("glycolab_state_v2") || "null");
      if (!s || s.isDemo) return null;
      const list = (k) => (Array.isArray(s[k]) ? s[k] : []);
      return { ...s, cgmPoints: C().unpackPoints(s.cgmPacked), rides: list("rides"), meals: list("meals"), fuelLog: list("fuelLog") };
    } catch { return null; }
  }

  /* Complète une copie de l'état avec ce qu'Intervals.icu vient de renvoyer, sans toucher à l'original.
     Sans cela, une sortie pas encore synchronisée serait annoncée comme absente et ses pics comme « hors sortie ». */
  function withIntervals(state, sessions = [], wellness = []) {
    const byId = new Map(state.rides.map((r) => [String(r.icuId), r]));
    const usable = (r) => r && (r.stream || []).length > 5;
    const fresh = sessions.filter(({ activity: a }) => a && /ride|cycling|velo|gravel|mtb/i.test(a.type || "") && !usable(byId.get(String(a.id)))).map(({ activity: a, streams = {} }) => {
      const startTs = new Date(String(a.start_date_local || "").slice(0, 19)).getTime();
      const time = streams.time || [], bins = new Map();
      const src = { watts: streams.watts, hr: streams.heartrate, ve: streams.tyme_minute_volume || streams.tidal_volume_min, rf: streams.tyme_breath_rate || streams.tyme_breathing_rate || streams.respiration, coreTemp: streams.core_temperature, dfa: streams.dfa_a1 };
      time.forEach((t, i) => {
        const m = Math.floor(t / 60);
        if (!bins.has(m)) bins.set(m, {});
        const o = bins.get(m);
        for (const [k, arr] of Object.entries(src)) if (arr && arr[i] != null) (o[k] = o[k] || []).push(Number(arr[i]));
      });
      const stream = [...bins].map(([m, o]) => ({ min: m, ts: startTs + (m + 0.5) * MIN, ...Object.fromEntries(Object.keys(src).map((k) => [k, o[k] ? avg(o[k]) : null])) }));
      const cores = (src.coreTemp || []).filter((v) => v != null), it = a.icu_intensity || 0;
      return {
        id: `icu_${a.id}`, icuId: a.id, name: a.name || "Sortie", date: String(a.start_date_local).slice(0, 10), startTs,
        elapsedMin: Math.max(a.elapsed_time || 0, a.moving_time || 0) / 60, durationMin: Math.round((a.moving_time || 0) / 60),
        manual: !time.length, kj: Math.round((a.icu_joules || 0) / 1000), np: Math.round(a.icu_weighted_avg_watts || 0),
        zone: it >= 88 ? "SV2/PMA" : it >= 74 ? "Tempo" : it >= 58 ? "Z2" : "Train Low",
        ftp: a.icu_ftp ?? null, icuRpe: a.icu_rpe ?? null, carbsUsed: a.carbs_used ?? null,
        maxCoreTemp: cores.length ? +cores.reduce((x, y) => Math.max(x, y)).toFixed(2) : null, stream
      };
    });
    // Sortie connue mais sans flux : garder ce que vous avez saisi, ajouter les mesures
    const add = new Map(fresh.map((r) => [String(r.icuId), r]));
    const filled = state.rides.map((r) => {
      const n = add.get(String(r.icuId));
      if (!n) return r;
      add.delete(String(r.icuId));
      return { ...n, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v != null)), stream: n.stream, manual: n.manual };
    });
    const well = { ...(state.wellness || {}) };
    for (const w of wellness) {
      const k = w && (w.id || w.date);
      if (k) well[k] = { ...(well[k] || {}), hrv: w.hrv ?? null, rhr: w.restingHR ?? null, handgripG: w.HandgripGauche ?? null, handgripD: w.HandgripDroit ?? null, spo2Min: w.spO2 ?? null, sleepScore: w.sleepScore ?? null };
    }
    // rev distinct : l'analyse est mémorisée par version d'état
    return { ...state, rides: [...filled, ...add.values()], wellness: well, rev: `${state.rev || 0}+intervals${fresh.length}-${wellness.length}` };
  }

  /* brief : sans titre, mode d'emploi ni série, quand un autre document fournit déjà ces parties */
  function buildMarkdown(state, dk, { brief = false } = {}) {
    const d = collect(state, dk), L = [], add = (...x) => L.push(...x);
    const w = (state.wellness || {})[dk] || {}, st = state.style || {};
    const nice = new Date(dk + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    if (!brief) add(`# GlycoLab, journée du ${nice}`, "",
      "Contexte : cycliste d'endurance équipé d'un capteur de glucose en continu. Il teste son alimentation à l'effort.", "",
      "## Lire ces données",
      "- Glycémie en mg/dL, mesurée dans le liquide interstitiel : retard de plusieurs minutes sur le sang et erreur plus grande quand elle varie vite.",
      "- **Mesuré** : glycémie, watts, FC, ventilation. **Déclaré** : glucides pris, repas, ressenti. **Estimé** : glucides consommés (modèle d'Intervals.icu d'après la puissance).",
      "- Repas hors vélo non pesés. Une information absente est inconnue : ne pas la supposer.",
      "- Une seule journée ne prouve rien : distinguer ce qui est établi, plausible ou inconnu.", "");

    add("## 1. Contexte du jour");
    const sensorDay = d.sensor ? Math.floor((d.from + 12 * 60 * MIN - d.sensor.start) / (24 * 60 * MIN)) + 1 : null;
    add(`- ${line([["Jour de capteur", sensorDay > 0 ? sensorDay : null], ["Poids", state.profile?.weightKg ? state.profile.weightKg + " kg" : null]]) || "Capteur : aucune mesure ce jour"}`);
    const grip = [w.handgripG, w.handgripD].filter(has);
    const well = line([["HRV", w.hrv], ["FC repos", w.rhr], ["Handgrip G/D", grip.length ? `${w.handgripG ?? "—"} / ${w.handgripD ?? "—"} kg` : null], ["Score sommeil", w.sleepScore], ["SpO2", w.spo2Min]]);
    add(`- Matin : ${well || "aucune donnée"}`);
    const S = window.GlycoFuel.strategyOf(state.strategy);
    add(`- Débits visés (g/h) : endurance courte ${S.courte}, longue ${S.longue}, tempo ${S.tempo}, intense ${S.intense}, effort max ${S.max}`);
    if (Object.keys(st).length) add(`- Habitudes déclarées : ${line([["repas", st.pace], ["café", st.coffee], ["entre les repas", st.snack], ["dernier repas avant de rouler", st.last], ["dîner", st.dinner], ["quantités décidées par", st.volume], ["boissons sucrées hors vélo", st.drinks], ["féculents au dîner", st.starch], ["après le repas principal", st.walk]])}`);
    if (st.goal === "equilibre") add("- Objectif : faire baisser une glycémie jugée haute hors effort, sans sous-alimenter l'entraînement. Juger la nuit et les heures hors vélo, pas les pics à l'effort ; ne pas poser de diagnostic.");
    add(`- Note du jour : ${d.note ? d.note.replace(/\s*\n\s*/g, " / ") : "aucune"}`, "");

    add("## 2. Glycémie de la journée");
    if (!d.pts.length) add("_Aucune mesure ce jour._");
    else {
      const ok = d.pts.filter((p) => !d.arts.some((e) => p.ts >= e.from && p.ts <= e.to)), use = ok.length ? ok : d.pts;
      const g = use.map((p) => p.g), m = avg(g), sd = Math.sqrt(avg(g.map((v) => (v - m) ** 2)));
      const pct = (f) => `${n1((100 * g.filter(f).length) / g.length, 1)} %`;
      add(`- ${d.pts.length} mesures, de ${hm(d.pts[0].ts)} à ${hm(d.pts[d.pts.length - 1].ts)}`);
      add(`- Moyenne ${n1(m)}, écart-type ${n1(sd)}, variation ${n1((100 * sd) / m)} %, minimum ${Math.min(...g)}, maximum ${Math.max(...g)} (hors artefacts)`);
      add(`- Temps < 54 : ${pct((v) => v < 54)} | 54 à 69 : ${pct((v) => v >= 54 && v < 70)} | 70 à 140 : ${pct((v) => v >= 70 && v <= 140)} | > 140 : ${pct((v) => v > 140)}`);
      if (d.night) add(`- Nuit de 0 h à 6 h : moyenne ${d.night.mean}, minimum ${d.night.min}, ${d.night.below70} % du temps < 70${d.night.artefactMin ? `, ${d.night.artefactMin} min d'artefact écartées` : ""}`);
      for (const e of d.arts) add(`- Artefact probable du capteur : ${hm(Math.max(e.from, d.from))} à ${hm(Math.min(e.to, d.to - 1))}`);
    }
    add("");

    add("## 3. Chronologie");
    const ev = [
      ...d.meals.map((m) => [m.ts, "Repas", `${m.name}${m.carbs ? `, ${m.carbs} g de glucides saisis` : ""}${m.caffeineMg ? `, caféine ${m.caffeineMg} mg` : ""}${m.giScore ? `, ventre ${m.giScore}/5` : ""}${m.notes ? `. ${m.notes}` : ""}`]),
      ...d.intakes.map((f) => [f.ts, f.g ? "Prise" : "Repère", `${f.name}${f.g ? `, ${f.g} g` : ""}`]),
      ...d.rows.flatMap((r) => [[r.o.start, "Départ", r.o.name], [r.o.end, "Arrivée", r.o.name]]).filter(([t]) => t >= d.from && t < d.to),
      ...d.peaks.map((p) => [p.ts, "Sommet", `${p.g} mg/dL, +${p.g - p.onsetG} depuis ${p.onsetG} à ${hm(p.onsetTs)} (${p.ctx})${p.returnMin != null ? `, redescendu en ${p.returnMin} min` : ""}. Origine : ${p.tag || p.meal || "inconnue"}`])
    ].sort((a, b) => a[0] - b[0]);
    if (ev.length) add(...table(["Heure", "Type", "Détail"], ev.map(([t, k, x]) => [hm(t), k, x]))); else add("_Rien d'enregistré._");
    add("");

    add("## 4. Sorties");
    if (!d.rows.length) add("_Aucune sortie enregistrée ce jour._");
    for (const { o, a, bal, next } of d.rows) {
      add(`### ${cell(o.name)}, ${hm(o.start)} à ${hm(o.end)}`);
      add(`- Effort : ${line([["type", R().CLASSES[o.cls].label], ["durée", `${n1(o.durMin)} min`], ["travail", o.kj ? `${o.kj} kJ` : null], ["puissance normalisée", o.np ? `${o.np} W` : null], ["FTP", o.main.ftp ? `${o.main.ftp} W` : null], ["minutes à 90 % de FTP ou plus", o.hardMin], ["watts par battement, 30 à 90 min", o.eff], ["CORE max", o.maxCore ? `${o.maxCore} °C` : null]])}${o.estimatedStart ? " (une partie de la sortie est saisie à la main)" : ""}`);
      add(`- Ressenti déclaré : ${line([["RPE", o.rpe != null ? `${o.rpe}/10` : null], ["ventre", o.giKnown ? `${o.gi}/5` : null]]) || "non renseigné"}`);
      add(`- Glucides : ${o.carbsGH != null ? `${o.carbsGH} g/h (${o.fuelSource})` : "débit inconnu"}${bal ? ` ; environ ${bal.used} g consommés (estimé), ${bal.taken} g pris, reste ${bal.left} g` : ""}`);
      const m = o.main, h = (m.durationMin || o.durMin) / 60, drunk = m.waterMlH ? (m.waterMlH * h) / 1000 : null;
      const lost = m.weightPreKg && m.weightPostKg ? m.weightPreKg - m.weightPostKg : null;
      add(`- Hydratation : ${line([["eau bue", drunk ? `${n1(drunk, 1)} L (${n1(m.waterMlH)} mL/h)` : null], ["glucides rapportés à toute l'eau", drunk && o.carbsGH != null ? `${n1((100 * o.carbsGH) / m.waterMlH, 1)} g/100 mL, solides compris` : null], ["poids avant / après", lost != null ? `${m.weightPreKg} / ${m.weightPostKg} kg` : null], ["sudation", lost != null && drunk ? `${n1((lost + drunk) / h, 2)} L/h, urines non déduites` : null], ["fringale", m.bonk ? "oui" : null]]) || "non renseignée"}`);
      if (a) add(`- Glycémie : ${line([["15 min avant", a.pre], ["pic de départ", a.startPeak ? `${a.startPeak.g} à ${a.startPeak.min} min` : null], ["creux 0-45 min", a.startLow ? `${a.startLow.g} à ${a.startLow.min} min${a.startLow.artefact ? " (artefact possible)" : ""}` : null], ["moyenne ensuite", a.regimeMean], ["minimum ensuite", a.regimeLow?.g], ["dérive dernière - première heure", a.drift], ["pic après l'arrivée", a.postPeak ? `${a.postPeak.g} à ${a.postPeak.min} min` : null], ["creux après ce pic", a.postLow ? `${a.postLow.g} à ${a.postLow.min} min` : null]])}`);
      else add("- Glycémie : pas assez de mesures pendant la sortie");
      const j1 = line([["HRV", next.hrv], ["handgrip moyen", next.grip]]);
      if (j1) add(`- Lendemain : ${j1}`);
      if (o.arm) { const t = R().TESTS.find((x) => x.id === o.arm.slice(0, 2)); if (t) add(`- Test en cours : ${t.id}, ${t.title}. Bras ${o.arm.slice(3)} : ${t[o.arm.slice(3)]}`); }
      add("");
    }
    if (!d.rows.length) add("");

    const tests = R().overview(state).tests.filter((t) => t.stat.own);
    if (tests.length) {
      const pc = (p) => `${Math.round(100 * p)} %`;
      add("### Tests personnels, toutes sorties confondues", ...tests.map((t) => `- ${t.id}, ${t.title} : ${t.verdict}. A ${t.valuesA.length} sorties, B ${t.valuesB.length}. Probabilité que B soit meilleur : ${pc(t.stat.own.p)} avec ses essais seuls${t.stat.study ? `, ${pc(t.stat.study.p)} avec l'étude` : ""}. Gain estimé ${n1(t.stat.own.mean, 1)} ${t.unit} (80 % : ${n1(t.stat.own.lo, 1)} à ${n1(t.stat.own.hi, 1)}).${t.warn.length ? ` ${t.warn.join(" ")}` : ""}`), "");
    }

    add("## 5. Questions de l'application");
    const ans = state.answered || {};
    if (d.questions.length) add(...d.questions.map((q) => `- ${q.text} → ${!ans[q.id] ? "**sans réponse**" : ans[q.id] === "passé" ? "ne sait pas" : ans[q.id]}`));
    else add("_Aucune question ce jour._");
    add("");

    if (brief) return L.join("\n");
    const rows = csvRows(series(d, 5));
    add("## 6. Série par tranche de 5 min (moyennes)", "```csv", ...rows, "```", "");
    return L.join("\n");
  }

  return { buildMarkdown, buildCsv, dayStats, fromStorage, withIntervals };
})();
