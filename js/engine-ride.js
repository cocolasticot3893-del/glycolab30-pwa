/* ==========================================================================
   GLYCOLAB — MOTEUR « COURBES × EFFORT »
   Sorties recollées, phase de départ, oscillations, dérive, après-effort, nuit
   suivante, excursions à expliquer, probabilités de répétition, tests A/B.
   Aucune dépendance au DOM : exécutable tel quel sous Node pour les tests.
   ========================================================================== */

window.GlycoRide = (function () {
  const MIN = 60000, H = 3600000;
  const C = () => window.GlycoCGM;

  const median = (a) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const sd = (a) => {
    if (a.length < 2) return null;
    const m = mean(a);
    return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1));
  };
  const r0 = (v) => (v == null ? null : Math.round(v));

  /* ---------- 1. Sorties : recolle les morceaux séparés de 10 min au plus ---------- */
  function rideStart(r) {
    return r.startTs || new Date(`${r.date}T${r.startTime || "09:00"}:00`).getTime();
  }
  function rideElapsed(r) {
    return r.elapsedMin || r.durationMin || 60;
  }

  /* Type de séance : le débit visé en dépend.
     « intense » = au moins 8 min cumulées à 90 % de la FTP ou plus ; l'intensité moyenne, seule, rate les intervalles. */
  const CLASSES = {
    courte: { label: "Endurance courte", gh: 70 },
    longue: { label: "Endurance longue", gh: 90 },
    tempo: { label: "Tempo", gh: 110 },
    intense: { label: "Intense", gh: 130 }
  };
  function effortClass(parts, durMin) {
    let hard = 0, tempo = 0, seen = false;
    for (const r of parts) {
      const s = r.stream || [], ftp = r.ftp || 0;
      if (!ftp || s.length < 5) continue;
      seen = true;
      const step = (s[1].ts - s[0].ts) / MIN || 1;
      for (const p of s) { if (p.watts >= 0.9 * ftp) hard += step; else if (p.watts >= 0.76 * ftp) tempo += step; }
    }
    const z = parts.map((r) => r.zone);
    const cls = (seen ? hard >= 8 : z.includes("SV2/PMA")) ? "intense" : (seen ? hard + tempo >= 30 : z.includes("Tempo")) ? "tempo" : durMin >= 150 ? "longue" : "courte";
    return { cls, hardMin: seen ? Math.round(hard) : null };
  }
  /* Performance sous-maximale : watts par battement, entre 30 et 90 min, sur les minutes à 50-80 % de la FTP.
     Comparable d'un jour à l'autre à terrain et température proches ; quelques pour cent d'écart sont du bruit. */
  function efficiency(parts, start) {
    const w = [], h = [];
    for (const r of parts) for (const p of r.stream || []) {
      const m = (p.ts - start) / MIN;
      if (m < 30 || m > 90 || !r.ftp || !p.hr || p.watts < 0.5 * r.ftp || p.watts > 0.8 * r.ftp) continue;
      w.push(p.watts); h.push(p.hr);
    }
    return w.length >= 10 ? +(mean(w) / mean(h)).toFixed(2) : null;
  }
  const targetFor = (state, cls) => Number((state.strategy || {})[cls]) || CLASSES[cls].gh;

  /* ---------- Échelle de débit : 2 sorties confortables d'au moins 75 min valident un palier ---------- */
  const STEPS = [70, 80, 90, 100, 110, 120, 130, 140, 150];
  function evidence(gh) {
    if (gh <= 90) return "recommandé au-delà de 2 h 30";
    if (gh <= 120) return "étayé par des essais contrôlés";
    return "pratique de terrain, bénéfice non démontré";
  }
  function fuelLadder(rows, floor = 90, cap = Infinity) {
    const grp = { endurance: ["courte", "longue"], intense: ["tempo", "intense"] };
    return Object.entries(grp).map(([key, list]) => {
      const mine = rows.filter((x) => list.includes(x.o.cls) && x.o.carbsGH != null && x.o.durMin >= 75);
      const steps = STEPS.map((gh) => {
        const at = mine.filter((x) => Math.abs(x.o.carbsGH - gh) <= 5);
        const known = at.filter((x) => x.o.giKnown);
        return { gh, n: at.length, ok: known.filter((x) => x.o.gi <= 1 && !x.o.discomfort).length, bad: known.filter((x) => x.o.gi >= 2 || x.o.discomfort).length, evidence: evidence(gh) };
      });
      const valid = Math.max(0, ...steps.filter((s) => s.ok >= 2 && s.ok > s.bad).map((s) => s.gh));
      return { key, steps, valid: valid || null, next: STEPS.find((g) => g > valid && g >= Math.min(90, floor) && g <= cap) || null };
    });
  }

  /* ---------- Bilan glucidique d'une sortie ----------
     Consommation : estimation d'Intervals.icu d'après la puissance, pas une mesure. */
  function carbBalance(o) {
    if (!o.carbsUsed || o.carbsGH == null) return null;
    const taken = Math.round((o.carbsGH * o.durMin) / 60), left = Math.max(0, Math.round(o.carbsUsed - taken));
    return { used: Math.round(o.carbsUsed), taken, left, fists: Math.round(left / 40) };
  }

  function buildOutings(state) {
    const rides = [...(state.rides || [])].sort((a, b) => rideStart(a) - rideStart(b));
    const groups = [];
    for (const r of rides) {
      const start = rideStart(r), end = start + rideElapsed(r) * MIN;
      const g = groups[groups.length - 1];
      if (g && start - g.end <= 10 * MIN && start >= g.start) {
        g.parts.push(r);
        g.end = Math.max(g.end, end);
      } else groups.push({ start, end, parts: [r] });
    }
    const log = state.fuelLog || [];
    return groups.map((g, gi) => {
      const real = g.parts.filter((r) => !r.manual);
      const main = [...(real.length ? real : g.parts)].sort((a, b) => (b.kj || 0) - (a.kj || 0))[0];
      const durMin = (g.end - g.start) / MIN;
      const taken = log.filter((f) => f.ts >= g.start - 10 * MIN && f.ts <= g.end && f.g > 0);
      const logged = taken.reduce((a, f) => a + f.g, 0);
      let gh = null, fuelSource = null;
      const declared = g.parts.find((r) => r.carbsGH != null);
      if (taken.length >= 2) { gh = Math.round(logged / (durMin / 60)); fuelSource = "journal"; }
      else if (declared) { gh = declared.carbsGH; fuelSource = declared.carbsSource || "saisi"; }
      const cores = g.parts.map((r) => r.maxCoreTemp).filter((v) => v != null);
      return {
        id: main.id, rideIds: g.parts.map((r) => r.id), main, parts: g.parts,
        date: C().toDateKey(g.start), start: g.start, end: g.end, durMin,
        name: main.name, zone: main.zone, np: main.np || null,
        prevEnd: gi ? groups[gi - 1].end : null, nextStart: gi < groups.length - 1 ? groups[gi + 1].start : null,
        kj: g.parts.reduce((a, r) => a + (r.kj || 0), 0),
        estimatedStart: g.parts.some((r) => r.manual),
        maxCore: cores.length ? Math.max(...cores) : null,
        gi: Math.max(0, ...g.parts.map((r) => r.giScore || 0)),
        ...effortClass(g.parts, durMin),
        eff: efficiency(g.parts, g.start),
        rpe: main.rpe ?? main.icuRpe ?? null,
        carbsUsed: g.parts.reduce((a, r) => a + (r.carbsUsed || 0), 0) || null,
        discomfort: log.some((f) => f.ts >= g.start && f.ts <= g.end + 60 * MIN && f.name === "Ventre gêné"),
        giKnown: g.parts.some((r) => r.giScore != null),
        carbsGH: gh, fuelSource, intakes: taken,
        arm: main.testArm || "", armPlanned: !!main.armPlanned
      };
    });
  }

  /* ---------- 2. Pics avec proéminence (même définition que scipy.signal.find_peaks) ---------- */
  function findPeaks(pts, minProm, winMin = 180) {
    const out = [];
    const n = pts.length;
    let i = 1;
    while (i < n - 1) {
      if (pts[i].g > pts[i - 1].g) {
        let j = i;
        while (j < n - 1 && pts[j + 1].g === pts[i].g) j++;
        if (j < n - 1 && pts[j + 1].g < pts[i].g) {
          const k = (i + j) >> 1, w = winMin * MIN;
          let l = k, lmin = pts[k].g, lminI = k;
          while (l >= 0 && pts[l].g <= pts[k].g && pts[k].ts - pts[l].ts <= w) { if (pts[l].g < lmin) { lmin = pts[l].g; lminI = l; } l--; }
          let r = k, rmin = pts[k].g;
          while (r < n && pts[r].g <= pts[k].g && pts[r].ts - pts[k].ts <= w) { if (pts[r].g < rmin) rmin = pts[r].g; r++; }
          const prom = pts[k].g - Math.max(lmin, rmin);
          if (prom >= minProm) out.push({ i: k, ts: pts[k].ts, g: pts[k].g, prom, onsetTs: pts[lminI].ts, onsetG: lmin });
        }
        i = j + 1;
      } else i++;
    }
    return out;
  }

  /* ---------- 3. Analyse d'une sortie ---------- */
  const extreme = (pts, sign) => pts.reduce((b, p) => (!b || sign * p.g > sign * b.g ? p : b), null);

  function analyzeOuting(o, points) {
    const S = C();
    const raw = S.slice(points, o.start - 120 * MIN, o.end + 180 * MIN);
    if (raw.length < 5) return null;
    const s = S.smooth(raw, 2.5);
    const seg = (a, b) => s.filter((p) => p.ts >= a && p.ts <= b);
    const ride = seg(o.start, o.end);
    const expected = (o.end - o.start) / MIN;
    const dt = Math.max(1, median(raw.slice(1).map((p, i) => (p.ts - raw[i].ts) / MIN)) || 1);
    const coverage = Math.min(1, (ride.length * dt) / expected);
    if (ride.length < 4 || coverage < 0.5) return null;

    const artefacts = S.detectArtefacts(points).filter((e) => e.to >= o.start - 120 * MIN && e.from <= o.end + 180 * MIN);
    const isArt = (ts) => artefacts.some((e) => ts >= e.from && ts <= e.to);

    const pre = mean(seg(o.start - 15 * MIN, o.start).map((p) => p.g));
    const early = seg(o.start, Math.min(o.end, o.start + 45 * MIN));
    const top = extreme(early, 1), low = extreme(early, -1);
    const regime = seg(o.start + 45 * MIN, o.end);
    const rv = regime.map((p) => p.g);
    const peaks = findPeaks(regime, 15);
    const gaps = peaks.slice(1).map((p, i) => (p.ts - peaks[i].ts) / MIN);
    const rlow = extreme(regime.filter((p) => !isArt(p.ts)), -1);
    const first = mean(seg(o.start + 45 * MIN, o.start + 105 * MIN).map((p) => p.g));
    const last = expected >= 165 ? mean(seg(o.end - H, o.end).map((p) => p.g)) : null;
    const post = seg(o.end, Math.min(o.end + 180 * MIN, o.nextStart || Infinity));
    const postTop = extreme(post, 1);
    const postLow = postTop ? extreme(post.filter((p) => p.ts > postTop.ts && !isArt(p.ts)), -1) : null;

    // Plus grand pic entre 100 et 10 min avant le départ : trace d'un apport proche
    const before = findPeaks(seg(Math.max(o.start - 120 * MIN, o.prevEnd || 0), o.start + 10 * MIN), 25)
      .filter((p) => p.ts >= o.start - 100 * MIN && p.ts <= o.start - 10 * MIN);
    const lastPre = before.sort((a, b) => b.prom - a.prom)[0] || null;

    const nk = new Date(o.end); nk.setHours(0, 0, 0, 0);
    if (new Date(o.end).getHours() >= 4) nk.setDate(nk.getDate() + 1);

    return {
      coverage: Math.round(coverage * 100),
      pre: r0(pre),
      startPeak: top ? { g: r0(top.g), min: Math.round((top.ts - o.start) / MIN), delta: pre == null ? null : r0(top.g - pre) } : null,
      startLow: low ? { g: r0(low.g), min: Math.round((low.ts - o.start) / MIN), artefact: isArt(low.ts) } : null,
      regimeMean: r0(mean(rv)),
      regimeCV: rv.length > 5 ? +((100 * sd(rv)) / mean(rv)).toFixed(1) : null,
      regimeLow: rlow ? { g: r0(rlow.g), min: Math.round((rlow.ts - o.start) / MIN) } : null,
      waves: peaks.length,
      wavePeriod: r0(median(gaps)),
      waveAmp: r0(median(peaks.map((p) => p.prom))),
      peakMins: peaks.map((p) => Math.round((p.ts - o.start) / MIN)),
      firstHour: r0(first), lastHour: r0(last),
      drift: first != null && last != null ? r0(last - first) : null,
      postPeak: postTop ? { g: r0(postTop.g), min: Math.round((postTop.ts - o.end) / MIN) } : null,
      postLow: postLow ? { g: r0(postLow.g), min: Math.round((postLow.ts - o.end) / MIN) } : null,
      lastPre: lastPre ? { g: r0(lastPre.g), min: Math.round((o.start - lastPre.ts) / MIN), amp: r0(lastPre.prom) } : null,
      artefacts: artefacts.filter((e) => e.to >= o.start && e.from <= o.end),
      nightKey: S.toDateKey(nk.getTime())
    };
  }

  /* ---------- 4. Nuits (0h-6h), artefacts séparés ---------- */
  function analyzeNight(points, dateKey) {
    const S = C();
    const a = new Date(dateKey + "T00:00:00").getTime(), b = new Date(dateKey + "T06:00:00").getTime();
    const raw = S.slice(points, a, b);
    if (raw.length < 5) return null;
    const dt = Math.max(1, median(raw.slice(1).map((p, i) => (p.ts - raw[i].ts) / MIN)) || 1);
    if ((raw.length * dt) / 360 < 0.6) return null;
    const eps = S.detectArtefacts(points).filter((e) => e.to >= a && e.from < b);
    const clean = raw.filter((p) => !eps.some((e) => p.ts >= e.from && p.ts <= e.to));
    const use = clean.length > raw.length * 0.4 ? clean : raw;
    const s = S.smooth(use, 2.5).map((p) => p.g);
    const sensor = S.sensorAt(points, a);
    return {
      date: dateKey, mean: r0(mean(s)), min: r0(Math.min(...s)), max: r0(Math.max(...s)),
      rawMin: Math.min(...raw.map((p) => p.g)),
      cv: +((100 * sd(s)) / mean(s)).toFixed(1),
      below70: Math.round((100 * use.filter((p) => p.g < 70).length) / use.length),
      artefactMin: Math.round((raw.length - clean.length) * dt),
      warmup: !!sensor && a < sensor.warmupEnd
    };
  }

  function buildNights(points, outings) {
    if (!points.length) return [];
    const S = C(), out = [];
    const d = new Date(points[0].ts); d.setHours(12, 0, 0, 0);
    const end = points[points.length - 1].ts;
    for (; d.getTime() <= end + 12 * H; d.setDate(d.getDate() + 1)) {
      const key = S.toDateKey(d.getTime());
      const n = analyzeNight(points, key);
      if (!n) continue;
      const prev = new Date(d); prev.setDate(prev.getDate() - 1);
      const pk = S.toDateKey(prev.getTime());
      const dayOut = outings.filter((o) => o.date === pk);
      out.push({ ...n, prevDate: pk, prevKj: dayOut.reduce((a, o) => a + o.kj, 0), prevCore: Math.max(0, ...dayOut.map((o) => o.maxCore || 0)) || null, prevRides: dayOut.length });
    }
    return out;
  }

  /* ---------- 5. Excursions hors sortie à expliquer ---------- */
  function findExcursions(points, outings, state) {
    const S = C();
    if (points.length < 10) return [];
    const s = S.smooth(points, 3.5);
    const arts = S.detectArtefacts(points);
    const meals = (state.meals || []).map((m) => ({ ...m, ts: new Date(`${m.date}T${m.time}:00`).getTime() }));
    return findPeaks(s, 25).filter((p) => !arts.some((e) => p.ts >= e.from && p.ts <= e.to)).map((p) => {
      const o = outings.find((x) => p.ts >= x.start && p.ts <= x.end);
      const after = outings.find((x) => p.ts > x.end && p.ts <= x.end + 120 * MIN);
      const before = outings.find((x) => p.ts < x.start && p.ts >= x.start - 120 * MIN);
      const tail = s.slice(S.lowerBound(s, p.ts), S.lowerBound(s, p.ts + 120 * MIN));
      const back = tail.find((q) => q.g <= p.onsetG + 10);
      const low = extreme(tail, -1);
      const meal = meals.find((m) => m.ts >= p.ts - 90 * MIN && m.ts <= p.ts + 5 * MIN);
      const id = "x" + Math.round(p.ts / (10 * MIN));
      return {
        id, ts: p.ts, g: r0(p.g), amp: r0(p.prom), onsetTs: p.onsetTs, onsetG: r0(p.onsetG),
        ctx: o ? "sortie" : after ? "après-sortie" : before ? "avant-sortie" : "hors-sortie",
        returnMin: back ? Math.round((back.ts - p.ts) / MIN) : null,
        low2h: low ? r0(low.g) : null,
        meal: meal ? meal.name : null,
        tag: (state.eventTags || {})[id] || null
      };
    });
  }

  function tagStats(excursions) {
    const by = {};
    for (const e of excursions) if (e.tag && e.tag !== "inconnu" && e.ctx !== "sortie") (by[e.tag] = by[e.tag] || []).push(e);
    return Object.entries(by).map(([tag, a]) => ({
      tag, n: a.length, amp: r0(median(a.map((e) => e.amp))),
      back: r0(median(a.map((e) => e.returnMin).filter((v) => v != null))),
      dips: a.filter((e) => e.low2h != null && e.low2h < 75).length
    })).sort((a, b) => b.n - a.n);
  }

  /* ---------- 6. Probabilité de répétition : Beta-binomiale, a priori de Jeffreys ---------- */
  function betaSummary(k, n) {
    const a = k + 0.5, b = n - k + 0.5, N = 4000;
    const cdf = new Float64Array(N + 1);
    let acc = 0;
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N;
      acc += Math.exp((a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x));
      cdf[i + 1] = acc;
    }
    const q = (p) => { let i = 0; while (i < N && cdf[i] / acc < p) i++; return i / N; };
    return { k, n, p: Math.round((100 * a) / (a + b)), lo: Math.round(100 * q(0.1)), hi: Math.round(100 * q(0.9)) };
  }

  /* ---------- Témoin : mêmes mesures sur les journées sans sortie (9h-21h) ---------- */
  function restControl(points, outings) {
    const S = C();
    const rideDays = new Set(outings.map((o) => o.date));
    const days = [...new Set(points.map((p) => S.toDateKey(p.ts)))].filter((d) => !rideDays.has(d));
    let hours = 0, peaks = 0, win = 0, up = 0, used = 0;
    const deltas = [];
    for (const d of days) {
      const a = new Date(d + "T09:00:00").getTime(), b = new Date(d + "T21:00:00").getTime();
      const s = S.smooth(S.slice(points, a - 15 * MIN, b + 45 * MIN), 2.5);
      if (s.length < 5 || s[s.length - 1].ts < b - H || s[0].ts > a + H) continue;
      used++; hours += 12;
      peaks += findPeaks(s.filter((p) => p.ts >= a && p.ts <= b), 15).length;
      for (let t = a; t < b; t += 10 * MIN) {
        const pre = mean(s.filter((p) => p.ts >= t - 15 * MIN && p.ts <= t).map((p) => p.g));
        const top = extreme(s.filter((p) => p.ts > t && p.ts <= t + 45 * MIN), 1);
        if (pre == null || !top) continue;
        win++; deltas.push(top.g - pre);
        if (top.g - pre >= 30) up++;
      }
    }
    return used ? { days: used, perHour: peaks / hours, startPct: Math.round((100 * up) / win), startDelta: r0(median(deltas)) } : null;
  }

  /* ---------- 7. Constats + cinq indices ----------
     validité   : fiabilité de la mesure pour ce constat (précision CGM, artefacts)
     potentiel  : taille de l'effet rapportée à une échelle fixe
     jouabilité : facilité d'exécution de l'action (barème fixe)
     sécurité   : absence de risque de l'action (barème fixe)
     solidité   : borne basse à 80 % de la probabilité de répétition
     L'indice le plus bas (maillon faible) donne l'action. */
  const WEAK = {
    validité: "Mesurer : 3 à 5 glycémies capillaires pendant l'événement avant d'y croire.",
    potentiel: "Gain possible faible : à garder en observation, pas en priorité.",
    jouabilité: "Simplifier l'action pour qu'elle tienne sur le vélo.",
    sécurité: "Encadrer : tester sur une sortie courte, avec un sucre rapide en poche.",
    solidité: "Répéter : l'échantillon est trop court pour conclure."
  };
  function finish(f) {
    const ix = f.idx;
    ix.solidité = f.stat ? f.stat.lo : 20;
    for (const k of Object.keys(ix)) ix[k] = Math.max(0, Math.min(100, Math.round(ix[k])));
    const weak = Object.keys(ix).reduce((a, b) => (ix[b] < ix[a] ? b : a));
    return { ...f, weak, weakText: WEAK[weak] };
  }

  function buildFindings(rows, nights, ctrl = null) {
    const out = [];
    const ok = rows.filter((r) => r.a);
    const suspect = (r) => r.a.artefacts.length > 0;
    const val = (list, base) => base * (1 - 0.5 * (list.filter(suspect).length / Math.max(1, list.length)));

    const st = ok.filter((r) => r.a.startPeak?.delta != null);
    if (st.length >= 2) {
      const hit = st.filter((r) => r.a.startPeak.delta >= 30);
      const d = median(st.map((r) => r.a.startPeak.delta)), m = median(st.map((r) => r.a.startPeak.min));
      out.push(finish({
        id: "depart", test: "S1", title: "Pic glycémique au départ",
        fact: `${hit.length} sorties sur ${st.length} montent d'au moins 30 mg/dL dans les 45 premières minutes ; médiane +${r0(d)} mg/dL, sommet à ${r0(m)} min.${ctrl ? ` Témoin sans vélo : une hausse pareille survient dans ${ctrl.startPct} % des fenêtres de 45 min.` : ""}`,
        unknown: "Part due aux glucides du départ ou à la libération hépatique (catécholamines) : non séparable sans le test S1. Aucun lien prouvé avec la performance.",
        action: "Tester un démarrage progressif : eau ou 15 à 20 g sur les 20 premières minutes, puis débit cible atteint vers 40 min.",
        stat: betaSummary(hit.length, st.length), statLabel: "de revoir ce pic à la prochaine sortie",
        idx: { validité: val(st, 75), potentiel: (Math.max(0, d) / 80) * 100, jouabilité: 90, sécurité: 75 }
      }));
    }

    const wv = ok.filter((r) => r.o.durMin >= 90);
    if (wv.length >= 2) {
      const hit = wv.filter((r) => r.a.waves >= 2);
      const rate = wv.reduce((x, r) => x + r.a.waves, 0) / wv.reduce((x, r) => x + (r.o.durMin - 45) / 60, 0);
      const ratio = ctrl && ctrl.perHour ? rate / ctrl.perHour : null;
      const per = median(hit.map((r) => r.a.wavePeriod).filter((v) => v != null)), amp = median(hit.map((r) => r.a.waveAmp));
      if (hit.length) out.push(finish({
        id: "vagues", test: "S2", title: "Vagues régulières en régime établi",
        fact: `${hit.length} sorties sur ${wv.length} oscillent : un sommet toutes les ${r0(per)} min environ, amplitude médiane ${r0(amp)} mg/dL. Soit ${rate.toFixed(1).replace(".", ",")} sommet par heure${ctrl ? `, contre ${ctrl.perHour.toFixed(1).replace(".", ",")} un jour sans vélo` : ""}.`,
        unknown: ratio != null && ratio < 1.6
          ? "L'écart avec un jour sans vélo est faible : l'hypothèse des prises groupées reste ouverte. Noter l'heure de chaque prise est le seul moyen de trancher."
          : "Compatible avec des prises groupées ; à confirmer en notant l'heure de chaque prise. Le relief et les variations d'intensité peuvent aussi y contribuer.",
        action: "Garder le même total horaire, mais fractionner : une petite prise toutes les 10 à 15 min.",
        stat: betaSummary(hit.length, wv.length), statLabel: "de revoir ces vagues à la prochaine sortie",
        idx: { validité: val(wv, ratio != null && ratio < 1.6 ? 40 : 70), potentiel: ((amp || 0) / 60) * 100, jouabilité: 70, sécurité: 95 }
      }));
    }

    const lg = ok.filter((r) => r.a.drift != null);
    if (lg.length >= 2) {
      const hit = lg.filter((r) => r.a.drift >= -15 && (r.a.regimeLow?.g ?? 100) >= 70);
      const fuel = lg.map((r) => r.o.carbsGH).filter((v) => v != null);
      out.push(finish({
        id: "tenue", test: "S4", title: "Glycémie tenue jusqu'à la fin des sorties longues",
        fact: `${hit.length} sorties de 3 h ou plus sur ${lg.length} finissent sans baisse de plus de 15 mg/dL ni passage sous 70 ; dérive médiane ${r0(median(lg.map((r) => r.a.drift)))} mg/dL${fuel.length ? `, pour ${r0(median(fuel))} g/h ${lg.some((r) => r.o.fuelSource === "journal") ? "notés" : "déclarés"}` : ""}.`,
        unknown: "Une glycémie stable ne mesure ni le glycogène ni la récupération. Dans un essai à 60 contre 100 g/h, elle restait stable aux deux débits alors que la puissance finale différait.",
        action: "Juger le débit sur ce que le capteur ne voit pas : ventre, faim après la sortie, HRV et handgrip du lendemain. Comparer 90 et 110 g/h.",
        stat: betaSummary(hit.length, lg.length), statLabel: "de tenir encore à la prochaine sortie longue",
        idx: { validité: val(lg, 75), potentiel: 45, jouabilité: 80, sécurité: 80 }
      }));
    }

    const exp = ok.filter((r) => r.a.lastPre);
    if (exp.length) {
      const dip = (r) => r.a.startLow && r.a.startLow.g < 70 && !r.a.startLow.artefact;
      const hit = exp.filter(dip), rest = ok.filter((r) => !exp.includes(r));
      out.push(finish({
        id: "rebond", test: "S3", title: "Creux de départ après un apport proche",
        fact: `${exp.length} départs sur ${ok.length} suivent un pic survenu 10 à 100 min avant ; ${hit.length} passe${hit.length > 1 ? "nt" : ""} sous 70 mg/dL dans les 45 min (contre ${rest.filter(dip).length} sur ${rest.length} sans pic proche).`,
        unknown: "Dans la littérature, la fenêtre à risque va de 30 à 90 min avant l'effort, mais ce creux ne dégrade pas la performance de façon démontrée.",
        action: "Dernier glucide soit 2 h ou plus avant, soit dans les 10 min précédant le départ ; surtout pas de café sucré entre les deux.",
        stat: betaSummary(hit.length, exp.length), statLabel: "de creux sous 70 si l'apport tombe dans cette fenêtre",
        idx: { validité: val(exp, 55), potentiel: 55, jouabilité: 90, sécurité: 95 }
      }));
    }

    const nn = nights.filter((n) => !n.warmup);
    const hard = nn.filter((n) => n.prevKj >= 2400), easy = nn.filter((n) => n.prevKj < 1000);
    if (hard.length >= 2 && easy.length >= 1) {
      const e = median(easy.map((n) => n.mean)), hit = hard.filter((n) => n.mean < e - 3);
      const d = median(hard.map((n) => n.mean)) - e;
      const deep = hard.filter((n) => n.below70 >= 15);
      out.push(finish({
        id: "nuit", test: "S5", title: "Nuit plus basse après une grosse journée",
        fact: `Moyenne 0h-6h : ${r0(median(hard.map((n) => n.mean)))} mg/dL après plus de 2 400 kJ (${hard.length} nuits), ${r0(e)} après repos (${easy.length}). ${deep.length ? `${deep.length} nuit${deep.length > 1 ? "s" : ""} avec plus de 15 % du temps sous 70 (${deep.map((n) => n.date.slice(8) + "/" + n.date.slice(5, 7)).join(", ")}).` : "Aucune nuit durablement sous 70."}`,
        unknown: "Un capteur comprimé par la position de sommeil donne de faux creux ; les épisodes les plus abrupts sont exclus, pas forcément tous.",
        action: "Après une longue sortie : féculents au dîner, plus une collation glucidique si le coucher tombe plus de 3 h après.",
        stat: betaSummary(hit.length, hard.length), statLabel: "d'une nuit plus basse qu'au repos après la prochaine grosse journée",
        idx: { validité: 55, potentiel: Math.min(100, Math.abs(d) * 5 + deep.length * 20), jouabilité: 90, sécurité: 95 }
      }));
    }

    const ps = ok.filter((r) => r.a.postPeak && r.a.postPeak.g >= 140 && r.a.postLow);
    if (ps.length >= 2) {
      const hit = ps.filter((r) => r.a.postLow.g < 75);
      out.push(finish({
        id: "apres", test: null, title: "Redescente après la collation de récupération",
        fact: `${hit.length} fois sur ${ps.length}, un pic d'au moins 140 mg/dL après l'arrivée est suivi d'un passage sous 75 dans les 3 h.`,
        unknown: "Pic attendu sur muscle vidé ; seule la redescente avec symptômes mérite une correction.",
        action: "Associer protéines et glucides, et étaler la collation sur 30 à 45 min plutôt que d'un bloc.",
        stat: betaSummary(hit.length, ps.length), statLabel: "de redescendre sous 75 après la prochaine collation",
        idx: { validité: val(ps, 60), potentiel: 40, jouabilité: 95, sécurité: 95 }
      }));
    }
    return out.sort((a, b) => Math.min(...Object.values(b.idx)) - Math.min(...Object.values(a.idx)));
  }

  /* ---------- 8. Tests A/B ---------- */
  const TESTS = [
    { id: "S1", title: "Démarrage : débit immédiat ou progressif", metric: "Pic de départ", unit: "mg/dL", better: "bas", useful: 10, spread: 15, noise: 14.4, evidence: null,
      get: (r) => r.a.startPeak?.delta,
      A: "Habitude : boisson, et crème de riz s'il y en a, dès les premières minutes.",
      B: "Eau ou 15-20 g sur les 20 premières minutes, puis débit cible atteint vers 40 min. Crème de riz en 4 ou 5 prises, jamais en même temps que la boisson. Même total.",
      keep: "Même dernier repas, même heure, première heure en endurance." },
    { id: "S2", title: "Fractionnement : grosses ou petites prises", metric: "Amplitude des vagues", unit: "mg/dL", better: "bas", useful: 8, spread: 8, noise: 10, evidence: null,
      get: (r) => (r.a.waves ? r.a.waveAmp : 0),
      A: "Une prise de 25 à 45 g toutes les 30 à 40 min.",
      B: "Une prise de 12 à 20 g toutes les 10 à 15 min, même débit horaire.",
      keep: "Même produits, même débit, sortie d'au moins 2 h 30." },
    { id: "S3", goal: "perf", title: "Matin de vélo : ordre du petit-déjeuner", metric: "Creux des 45 premières minutes", unit: "mg/dL", better: "haut", useful: 10, spread: 10, noise: 23.5, evidence: { m: 5, s: 10, url: "https://doi.org/10.1080/17461391.2023.2233468", text: "48 799 prises analysées : les hypoglycémies de début d'effort se concentrent quand on mange 30 à 90 min avant. Sens étayé, ampleur de +5 mg/dL supposée." },
      get: (r) => r.a.startLow?.g,
      A: "Habitude : café, agave, cacahuète et banane au lever, crème de riz ensuite.",
      B: "Crème de riz d'abord, dès le lever. Café et cacahuète après. Banane gardée pour les 10 dernières minutes ou le début de la sortie.",
      keep: "Mêmes aliments, mêmes quantités, même délai entre lever et départ, première heure en endurance." },
    { id: "S4", goal: "perf", title: "Endurance longue : 90 ou 110 g/h", metric: "Dérive première → dernière heure", unit: "mg/dL", better: "haut", useful: 8, spread: 10, noise: 10, evidence: null,
      get: (r) => r.a.drift,
      A: "90 g/h, glucose et fructose à 1:0,8.",
      B: "110 g/h, même recette, eau ajustée à 1 L par heure environ.",
      keep: "Sortie de 3 h 30 ou plus, même puissance. Le vrai juge est ailleurs : ventre, faim au retour, HRV et handgrip du lendemain (tableau Courbes)." },
    { id: "S5", goal: "perf", title: "Dîner après une grosse sortie", metric: "Moyenne de la nuit 0h-6h", unit: "mg/dL", better: "haut", useful: 4, spread: 5, noise: 8, evidence: null,
      get: (r) => r.night?.mean,
      A: "Dîner libre, selon la faim.",
      B: "Une grosse portion de féculents en plus, étalée si besoin, et une collation avant le coucher.",
      keep: "Sortie de plus de 2 400 kJ. Éviter de dormir sur le bras du capteur." },
    { id: "S6", goal: "perf", title: "Recette à haut débit : boisson ou hydrogel", metric: "Gêne digestive (0 à 5)", unit: "pt", better: "bas", useful: 0.5, spread: 0.8, noise: 1, evidence: { m: 0, s: 0.5, url: "https://doi.org/10.1139/apnm-2019-0802", text: "À vélo et à 68 g/h, l'hydrogel n'apportait rien : pas de gain attendu. Votre débit est plus élevé, donc à vérifier." },
      get: (r) => (r.o.giKnown ? r.o.gi : null),
      A: "Boisson 1:0,8 classique.",
      B: "Hydrogel maison 1:0,8, eau peu calcaire, préparé la veille.",
      keep: "Même débit (110 g/h ou plus), même volume d'eau, au moins 2 h 30. Noter le ventre après chaque sortie." },
    { id: "S7", goal: "perf", title: "Crème de riz : sucre de coco ou fructose", metric: "Effort perçu (RPE)", unit: "pt", better: "bas", useful: 0.5, spread: 0.8, noise: 1.2, evidence: { m: 0.2, s: 0.6, url: "https://doi.org/10.1123/ijsnem.2022-0067", text: "8 cyclistes : environ 5 % d'endurance en plus avec riz et fructose, mais contre du glucose, pas du sucre de coco, et sans mesure du RPE dans le résumé. Effet attendu réduit à 0,2 point, supposé." },
      get: (r) => r.o.rpe,
      A: "Crème de riz avec sucre de coco.",
      B: "Crème de riz avec la même quantité de fructose.",
      keep: "Même ordre du petit-déjeuner, même portion de riz, sorties longues de puissance semblable. La glycémie ne départage pas : dans l'essai riz + fructose, elle était identique alors que l'endurance montait d'environ 5 %." },
    /* Objectif « rééquilibrer » : mêmes règles de preuve, mais des consignes et un sens de lecture propres */
    { id: "E1", goal: "equilibre", title: "Soir de sortie : marcher après le dîner", metric: "Moyenne de la nuit 0h-6h", unit: "mg/dL", better: "bas", useful: 4, spread: 5, noise: 8, evidence: null,
      get: (r) => r.night?.mean,
      A: "Dîner habituel, puis soirée assise.",
      B: "Même dîner, puis 10 à 15 min de marche dans la demi-heure.",
      keep: "Même dîner, même heure, sorties semblables. La marche agit surtout sur le pic après repas : un effet sur la nuit n'est pas acquis." },
    { id: "E2", goal: "equilibre", title: "Soir de sortie : ordre du dîner", metric: "Moyenne de la nuit 0h-6h", unit: "mg/dL", better: "bas", useful: 4, spread: 5, noise: 8, evidence: null,
      get: (r) => r.night?.mean,
      A: "Dîner dans l'ordre habituel.",
      B: "Légumes et protéines d'abord, féculents et sucré à la fin.",
      keep: "Mêmes aliments, mêmes quantités, même heure. Ne pas réduire les féculents après une grosse sortie." },
    { id: "E3", goal: "equilibre", title: "Avant de rouler : moment du dernier apport", metric: "Creux des 45 premières minutes", unit: "mg/dL", better: "haut", useful: 10, spread: 10, noise: 23.5, evidence: null,
      get: (r) => r.a.startLow?.g,
      A: "Dernier apport au moment habituel.",
      B: "Dernier apport au moins 2 h avant, ou dans les 10 dernières minutes ; rien de sucré entre les deux.",
      keep: "Mêmes aliments, première heure en endurance." },
    { id: "E4", goal: "equilibre", title: "Endurance longue : 60 ou 80 g/h", metric: "Dérive première → dernière heure", unit: "mg/dL", better: "haut", useful: 8, spread: 10, noise: 10, evidence: null,
      get: (r) => r.a.drift,
      A: "60 g/h.",
      B: "80 g/h, glucose et fructose à 1:0,8.",
      keep: "Sortie de 3 h ou plus, même puissance. Regarder aussi le ventre et la faim au retour." }
  ];

  const goalOf = (state) => ((state.style || {}).goal === "equilibre" ? "equilibre" : "perf");
  const testsFor = (goal) => TESTS.filter((t) => !t.goal || t.goal === goal);

  /* Constats lus avec l'objectif « rééquilibrer » : une nuit plus basse sans creux est le but, pas un problème */
  function adaptFindings(list, goal, nights) {
    if (goal !== "equilibre") return list;
    const deep = nights.some((n) => !n.warmup && n.below70 >= 15);
    const patch = {
      rebond: { test: "E3" },
      tenue: { test: "E4", action: "Garder le débit s'il est bien toléré ; comparer 60 et 80 g/h sur les sorties longues." },
      nuit: deep ? { test: null } : { test: null, title: "Nuit plus basse après une grosse journée : effet recherché", action: "Rien à corriger tant que la nuit reste au-dessus de 70. Garder les féculents au dîner après une grosse sortie." }
    };
    return list.map((f) => ({ ...f, ...(patch[f.id] || {}) }));
  }

  /* Bras tiré avant la sortie : posé sur la première sortie qui démarre ensuite */
  function drawArm(t) {
    const a = t.valuesA.length, b = t.valuesB.length;
    return a === b ? (Math.random() < 0.5 ? "A" : "B") : a < b ? "A" : "B";
  }
  function applyPlan(state) {
    const p = state.plannedArm;
    if (!p) return false;
    const next = state.rides.filter((r) => rideStart(r) >= p.at).sort((x, y) => rideStart(x) - rideStart(y))[0];
    if (!next) return false;
    if (!next.testArm) { next.testArm = p.arm; next.armPlanned = true; next.notedAt = Date.now(); }
    state.plannedArm = null;
    state.prefsAt = Date.now();
    return true;
  }

  /* ---------- Probabilité que B soit meilleur ----------
     Effet positif = B meilleur. Bruit : celui de vos sorties, compté comme 4 essais, puis mis à jour par les séries.
     Deux points de départ, fixés dans TESTS avant les essais : neutre (centré sur 0) et étude (si elle existe). */
  const NOISE_DF = 4;
  // 95 % et non 90 % : le résultat est regardé après chaque sortie, ce qui multiplie les fausses alertes (simulé : 3 à 15 % sur 10 paires, contre 12 à 33 %)
  const SURE = 0.95;
  const sumSq = (v) => { const m = mean(v); return v.reduce((s, x) => s + (x - m) ** 2, 0); };
  function posterior(d, se, df, prior) {
    const w5 = Number.isFinite(se) ? 5 * se : 0;
    const lo = Math.min(prior.m - 5 * prior.s, d - w5), hi = Math.max(prior.m + 5 * prior.s, d + w5), n = 1200, h = (hi - lo) / n;
    const x = [], w = [];
    let sum = 0;
    for (let i = 0; i <= n; i++) {
      const e = lo + i * h;
      const v = Math.exp(-0.5 * ((e - prior.m) / prior.s) ** 2) * (Number.isFinite(se) ? (1 + ((d - e) / se) ** 2 / df) ** (-(df + 1) / 2) : 1);
      x.push(e); w.push(v); sum += v;
    }
    const above = (t) => w.reduce((s, v, i) => s + (x[i] > t ? v : x[i] === t ? v / 2 : 0), 0) / sum;
    const q = (p) => { let c = 0; for (let i = 0; i <= n; i++) { c += w[i]; if (c >= p * sum) return x[i]; } return hi; };
    return { p: above(0), above, mean: x.reduce((s, e, i) => s + e * w[i], 0) / sum, lo: q(0.1), hi: q(0.9) };
  }
  function compareArms(A, B, t, history = []) {
    const nA = A.length, nB = B.length, sign = t.better === "haut" ? 1 : -1;
    const sd0 = history.length >= 5 ? Math.max(Math.sqrt(sumSq(history) / (history.length - 1)), t.noise / 2) : t.noise;
    const neutral = { m: 0, s: t.spread };
    if (!nA || !nB) return { sd: sd0, study: t.evidence ? posteriorPrior(t.evidence) : null };
    const df = NOISE_DF + nA - 1 + nB - 1, sd = Math.sqrt((NOISE_DF * sd0 * sd0 + sumSq(A) + sumSq(B)) / df);
    const d = sign * (mean(B) - mean(A)), se = (a, b) => sd * Math.sqrt(1 / a + 1 / b);
    const own = posterior(d, se(nA, nB), df, neutral), study = t.evidence ? posterior(d, se(nA, nB), df, t.evidence) : null;
    // Essais restants si l'écart observé se maintient
    let more = own.p >= SURE || own.p <= 1 - SURE ? 0 : null;
    for (let k = 1; k <= 20 && more === null; k++) {
      const a = Math.max(nA, Math.ceil((nA + nB + k) / 2)), b = Math.max(nB, nA + nB + k - a);
      const p = posterior(d, se(a, b), NOISE_DF + a + b - 2, neutral).p;
      if (p >= SURE || p <= 1 - SURE) more = k;
    }
    return { sd, d, own, study, useful: own.above(t.useful), more };
  }
  const posteriorPrior = (e) => ({ p: posterior(0, Infinity, 1, e).p });

  function testResults(rows, goal = "perf") {
    return testsFor(goal).map((t) => {
      const value = (r) => { const v = r.a ? t.get(r) : null; return Number.isFinite(v) ? v : null; };
      const pick = (arm) => rows.filter((r) => r.o.arm === t.id + "-" + arm).map(value).filter((v) => v != null);
      const A = pick("A"), B = pick("B");
      const history = rows.filter((r) => !(r.o.arm || "").startsWith(t.id)).map(value).filter((v) => v != null);
      const stat = compareArms(A, B, t, history);
      const diff = A.length && B.length ? +(mean(B) - mean(A)).toFixed(1) : null;
      let verdict = "À lancer", tone = "neutral";
      if (A.length || B.length) { verdict = `Trop tôt : A ${A.length}, B ${B.length}`; tone = "cobalt"; }
      if (A.length >= 2 && B.length >= 2) {
        const p = stat.own.p, sure = A.length >= 3 && B.length >= 3;
        const best = p >= 0.5 ? "B" : "A", c = Math.max(p, 1 - p);
        if (c >= SURE && sure) { verdict = `${best} très probablement meilleur`; tone = best === "B" ? "moss" : "signal"; }
        else if (c >= 0.75) { verdict = `${best} plutôt meilleur, fragile`; tone = "cobalt"; }
        else { verdict = "Indécis"; tone = "amber"; }
      }
      const warn = [];
      if (diff != null && stat.study) {
        if ((stat.own.p - 0.5) * (posteriorPrior(t.evidence).p - 0.5) < 0 && Math.abs(stat.own.p - 0.5) > 0.1) warn.push("Vos essais vont contre l'étude : fiez-vous plutôt au chiffre sans étude et continuez.");
        else if (Math.abs(stat.study.p - stat.own.p) >= 0.12) warn.push("L'étude pèse encore plus que vos essais.");
      }
      const tagged = rows.filter((r) => (r.o.arm || "").startsWith(t.id)), late = tagged.filter((r) => !r.o.armPlanned).length;
      if (late) warn.push(`${late} sortie${late > 1 ? "s classées" : " classée"} après coup : preuve plus faible qu'un tirage avant la sortie.`);
      // Ressenti et performance : lus à côté du critère principal, jamais fondus dans le verdict
      const side = (arm, get) => { const v = rows.filter((r) => r.o.arm === t.id + "-" + arm).map(get).filter((x) => x != null); return v.length ? { med: median(v), n: v.length } : null; };
      const extra = [["Ventre (0 à 5)", (r) => (r.o.giKnown ? r.o.gi : null)], ["Effort perçu (RPE 1 à 10)", (r) => r.o.rpe], ["Watts par battement, 30 à 90 min", (r) => r.o.eff]]
        .map(([label, get]) => ({ label, A: side("A", get), B: side("B", get) }));
      return { ...t, valuesA: A, valuesB: B, diff, verdict, tone, extra, stat, warn };
    });
  }

  /* ---------- 9. Questions : ce que la courbe ne peut pas dire seule ---------- */
  const EVENT_CHOICES = ["Petit-déjeuner", "Repas", "Fruit", "Café + sirop", "Collation récup", "Boisson ou gel", "Chaleur ou stress", "inconnu"];
  function buildQuestions(rows, excursions, nights, state, limit = 4) {
    const seen = state.answered || {};
    const fmt = (ts) => new Date(ts).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const q = [], eq = goalOf(state) === "equilibre";
    for (const r of rows) {
      if (!r.a || r.o.carbsGH != null) continue;
      const easy = ["courte", "longue"].includes(r.o.cls);
      q.push({ id: "fuel_" + r.o.id, ts: r.o.start, kind: "fuel", ref: r.o.id, w: 120, text: `${fmt(r.o.start)}, sortie de ${(r.o.durMin / 60).toFixed(1).replace(".", ",")} h : combien de glucides par heure ?`, choices: eq ? ["0", "30", "45", "60", "75", "90"] : easy ? ["45", "60", "70", "80", "90", "100", "110"] : ["70", "90", "100", "110", "120", "130", "150"] });
    }
    for (const r of rows) {
      for (const [lab, l, base] of [["au départ", r.a?.startLow, r.o.start], ["en régime", r.a?.regimeLow, r.o.start], ["après l'arrivée", r.a?.postLow, r.o.end]]) {
        if (l && l.g < 65) q.push({ id: `low_${r.o.id}_${lab}`, ts: base + l.min * MIN, kind: "low", w: 100, text: `${fmt(base + l.min * MIN)}, ${l.g} mg/dL ${lab} : qu'avez-vous ressenti ?`, choices: ["Rien", "Faim", "Coup de mou", "Tremblements ou sueurs"] });
      }
    }
    for (const n of nights) if (n.below70 >= 15) q.push({ id: "night_" + n.date, ts: new Date(n.date + "T03:00:00").getTime(), kind: "night", w: 110, text: `Nuit du ${new Date(n.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}, ${n.below70} % du temps sous 70 : qu'est-ce qui la distinguait ?`, choices: ["Dîner léger", "Alcool", "Dormi sur le capteur", "Réveil avec faim", "Rien de spécial"] });
    if (eq) {
      const usable = nights.filter((n) => !n.warmup), mid = median(usable.map((n) => n.mean));
      if (usable.length >= 4) for (const n of usable) if (n.mean >= mid + 10) q.push({ id: "high_" + n.date, ts: new Date(n.date + "T03:00:00").getTime(), kind: "night", w: 105, text: `Nuit du ${new Date(n.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}, moyenne ${n.mean} contre ${r0(mid)} d'habitude : qu'est-ce qui la distinguait ?`, choices: ["Dîner tardif", "Beaucoup de féculents", "Dessert ou sucré", "Alcool", "Stress ou mauvais sommeil", "Rien de spécial"] });
    }
    for (const e of excursions) if (e.ctx !== "sortie" && (!e.tag || seen[e.id]) && !e.meal && e.amp >= 45) q.push({ id: e.id, ts: e.ts, kind: "event", w: 20 + Math.min(60, e.amp / 2), text: `${fmt(e.ts)}, montée de ${e.amp} mg/dL (${e.ctx}) : c'était quoi ?`, choices: EVENT_CHOICES });
    // Au jour le jour : au-delà d'hier, le souvenir ne vaut plus une donnée. L'export garde toutes les questions.
    const y = new Date(); y.setHours(0, 0, 0, 0); y.setDate(y.getDate() - 1);
    const open = q.filter((x) => !seen[x.id] && x.ts >= y.getTime()).sort((a, b) => b.w - a.w);
    return { list: open.slice(0, limit), total: open.length, all: [...q].sort((a, b) => a.ts - b.ts) };
  }

  /* ---------- 10. Repères hors vélo, sans pesée ---------- */
  /* ---------- Rééquilibrage : tendance hors effort, par blocs de 7 jours ----------
     Exclut les sorties et l'heure qui suit, le premier jour du capteur et les creux de compression.
     Un jour compte à partir de 70 % de couverture ; un bloc, à partir de 4 jours. */
  function balance(points, outings, nights, weeks = 4) {
    const S = C();
    if (!points.length) return [];
    const bad = [
      ...outings.map((o) => [o.start, o.end + H]),
      ...S.detectArtefacts(points).map((e) => [e.from, e.to]),
      ...S.getSensors(points).map((s) => [s.start, s.warmupEnd])
    ];
    const key = (d) => S.toDateKey(d.getTime());
    const noon = new Date(points[points.length - 1].ts); noon.setHours(12, 0, 0, 0);
    const out = [];
    for (let w = 0; w < weeks; w++) {
      const vals = [], ns = [], sensors = new Set();
      let days = 0, from = null, to = null;
      for (let i = 0; i < 7; i++) {
        const d = new Date(noon); d.setDate(d.getDate() - w * 7 - i);
        const a = new Date(d); a.setHours(0, 0, 0, 0);
        const b = new Date(d); b.setHours(24, 0, 0, 0);
        const raw = S.slice(points, a.getTime(), b.getTime() - 1);
        const slots = new Map(); // moyenne par quart d'heure : 1 min et 15 min pèsent pareil
        for (const p of raw) {
          const q = Math.floor((p.ts - a.getTime()) / (15 * MIN));
          (slots.get(q) || slots.set(q, []).get(q)).push(p);
        }
        if (slots.size < 67) continue;
        const ok = [...slots.values()].map((ps) => ps.filter((p) => !bad.some(([x, y]) => p.ts >= x && p.ts < y))).filter((ps) => ps.length).map((ps) => mean(ps.map((p) => p.g)));
        if (ok.length < 32) continue;
        days++; vals.push(...ok);
        from = key(d); to = to || key(d);
        const s = S.sensorAt(points, d.getTime());
        if (s) sensors.add(s.sid);
        const n = nights.find((x) => x.date === key(d));
        if (n && !n.warmup) ns.push(n.mean);
      }
      if (days < 4) continue;
      out.push({ from, to, days, sensors: [...sensors], night: ns.length >= 3 ? r0(median(ns)) : null, mean: r0(mean(vals)), over140: Math.round((100 * vals.filter((v) => v > 140).length) / vals.length), below70: Math.round((100 * vals.filter((v) => v < 70).length) / vals.length) });
    }
    return out.reverse();
  }

  function offBikeGuides(rows, nights, plannedEvents, dateKey, style = {}) {
    const today = rows.filter((r) => r.o.date === dateKey);
    const kj = today.reduce((a, r) => a + r.o.kj, 0);
    const core = Math.max(0, ...today.map((r) => r.o.maxCore || 0));
    const d = new Date(dateKey + "T12:00:00"); d.setDate(d.getDate() + 1);
    const tomorrow = (plannedEvents || []).find((e) => e.date === C().toDateKey(d.getTime()));
    const night = nights.find((n) => n.date === dateKey);
    const g = [];
    const eq = style.goal === "equilibre";
    if (night && night.below70 >= 15) g.push({ t: "Nuit basse", d: "Petit-déjeuner glucidique complet et première heure de vélo en endurance. Si le capteur affiche encore moins de 70, contrôle au doigt avant de partir." });
    const bal = today.map((r) => r.bal).filter(Boolean);
    if (bal.length) {
      const left = bal.reduce((a, b) => a + b.left, 0), used = bal.reduce((a, b) => a + b.used, 0), taken = bal.reduce((a, b) => a + b.taken, 0);
      g.push({ t: "À recharger", d: left < 40 ? `Environ ${used} g consommés, ${taken} g pris en roulant : presque rien à rattraper, mangez comme un jour normal.` : `Environ ${used} g consommés, ${taken} g pris en roulant. Reste ${left} g, soit ${Math.round(left / 40)} poings de féculents en plus, à étaler jusqu'à demain midi.` });
    }
    if (kj >= 2400) g.push({ t: "Grosse journée", d: `Ce soir, 3 poings de féculents cuits au lieu de 2${core >= 39 ? " (sortie chaude : la nuit la plus basse a suivi ce profil)" : ""}, et une collation glucidique si le coucher est à plus de 3 h du dîner.` });
    else if (kj >= 1000) g.push({ t: "Journée moyenne", d: "2 poings de féculents par repas principal, une collation dans l'heure qui suit la sortie." });
    else if (eq) g.push({ t: "Si vous ne roulez pas", d: "1 à 2 poings de féculents par repas principal selon la faim, le reste en légumes et protéines. Ne pas les supprimer : la recharge après un bloc se fait aussi ces jours-là." });
    else g.push({ t: "Si vous ne roulez pas", d: "2 poings de féculents aux repas principaux, selon la faim : la recharge après un gros bloc se fait aussi ces jours-là. Fruits entiers plutôt que sirop." });
    if (tomorrow && (tomorrow.estimatedKj || 0) >= 2400) g.push({ t: "Demain, sortie longue", d: "Dîner riche en féculents et pauvre en fibres : riz, pommes de terre ou pain blanc plutôt que chou et légumineuses." });
    if (eq) {
      g.push({ t: "Ordre du repas", d: "Légumes et protéines d'abord, féculents et sucré à la fin." });
      g.push({ t: "Après le repas", d: "10 à 15 min de marche dans la demi-heure, surtout après le repas le plus riche en féculents." });
      g.push({ t: "Sucres rapides", d: "À garder pour le vélo : sirops, jus et boissons sucrées en roulant ou juste après, pas entre les repas." });
    }
    g.push({ t: "Avant de rouler", d: "Dernier repas au moins 2 h avant. Entre les deux, café sans sirop ; un sucre rapide seulement au moment de partir." });
    g.push({ t: "Protéines", d: "4 prises par jour, une paume chacune : skyr, œufs, soja, whey. L'une d'elles dans l'heure après la sortie." });
    if (style.pace === "étalé") g.push({ t: "Repas étalés", d: "Rien à changer : étaler réduit le pic. Commencer par la part protéines et légumes, finir par les féculents." });
    return g;
  }

  /* ---------- Vue d'ensemble mise en cache (recalcul seulement si les données changent) ---------- */
  let memo = null;
  function overview(state) {
    const key = [state.cgmPoints, state.cgmPoints.length, state.rev || 0];
    if (memo && memo.key.every((v, i) => v === key[i])) return memo.val;
    const outings = buildOutings(state);
    const nights = buildNights(state.cgmPoints, outings);
    const rows = outings.map((o) => {
      const a = analyzeOuting(o, state.cgmPoints);
      const nd = new Date(o.date + "T12:00:00"); nd.setDate(nd.getDate() + 1);
      const w = (state.wellness || {})[C().toDateKey(nd.getTime())] || {};
      const next = { hrv: w.hrv ?? null, grip: w.handgripG && w.handgripD ? +((w.handgripG + w.handgripD) / 2).toFixed(1) : null };
      return { o, a, bal: carbBalance(o), next, night: a ? nights.find((n) => n.date === a.nightKey) || null : null };
    });
    const excursions = findExcursions(state.cgmPoints, outings, state);
    const val = { outings, rows, nights, excursions, tags: tagStats(excursions), findings: adaptFindings(buildFindings(rows, nights, restControl(state.cgmPoints, outings)), goalOf(state), nights), tests: testResults(rows, goalOf(state)), ladder: fuelLadder(rows, targetFor(state, "longue"), goalOf(state) === "equilibre" ? 90 : Infinity), questions: buildQuestions(rows, excursions, nights, state) };
    memo = { key, val };
    return val;
  }

  return { compareArms, drawArm, applyPlan, overview, buildOutings, analyzeOuting, analyzeNight, buildNights, findPeaks, findExcursions, betaSummary, restControl, buildFindings, testResults, buildQuestions, offBikeGuides, fuelLadder, testsFor, goalOf, adaptFindings, balance, carbBalance, targetFor, evidence, CLASSES, TESTS, median, rideStart, rideElapsed };
})();
