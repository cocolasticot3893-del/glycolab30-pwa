/* ==========================================================================
   GLYCOLAB — VUES « COURBES », « RAVITO EN DIRECT » ET « TESTS TERRAIN »
   S'appuie sur js/engine-ride.js ; aucun calcul physiologique ici.
   ========================================================================== */

window.GlycoCurves = (function () {
  const MIN = 60000;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const hm = (ts) => new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const dm = (key) => key.slice(8) + "/" + key.slice(5, 7);
  const dur = (m) => `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}`;
  const sg = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + v);
  let api = null;
  let state = null;
  let liveTick = null;

  const DEFAULT_PRODUCTS = [
    { id: "p1", name: "Gorgées bidon", g: 10 },
    { id: "p2", name: "Barre de riz", g: 30 },
    { id: "p3", name: "Gel", g: 25 },
    { id: "p4", name: "Banane", g: 25 }
  ];

  const STRATEGY = [["courte", "Endurance courte"], ["longue", "Endurance longue"], ["tempo", "Tempo"], ["intense", "Intense"], ["max", "Effort max"]];

  /* ---------------- GRAPHIQUES ---------------- */
  function frame(W, H, pad, yMin, yMax, yTicks, xTicks, xOf) {
    const y = (g) => pad.t + (H - pad.t - pad.b) * (1 - (Math.max(yMin, Math.min(yMax, g)) - yMin) / (yMax - yMin));
    const grid = yTicks.map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--border)" stroke-width="0.8"/><text x="${pad.l - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end" class="ax">${v}</text>`).join("")
      + xTicks.map(([v, l]) => `<text x="${xOf(v).toFixed(1)}" y="${H - 9}" text-anchor="middle" class="ax">${l}</text>`).join("");
    return { y, grid };
  }

  function path(pts, x, y, gapMs = 12 * MIN) {
    let d = "", prev = null;
    for (const p of pts) {
      d += `${!prev || p.ts - prev.ts > gapMs ? "M" : "L"}${x(p).toFixed(1)},${y(p.g).toFixed(1)}`;
      prev = p;
    }
    return d;
  }

  let overlayMode = "rides";
  let selDay = null;
  const DAY_LIMIT = 30;
  const jour = (key) => new Date(key + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" });

  /* Appui n'importe où sur le graphique : la courbe la plus proche du doigt, à 25 unités près */
  function pickNearest(el, curves, onPick) {
    const svg = el.querySelector("svg");
    svg.style.cursor = "pointer";
    svg.addEventListener("click", (e) => {
      const m = svg.getScreenCTM();
      if (!m) return;
      const px = (e.clientX - m.e) / m.a, py = (e.clientY - m.f) / m.d;
      let best = null;
      for (const c of curves) for (const [x, y] of c.xy) {
        const d = Math.hypot(x - px, y - py);
        if (d <= 25 && (!best || d < best.d)) best = { d, id: c.id };
      }
      if (best) onPick(best.id);
    });
  }

  /* Journées entières superposées, à l'heure de l'horloge */
  function renderDays(el, pick) {
    const S = window.GlycoCGM;
    const byDay = new Map();
    for (const p of state.cgmPoints) {
      const k = S.toDateKey(p.ts);
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(p);
    }
    const keys = [...byDay.keys()].sort().slice(-DAY_LIMIT);
    if (!keys.length) { pick.textContent = ""; el.innerHTML = empty("Aucune mesure. Lisez Juggluco en direct ou importez son export « Flux »."); return; }
    if (!keys.includes(selDay)) selDay = keys[keys.length - 1];
    const days = keys.map((k) => ({ key: k, pts: S.smooth([...byDay.get(k)].sort((a, b) => a.ts - b.ts), 5) }));
    const all = days.flatMap((d) => d.pts.map((p) => p.g));
    const top = Math.max(230, Math.ceil(all.reduce((a, b) => Math.max(a, b), 0) / 10) * 10);
    const bot = Math.min(50, Math.floor(all.reduce((a, b) => Math.min(a, b), 999) / 10) * 10);
    /* La journée tient entière sur un téléphone : pas de défilement latéral */
    const W = Math.max(320, Math.min(860, el.clientWidth || 860)), H = 300, pad = { l: 34, r: 12, t: 16, b: 28 };
    const minute = (ts) => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
    const X = (m) => pad.l + (m / 1440) * (W - pad.l - pad.r);
    const { y, grid } = frame(W, H, pad, bot, top, [70, 100, 140, 180, 220], (W < 560 ? [0, 6, 12, 18, 24] : [0, 3, 6, 9, 12, 15, 18, 21, 24]).map((h) => [h * 60, h + " h"]), X);
    const bins = {};
    const curves = days.map((d) => {
      for (const p of d.pts) { const b = Math.floor(minute(p.ts) / 15) * 15; ((bins[b] = bins[b] || {})[d.key] = bins[b][d.key] || []).push(p.g); }
      return { id: d.key, xy: d.pts.map((p) => [X(minute(p.ts)), y(p.g)]) };
    });
    const lines = days.map((d) => {
      const on = d.key === selDay;
      return { on, d: `<path d="${path(d.pts, (p) => X(minute(p.ts)), y)}" fill="none" stroke="${on ? "var(--signal)" : "var(--ink-faint)"}" stroke-width="${on ? 2.4 : 1}" opacity="${on ? 1 : 0.55}" stroke-linejoin="round" data-day="${d.key}"><title>${esc(jour(d.key))}</title></path>` };
    }).sort((a, b) => a.on - b.on);
    const need = Math.max(3, days.length * 0.4);
    const med = Object.keys(bins).map(Number).sort((a, b) => a - b)
      .filter((b) => Object.keys(bins[b]).length >= need)
      .map((b) => ({ ts: b * MIN, g: window.GlycoRide.median(Object.values(bins[b]).map((v) => v.reduce((s, g) => s + g, 0) / v.length)) }));
    const sd = days.find((d) => d.key === selDay);
    const g = sd.pts.map((p) => p.g);
    pick.textContent = `${jour(selDay)} : moyenne ${Math.round(g.reduce((s, v) => s + v, 0) / g.length)}, de ${Math.round(Math.min(...g))} à ${Math.round(Math.max(...g))} mg/dL`;
    el.innerHTML = `<div class="chart-wrap"><svg class="chart-svg" style="min-width:0" viewBox="0 0 ${W} ${H}" role="img" aria-label="Glycémie de chaque journée, de 0 h à 24 h">
      <rect x="${pad.l}" y="${y(140)}" width="${W - pad.l - pad.r}" height="${y(70) - y(140)}" fill="var(--moss-soft)" opacity="0.55"/>
      ${grid}${lines.map((l) => l.d).join("")}
      ${med.length ? `<path d="${path(med, (p) => X(p.ts / MIN + 7.5), y, 16 * MIN)}" fill="none" stroke="var(--ink)" stroke-width="3"/>` : ""}
    </svg></div>
    <div class="pill-group mt-8">${[...keys].reverse().map((k) => `<button type="button" class="pill-btn ${k === selDay ? "active" : ""}" data-pick-day="${k}" aria-pressed="${k === selDay}">${esc(jour(k))}</button>`).join("")}</div>
    <div class="chart-legend"><span class="legend-item"><span class="legend-swatch" style="background:var(--signal)"></span>Jour choisi</span><span class="legend-item"><span class="legend-swatch" style="background:var(--ink-faint)"></span>Autres jours</span>${med.length ? `<span class="legend-item"><span class="legend-swatch" style="background:var(--ink)"></span>Médiane</span>` : ""}<span>mg/dL, ${DAY_LIMIT} derniers jours au plus. Touchez une courbe pour voir sa date.</span></div>`;
    const choose = (k) => { selDay = k; renderDays(el, pick); };
    el.querySelectorAll("[data-pick-day]").forEach((b) => b.addEventListener("click", () => choose(b.dataset.pickDay)));
    pickNearest(el, curves, choose);
  }

  function renderTop(ov, selId) {
    const el = $("overlayChart"), pick = $("overlayPick");
    const days = overlayMode === "days";
    $("overlayTitle").textContent = days ? "JOURNÉES SUPERPOSÉES" : "TROIS PREMIÈRES HEURES, TOUTES SORTIES";
    document.querySelectorAll("[data-overlay]").forEach((b) => {
      const on = b.dataset.overlay === overlayMode;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", String(on));
      b.onclick = () => { overlayMode = b.dataset.overlay; renderTop(ov, selId); };
    });
    if (days) renderDays(el, pick);
    else renderOverlay(el, pick, ov, selId);
  }

  /* Toutes les sorties alignées sur le départ */
  function renderOverlay(el, pick, ov, selId) {
    pick.textContent = "";
    const rows = ov.rows.filter((r) => r.a);
    if (!rows.length) { el.innerHTML = empty("Aucune sortie couverte par le capteur. Importez le flux Juggluco puis synchronisez Intervals.icu."); return; }
    const W = 860, H = 280, pad = { l: 42, r: 14, t: 16, b: 28 }, from = -30, to = 180;
    const X = (m) => pad.l + ((m - from) / (to - from)) * (W - pad.l - pad.r);
    const { y, grid } = frame(W, H, pad, 50, 230, [70, 100, 140, 180, 220], [[0, "départ"], [30, "30 min"], [60, "1 h"], [90, "1 h 30"], [120, "2 h"], [180, "3 h"]], X);
    const S = window.GlycoCGM;
    const bins = {}, curves = [];
    const lines = rows.map((r) => {
      const pts = S.smooth(S.slice(state.cgmPoints, r.o.start - 30 * MIN, Math.min(r.o.end, r.o.start + 180 * MIN)), 2.5);
      for (const p of pts) { const b = Math.round((p.ts - r.o.start) / MIN / 5) * 5; (bins[b] = bins[b] || {})[r.o.id] = p.g; }
      curves.push({ id: r.o.id, xy: pts.map((p) => [X((p.ts - r.o.start) / MIN), y(p.g)]) });
      const on = r.o.id === selId;
      return { on, d: `<path d="${path(pts, (p) => X((p.ts - r.o.start) / MIN), y)}" fill="none" stroke="${on ? "var(--signal)" : "var(--ink-faint)"}" stroke-width="${on ? 2.6 : 1.1}" opacity="${on ? 1 : 0.6}" data-outing="${esc(r.o.id)}"><title>${esc(dm(r.o.date))} ${hm(r.o.start)} · ${dur(r.o.durMin)}</title></path>` };
    }).sort((a, b) => a.on - b.on);
    const med = Object.keys(bins).map(Number).sort((a, b) => a - b)
      .filter((b) => Object.keys(bins[b]).length >= Math.max(3, rows.length * 0.4))
      .map((b) => ({ ts: b * MIN, g: window.GlycoRide.median(Object.values(bins[b])) }));
    el.innerHTML = `<div class="chart-wrap"><svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Glycémie de chaque sortie, alignée sur l'heure de départ">
      <rect x="${pad.l}" y="${y(140)}" width="${W - pad.l - pad.r}" height="${y(70) - y(140)}" fill="var(--moss-soft)" opacity="0.55"/>
      ${grid}<line x1="${X(0)}" x2="${X(0)}" y1="${pad.t}" y2="${H - pad.b}" stroke="var(--ink)" stroke-width="1"/>
      ${lines.map((l) => l.d).join("")}
      <path d="${path(med, (p) => X(p.ts / MIN), y)}" fill="none" stroke="var(--ink)" stroke-width="3"/>
    </svg></div>
    <div class="chart-legend"><span class="legend-item"><span class="legend-swatch" style="background:var(--ink)"></span>Médiane des sorties</span><span class="legend-item"><span class="legend-swatch" style="background:var(--signal)"></span>Sortie choisie</span><span class="legend-item"><span class="legend-swatch" style="background:var(--ink-faint)"></span>Autres sorties</span><span>mg/dL, zone verte 70 à 140</span></div>`;
    const chosen = rows.find((r) => r.o.id === selId);
    if (chosen) pick.textContent = `${jour(chosen.o.date)} ${hm(chosen.o.start)} · ${dur(chosen.o.durMin)}`;
    pickNearest(el, curves, select);
  }

  /* Une sortie : avant, pendant, après */
  function renderOne(el, r) {
    if (!r || !r.a) { el.innerHTML = empty("Choisissez une sortie dans le tableau."); return; }
    const o = r.o, a = r.a, S = window.GlycoCGM;
    const W = 860, H = 300, pad = { l: 42, r: 40, t: 20, b: 28 };
    const t0 = o.start - 90 * MIN, t1 = Math.min(o.end + 150 * MIN, o.nextStart || Infinity);
    const raw = S.slice(state.cgmPoints, t0, t1), pts = S.smooth(raw, 1.5);
    const top = Math.max(180, ...pts.map((p) => p.g)) + 10, bot = Math.min(60, ...pts.map((p) => p.g)) - 5;
    const X = (ts) => pad.l + ((ts - t0) / (t1 - t0)) * (W - pad.l - pad.r);
    const step = o.durMin > 240 ? 60 : 30, xt = [];
    for (let m = 0; m <= o.durMin; m += step) xt.push([o.start + m * MIN, m ? dur(m) : "départ"]);
    const { y, grid } = frame(W, H, pad, bot, top, [70, 100, 140, 180, 220].filter((v) => v < top && v > bot), xt, X);
    // Puissance moyennée
    const base = H - pad.b, wMax = 420;
    const watts = o.parts.flatMap((p) => (p.stream || []).filter((s) => s.watts != null && s.ts));
    const area = watts.length > 2 ? `<path d="M${X(watts[0].ts).toFixed(1)},${base} ${watts.map((s) => `L${X(s.ts).toFixed(1)},${(base - (Math.min(wMax, s.watts) / wMax) * 90).toFixed(1)}`).join(" ")} L${X(watts[watts.length - 1].ts).toFixed(1)},${base}Z" fill="var(--cobalt)" opacity="0.18"/>` : "";
    const marks = o.intakes.map((f) => `<line x1="${X(f.ts).toFixed(1)}" x2="${X(f.ts).toFixed(1)}" y1="${base}" y2="${base - 14}" stroke="var(--moss)" stroke-width="3"><title>${hm(f.ts)} ${esc(f.name)} ${f.g} g</title></line>`).join("");
    const arts = a.artefacts.map((e) => `<rect x="${X(e.from).toFixed(1)}" width="${Math.max(3, X(e.to) - X(e.from)).toFixed(1)}" y="${pad.t}" height="${base - pad.t}" fill="var(--amber)" opacity="0.16"><title>Signal suspect</title></rect>`).join("");
    const dot = (ts, g, label, below) => `<circle cx="${X(ts).toFixed(1)}" cy="${y(g).toFixed(1)}" r="4.5" fill="var(--signal)" stroke="var(--surface)" stroke-width="2"/><text x="${X(ts).toFixed(1)}" y="${(y(g) + (below ? 17 : -10)).toFixed(1)}" text-anchor="middle" class="lb">${label}</text>`;
    const dots = [];
    if (a.startPeak && a.startPeak.delta >= 15) dots.push(dot(o.start + a.startPeak.min * MIN, a.startPeak.g, a.startPeak.g, false));
    if (a.startLow && a.startLow.g < 75) dots.push(dot(o.start + a.startLow.min * MIN, a.startLow.g, a.startLow.g, true));
    if (a.regimeLow && a.regimeLow.g < 80) dots.push(dot(o.start + a.regimeLow.min * MIN, a.regimeLow.g, a.regimeLow.g, true));
    if (a.postLow && a.postLow.g < 80) dots.push(dot(o.end + a.postLow.min * MIN, a.postLow.g, a.postLow.g, true));
    el.innerHTML = `<div class="chart-wrap"><svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Glycémie avant, pendant et après la sortie">
      <rect x="${X(o.start).toFixed(1)}" width="${(X(o.end) - X(o.start)).toFixed(1)}" y="${pad.t}" height="${base - pad.t}" fill="var(--cobalt-soft)"/>
      ${grid}<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(70)}" y2="${y(70)}" stroke="var(--signal)" stroke-width="1" stroke-dasharray="4 4"/>
      ${area}${arts}${marks}
      <path d="${path(pts, (p) => X(p.ts), y)}" fill="none" stroke="var(--ink)" stroke-width="2.2" stroke-linejoin="round"/>${dots.join("")}
      <text x="${(X(o.start) + 5).toFixed(1)}" y="${pad.t + 11}" class="ax">${esc(dm(o.date))} · ${hm(o.start)} à ${hm(o.end)}${o.estimatedStart ? " · départ estimé" : ""}</text>
    </svg></div>
    <div class="chart-legend"><span class="legend-item"><span class="legend-swatch" style="background:var(--ink)"></span>Glycémie (mg/dL)</span><span class="legend-item"><span class="legend-swatch" style="background:var(--cobalt)"></span>Puissance</span><span class="legend-item"><span class="legend-swatch" style="background:var(--moss)"></span>Prise notée</span><span class="legend-item"><span class="legend-swatch" style="background:var(--amber)"></span>Signal suspect</span></div>`;
  }

  function renderNights(el, nights) {
    if (!nights.length) { el.innerHTML = empty("Aucune nuit complète."); return; }
    const W = 860, H = 210, pad = { l: 42, r: 14, t: 14, b: 44 };
    const bw = (W - pad.l - pad.r) / nights.length;
    const X = (i) => pad.l + bw * (i + 0.5);
    const { y, grid } = frame(W, H, pad, 40, 130, [55, 70, 90, 110], [], X);
    el.innerHTML = `<div class="chart-wrap"><svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Glycémie de chaque nuit de 0h à 6h">
      ${grid}<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(70)}" y2="${y(70)}" stroke="var(--signal)" stroke-width="1" stroke-dasharray="4 4"/>
      ${nights.map((n, i) => { const c = n.below70 >= 15 ? "var(--signal)" : n.warmup ? "var(--ink-faint)" : "var(--ink)"; return `<g><title>${dm(n.date)} : moyenne ${n.mean}, de ${n.min} à ${n.max} mg/dL ; ${n.below70} % sous 70 ; ${n.artefactMin} min écartées</title>
        <line x1="${X(i)}" x2="${X(i)}" y1="${y(n.max)}" y2="${y(n.min)}" stroke="${c}" stroke-width="6" opacity="0.3"/><circle cx="${X(i)}" cy="${y(n.mean)}" r="5" fill="${c}"/>
        <text x="${X(i)}" y="${y(n.max) - 7}" text-anchor="middle" class="lb">${n.mean}</text>
        <text x="${X(i)}" y="${H - 27}" text-anchor="middle" class="ax">${dm(n.date)}</text><text x="${X(i)}" y="${H - 12}" text-anchor="middle" class="ax">${n.prevKj ? n.prevKj + " kJ" : "repos"}</text></g>`; }).join("")}
    </svg></div><div class="chart-legend"><span>Point : moyenne 0h-6h. Barre : minimum à maximum, creux de compression écartés. En bas : travail de la veille. Gris : capteur posé depuis moins de 24 h.</span></div>`;
  }

  const empty = (t) => `<div class="card-recessed" style="padding:22px;text-align:center;color:var(--ink-muted)">${esc(t)}</div>`;

  /* ---------------- CINQ INDICES ---------------- */
  function indices(idx, weak) {
    return `<div class="ix-row">${Object.entries(idx).map(([k, v]) => `<div class="ix ${k === weak ? "weak" : ""}"><span>${esc(k)}</span><div class="ix-bar"><i style="width:${v}%"></i></div><b>${v}</b></div>`).join("")}</div>`;
  }

  function findingCard(f) {
    const s = f.stat;
    return `<article class="finding">
      <div class="flex-between"><h3>${esc(f.title)}</h3>${s ? `<span class="prob" title="Intervalle à 80 % : ${s.lo} à ${s.hi} %"><b>${s.p} %</b> ${esc(f.statLabel)}</span>` : ""}</div>
      <p>${esc(f.fact)}</p>
      ${s ? `<p class="text-xs text-muted">Observé ${s.k} fois sur ${s.n}. Intervalle à 80 % : ${s.lo} à ${s.hi} %.</p>` : ""}
      ${indices(f.idx, f.weak)}
      <p class="text-xs"><b>Maillon faible, ${esc(f.weak)}.</b> ${esc(f.weakText)}</p>
      <p class="todo"><b>À essayer.</b> ${esc(f.action)}${f.test ? ` <button class="btn btn-sm" data-goto-test="${f.test}">Test ${f.test}</button>` : ""}</p>
      <p class="text-xs text-muted"><b>Pas prouvé.</b> ${esc(f.unknown)}</p>
    </article>`;
  }

  /* ---------------- ONGLET COURBES ---------------- */
  function select(id) { state.selectedOutingId = id; api.save(false); renderCurves(); }

  function renderCurves() {
    renderExport();
    const ov = window.GlycoRide.overview(state);
    const rows = ov.rows.filter((r) => r.a);
    const sel = rows.find((r) => r.o.id === state.selectedOutingId) || rows[rows.length - 1] || null;
    const last = state.cgmPoints[state.cgmPoints.length - 1];
    const sensors = window.GlycoCGM.getSensors(state.cgmPoints);
    const cur = sensors[sensors.length - 1];
    $("curvesSub").textContent = last
      ? `${rows.length} sortie${rows.length > 1 ? "s" : ""} et ${ov.nights.length} nuits couvertes. Dernière mesure : ${new Date(last.ts).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.${cur ? ` Capteur ${cur.index}, posé le ${new Date(cur.start).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}, fin nominale le ${new Date(cur.nominalEnd).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}.` : ""}`
      : "Aucune mesure. Lisez Juggluco en direct ou importez son export « Flux ».";

    // Questions
    const q = ov.questions;
    $("questionsCard").classList.toggle("hidden", !q.total);
    $("questionsCount").textContent = `${q.total} en attente`;
    $("questionsList").innerHTML = q.list.map((x) => `<div class="q-item" data-q="${esc(x.id)}" data-kind="${x.kind}" data-ref="${esc(x.ref || "")}"><div>${esc(x.text)}</div><div class="pill-group mt-8">${x.choices.map((c) => `<button type="button" class="pill-btn" data-ans="${esc(c)}">${esc(c === "inconnu" ? "Je ne sais plus" : c)}</button>`).join("")}<button type="button" class="btn btn-sm btn-ghost" data-ans="">Passer</button></div></div>`).join("");
    $("questionsList").querySelectorAll("[data-ans]").forEach((b) => b.addEventListener("click", () => answer(b.closest("[data-q]").dataset, b.dataset.ans)));

    // Constats
    $("findingsList").innerHTML = ov.findings.length ? ov.findings.map(findingCard).join("") : empty("Il faut au moins deux sorties couvertes par le capteur pour établir un constat.");
    $("findingsList").querySelectorAll("[data-goto-test]").forEach((b) => b.addEventListener("click", () => { api.switchTab("tests"); $("test-" + b.dataset.gotoTest)?.scrollIntoView({ block: "center" }); }));

    renderTop(ov, sel?.o.id);
    renderOne($("outingChart"), sel);
    renderNights($("nightsChart"), ov.nights);
    renderBalance(ov);

    // Tableau
    const opts = (arm) => `<option value="">—</option>` + window.GlycoRide.TESTS.filter((t) => window.GlycoRide.testsFor(window.GlycoRide.goalOf(state)).includes(t) || (arm || "").startsWith(t.id)).map((t) => ["A", "B"].map((x) => { const v = t.id + "-" + x; return `<option value="${v}" ${v === arm ? "selected" : ""}>${t.id} bras ${x}</option>`; }).join("")).join("");
    $("outingsTable").querySelector("tbody").innerHTML = [...rows].reverse().map((r) => {
      const { o, a } = r;
      return `<tr class="${o.id === sel?.o.id ? "sel" : ""}">
        <td><button class="linklike" data-pick="${esc(o.id)}">${dm(o.date)} ${hm(o.start)}</button></td>
        <td class="mono">${dur(o.durMin)} · ${o.kj || "—"} kJ<div class="text-xs text-muted">${window.GlycoRide.CLASSES[o.cls].label}${o.hardMin ? `, ${o.hardMin} min dures` : ""}</div></td>
        <td><button class="linklike" data-gh="${esc(o.id)}">${o.carbsGH != null ? o.carbsGH + " g/h" : "à saisir"}</button>${o.fuelSource ? `<div class="text-xs text-muted">${esc(o.fuelSource)}</div>` : ""}</td>
        <td><select data-gi="${esc(o.id)}" aria-label="Gêne digestive de 0 à 5">${["", 0, 1, 2, 3, 4, 5].map((v) => `<option value="${v}" ${(v === "" ? !o.giKnown : o.giKnown && o.gi === v) ? "selected" : ""}>${v === "" ? "—" : v}</option>`).join("")}</select></td>
        <td><select data-rpe="${esc(o.id)}" aria-label="Effort perçu de 1 à 10">${["", 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `<option value="${v}" ${(v === "" ? o.rpe == null : o.rpe === v) ? "selected" : ""}>${v === "" ? "—" : v}</option>`).join("")}</select></td>
        <td class="mono">${o.eff ?? "—"}</td>
        <td class="mono">${r.bal ? `${r.bal.left} g <span class="text-muted">sur ${r.bal.used}</span>` : "—"}</td>
        <td class="mono">${a.startPeak ? `${sg(a.startPeak.delta)} à ${a.startPeak.min} min` : "—"}</td>
        <td class="mono">${a.startLow?.g ?? "—"}</td>
        <td class="mono">${a.regimeMean ?? "—"} <span class="text-muted">CV ${a.regimeCV ?? "—"} %</span></td>
        <td class="mono">${sg(a.drift)}</td>
        <td class="mono">${a.postLow?.g ?? "—"}</td>
        <td class="mono">${r.night ? r.night.mean : "—"}</td>
        <td class="mono">${r.next.hrv ?? "—"} / ${r.next.grip ?? "—"}</td>
        <td><select data-arm="${esc(o.id)}" aria-label="Bras du test">${opts(o.arm)}</select></td></tr>`;
    }).join("") || `<tr><td colspan="15" class="text-muted">Aucune sortie couverte par le capteur.</td></tr>`;
    $("outingsTable").querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", () => select(b.dataset.pick)));
    $("outingsTable").querySelectorAll("[data-gh]").forEach((b) => b.addEventListener("click", () => {
      const v = prompt("Glucides pris pendant cette sortie, en g par heure :", rows.find((r) => r.o.id === b.dataset.gh)?.o.carbsGH ?? "");
      if (v == null || v.trim() === "") return;
      setGH(b.dataset.gh, Number(v.replace(",", ".")), "saisi");
    }));
    $("outingsTable").querySelectorAll("[data-arm]").forEach((s) => s.addEventListener("change", () => {
      const ride = state.rides.find((r) => r.id === s.dataset.arm);
      if (ride) { ride.testArm = s.value; ride.armPlanned = false; ride.notedAt = Date.now(); api.save(); api.rerender(); }
    }));
    $("outingsTable").querySelectorAll("[data-rpe]").forEach((s) => s.addEventListener("change", () => {
      const ride = state.rides.find((r) => r.id === s.dataset.rpe);
      if (ride) { ride.rpe = s.value === "" ? null : Number(s.value); ride.notedAt = Date.now(); api.save(); api.rerender(); }
    }));
    $("outingsTable").querySelectorAll("[data-gi]").forEach((s) => s.addEventListener("change", () => {
      const ride = state.rides.find((r) => r.id === s.dataset.gi);
      if (ride) { ride.giScore = s.value === "" ? null : Number(s.value); ride.notedAt = Date.now(); api.save(); api.rerender(); }
    }));

    // Réponses par type
    $("tagStats").innerHTML = ov.tags.length
      ? `<table class="data-table"><thead><tr><th>Origine</th><th>Fois</th><th>Hausse médiane</th><th>Retour au niveau de départ</th><th>Creux sous 75 ensuite</th></tr></thead><tbody>${ov.tags.map((t) => `<tr><td>${esc(t.tag)}</td><td class="mono">${t.n}</td><td class="mono">+${t.amp} mg/dL</td><td class="mono">${t.back != null ? t.back + " min après le pic" : "plus de 2 h"}</td><td class="mono">${t.dips}</td></tr>`).join("")}</tbody></table>`
      : `<p class="text-xs text-muted">Répondez à quelques questions ci-dessus : chaque pic identifié alimente ce tableau, sans rien peser.</p>`;
  }

  function setGH(outingId, gh, source) {
    if (!Number.isFinite(gh) || gh < 0 || gh > 200) { api.toast("Valeur attendue entre 0 et 200 g/h.", "amber"); return; }
    const ride = state.rides.find((r) => r.id === outingId);
    if (!ride) return;
    ride.carbsGH = Math.round(gh);
    ride.carbsSource = source;
    ride.notedAt = Date.now();
    ride.totalCarbsG = Math.round((ride.carbsGH * (ride.elapsedMin || ride.durationMin)) / 60);
    api.save(); api.rerender();
  }

  function answer(d, value) {
    state.answered = state.answered || {};
    state.answered[d.q] = value || "passé";
    state.prefsAt = Date.now();
    if (d.kind === "event" && value) { state.eventTags = state.eventTags || {}; state.eventTags[d.q] = value; }
    if (d.kind === "fuel" && value) {
      setGH(d.ref, Number(value), "déclaré");
      return;
    }
    api.save(); api.rerender();
  }

  /* ---------------- STYLE D'ALIMENTATION ---------------- */
  const STYLE_Q = [
    { id: "pace", label: "Vos repas", c: ["en bloc", "étalé"] },
    { id: "coffee", label: "Café dans la journée", c: ["sans sucre", "sucré ou sirop", "pas de café"] },
    { id: "snack", label: "Entre les repas", c: ["rien", "fruits", "oléagineux", "sucré"] },
    { id: "last", label: "Dernier repas avant de rouler", c: ["plus de 3 h", "2 à 3 h", "1 à 2 h", "moins de 1 h"] },
    { id: "dinner", label: "Dîner par rapport au déjeuner", c: ["plus léger", "équivalent", "plus copieux"] },
    { id: "volume", label: "Quantités décidées par", c: ["la faim", "l'habitude", "un plan"] },
    { id: "drinks", goal: "equilibre", label: "Boissons sucrées ou jus hors vélo", c: ["jamais", "parfois", "chaque jour"] },
    { id: "starch", goal: "equilibre", label: "Féculents au dîner", c: ["peu", "une portion", "deux ou plus"] },
    { id: "walk", goal: "equilibre", label: "Après le repas principal", c: ["assis", "debout ou actif", "marche"] }
  ];
  function renderStyle() {
    const st = state.style || {};
    $("styleQuestions").innerHTML = STYLE_Q.filter((q) => !q.goal || q.goal === window.GlycoRide.goalOf(state)).map((q) => `<div class="field"><label>${esc(q.label)}</label><div class="pill-group">${q.c.map((c) => `<button type="button" class="pill-btn ${st[q.id] === c ? "active" : ""}" data-style="${q.id}" data-v="${esc(c)}">${esc(c)}</button>`).join("")}</div></div>`).join("");
    $("styleQuestions").querySelectorAll("[data-style]").forEach((b) => b.addEventListener("click", () => {
      state.style = { ...(state.style || {}), [b.dataset.style]: b.dataset.v };
      state.prefsAt = Date.now();
      api.save(); api.rerender();
    }));
  }

  /* ---------------- RÉÉQUILIBRAGE ---------------- */
  function renderBalance(ov) {
    const on = (state.style || {}).goal === "equilibre";
    $("balanceCard").hidden = !on;
    if (!on) return;
    const w = window.GlycoRide.balance(state.cgmPoints, ov.outings, ov.nights);
    const last = w[w.length - 1], prev = w[w.length - 2];
    const day = (k) => k.slice(8) + "/" + k.slice(5, 7);
    let verdict = "Il faut au moins 4 jours complets de capteur pour un premier repère.";
    if (last && !prev) verdict = "Premier repère posé. La comparaison viendra avec le bloc de 7 jours suivant.";
    if (last && prev) {
      const d = last.mean - prev.mean;
      const same = last.sensors.length === 1 && prev.sensors.length === 1 && last.sensors[0] === prev.sensors[0];
      verdict = `Moyenne hors effort : ${d > 0 ? "+" : ""}${d} mg/dL par rapport au bloc précédent. ` + (same ? (Math.abs(d) < 5 ? "Écart trop petit pour conclure." : "Même capteur : la comparaison est directe, mais deux semaines ne suffisent pas à désigner la cause.") : "Capteurs différents : l'écart peut venir du capteur, pas de l'alimentation.");
    }
    $("balanceBox").innerHTML = (w.length ? `<div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Bloc</th><th>Jours</th><th>Nuit</th><th>Moyenne</th><th>Plus de 140</th><th>Moins de 70</th></tr></thead><tbody>${w.map((x) => `<tr><td>${day(x.from)} au ${day(x.to)}</td><td>${x.days}</td><td>${x.night ?? "—"}</td><td>${x.mean}</td><td>${x.over140} %</td><td>${x.below70} %</td></tr>`).join("")}</tbody></table></div>` : "") + `<p class="text-sm mt-8">${esc(verdict)}</p>`;
  }

  function renderGuides(el, dateKey) {
    const ov = window.GlycoRide.overview(state);
    el.innerHTML = window.GlycoRide.offBikeGuides(ov.rows, ov.nights, state.plannedEvents, dateKey, state.style || {})
      .map((g) => `<div class="guide"><b>${esc(g.t)}</b><span>${esc(g.d)}</span></div>`).join("");
  }

  /* ---------------- RAVITO EN DIRECT ---------------- */
  function renderFuel() {
    const prods = state.products && state.products.length ? state.products : DEFAULT_PRODUCTS;
    const live = state.live || null;
    const now = Date.now();
    const log = (state.fuelLog || []).filter((f) => (live ? f.ts >= live.start - 10 * MIN : f.ts > now - 12 * 60 * MIN)).sort((a, b) => b.ts - a.ts);
    const carbs = log.filter((f) => f.g > 0);
    const total = carbs.reduce((a, f) => a + f.g, 0);
    const elapsed = live ? (now - live.start) / MIN : 0;
    const lastHour = carbs.filter((f) => f.ts > now - 60 * MIN).reduce((a, f) => a + f.g, 0);
    const since = carbs.length ? Math.round((now - carbs[0].ts) / MIN) : null;
    const S = window.GlycoFuel.strategyOf(state.strategy);
    const target = Number(state.liveTarget) || S.longue;
    $("fuelClasses").innerHTML = STRATEGY.map(([k, l]) => `<button type="button" class="pill-btn ${target === S[k] ? "active" : ""}" data-cls="${k}">${esc(l)} ${S[k]}</button>`).join("");
    $("fuelClasses").querySelectorAll("[data-cls]").forEach((b) => b.addEventListener("click", () => { state.liveTarget = S[b.dataset.cls]; api.save(); renderFuel(); }));
    const due = live ? Math.round((target * elapsed) / 60) - total : null;

    $("fuelStatus").innerHTML = live
      ? `<div class="grid grid-4"><div><span class="card-label">Sortie</span><div class="kpi-value">${dur(elapsed)}</div></div><div><span class="card-label">Total</span><div class="kpi-value">${total}<span class="kpi-unit">g</span></div></div><div><span class="card-label">Dernière heure</span><div class="kpi-value">${lastHour}<span class="kpi-unit">g</span></div></div><div><span class="card-label">Dernière prise</span><div class="kpi-value">${since ?? "—"}<span class="kpi-unit">min</span></div></div></div><p class="text-sm mt-8">${due > 12 ? `Retard de ${due} g sur ${target} g/h : rattraper en deux ou trois petites prises, pas d'un coup.` : due < -15 ? `Avance de ${-due} g sur ${target} g/h.` : `Au rythme de ${target} g/h.`}</p>`
      : `<p class="text-sm text-muted">Touchez « Je pars » au départ, puis un bouton à chaque prise. L'heure exacte suffit à relier chaque pic à ce que vous avez mangé.</p>`;
    $("fuelStartBtn").textContent = live ? "Terminer la sortie" : "Je pars";
    $("fuelTarget").value = target;
    $("fuelButtons").innerHTML = prods.map((p) => `<button type="button" class="fuel-btn" data-prod="${esc(p.id)}"><b>${esc(p.name)}</b><span>${p.g} g</span></button>`).join("")
      + ["Ventre gêné", "Coup de mou"].map((t) => `<button type="button" class="fuel-btn mark" data-mark="${t}"><b>${t}</b><span>repère</span></button>`).join("");
    $("fuelButtons").querySelectorAll("[data-prod]").forEach((b) => b.addEventListener("click", () => {
      const p = prods.find((x) => x.id === b.dataset.prod);
      addFuel({ g: p.g, name: p.name });
    }));
    $("fuelButtons").querySelectorAll("[data-mark]").forEach((b) => b.addEventListener("click", () => addFuel({ g: 0, name: b.dataset.mark })));
    $("fuelLogList").innerHTML = log.length ? log.slice(0, 30).map((f) => `<div class="fuel-row"><span class="mono">${hm(f.ts)}</span><span>${esc(f.name)}</span><span class="mono">${f.g ? f.g + " g" : ""}</span><button class="btn-icon" data-del-fuel="${esc(f.id)}" aria-label="Supprimer">✕</button></div>`).join("") : "";
    $("fuelLogList").querySelectorAll("[data-del-fuel]").forEach((b) => b.addEventListener("click", () => {
      state.fuelLog = state.fuelLog.filter((f) => f.id !== b.dataset.delFuel);
      state.fuelDeleted = [...(state.fuelDeleted || []), b.dataset.delFuel].slice(-500); // la liaison ne doit pas la faire revenir
      api.save(); api.rerender();
    }));
    $("productsEdit").value = prods.map((p) => `${p.name} = ${p.g}`).join("\n");
    clearInterval(liveTick);
    if (live) liveTick = setInterval(() => { if ($("tab-velo").classList.contains("active") && document.activeElement?.id !== "productsEdit" && document.activeElement?.id !== "fuelTarget") renderFuel(); }, 30000);
  }

  function addFuel({ g, name, ts = Date.now() }) {
    state.fuelLog = [...(state.fuelLog || []), { id: "f" + ts + Math.random().toString(36).slice(2, 6), ts, g, name }];
    api.save();
    if (navigator.vibrate) navigator.vibrate(30);
    api.toast(`${name}${g ? ` ${g} g` : ""} noté à ${hm(ts)}.`, "moss");
    renderFuel();
  }

  function bindFuel() {
    $("fuelStartBtn").addEventListener("click", () => {
      state.live = state.live ? null : { start: Date.now() };
      api.save(); renderFuel();
    });
    $("fuelTarget").addEventListener("change", (e) => { state.liveTarget = Math.max(0, Math.min(150, Number(e.target.value) || 0)); api.save(); renderFuel(); });
    $("fuelLateBtn").addEventListener("click", () => {
      const d = $("fuelLateDate").value, t = $("fuelLateTime").value, g = Number($("fuelLateG").value), every = Number($("fuelLateEvery").value) || 0, until = $("fuelLateUntil").value;
      if (!d || !t || !(g > 0)) { api.toast("Date, heure et grammes sont nécessaires.", "amber"); return; }
      const name = $("fuelLateName").value.trim() || "Prise";
      const first = new Date(`${d}T${t}:00`).getTime();
      const last = every && until ? new Date(`${d}T${until}:00`).getTime() : first;
      const add = [];
      for (let ts = first; ts <= last && add.length < 100; ts += Math.max(5, every || 1e6) * MIN) add.push({ id: "f" + ts + Math.random().toString(36).slice(2, 6), ts, g, name });
      state.fuelLog = [...(state.fuelLog || []), ...add];
      api.save(); api.rerender();
      api.toast(`${add.length} prise${add.length > 1 ? "s" : ""} ajoutée${add.length > 1 ? "s" : ""}.`, "moss");
    });
    $("productsSaveBtn").addEventListener("click", () => {
      const list = $("productsEdit").value.split("\n").map((l, i) => {
        const m = l.match(/^(.+?)\s*[=:]\s*(\d+(?:[.,]\d+)?)/);
        return m ? { id: "p" + (i + 1), name: m[1].trim().slice(0, 24), g: Math.round(Number(m[2].replace(",", "."))) } : null;
      }).filter(Boolean);
      if (!list.length) { api.toast("Une ligne par produit, par exemple : Barre de riz = 30", "amber"); return; }
      state.products = list; state.prefsAt = Date.now(); api.save(); renderFuel(); api.toast("Boutons mis à jour.", "moss");
    });
  }

  /* ---------------- DÉBITS PAR SÉANCE ---------------- */
  function renderStrategy(el, onChange) {
    const S = window.GlycoFuel.strategyOf(state.strategy);
    if (el.contains(document.activeElement)) return;
    el.innerHTML = STRATEGY.map(([k, l]) => `<div class="field"><label for="st-${k}">${esc(l)}</label><input type="number" id="st-${k}" data-st="${k}" min="0" max="150" step="5" value="${S[k]}" /></div>`).join("");
    el.querySelectorAll("[data-st]").forEach((i) => i.addEventListener("change", () => {
      state.strategy = { ...(state.strategy || {}), [i.dataset.st]: Math.max(0, Math.min(150, Number(i.value) || 0)) };
      state.prefsAt = Date.now();
      api.save(); onChange();
    }));
  }

  function renderLadder(ov) {
    const name = { endurance: "En endurance", intense: "Avec intensité" };
    $("fuelLadder").innerHTML = `<article class="protocol-card">
      <div class="flex-between"><h3>Échelle de débit</h3><span class="badge badge-neutral">g/h</span></div>
      ${ov.ladder.map((l) => `<p class="text-sm mt-8"><b>${name[l.key]}.</b> ${l.valid ? `${l.valid} g/h acquis.` : "Aucun palier acquis."}${l.next ? ` Prochain palier : ${l.next} g/h, ${esc(window.GlycoRide.evidence(l.next))}.` : ""}</p>
      <div class="ladder">${l.steps.map((s) => `<span class="${l.valid && s.gh <= l.valid ? "ok" : s.bad ? "bad" : s.gh === l.next ? "next" : ""}" title="${s.n} sortie(s), ${s.ok} confortable(s), ${s.bad} avec gêne">${s.gh}<i>${s.ok + s.bad ? `${s.ok}/${s.ok + s.bad}` : s.n ? "à noter" : ""}</i></span>`).join("")}</div>`).join("")}
      <p class="text-xs text-muted">Un palier est acquis après 2 sorties d'au moins 75 min avec un ventre noté 0 ou 1 (tableau de l'onglet Courbes). Monter de 10 g/h à la fois. Cela mesure la tolérance, pas l'oxydation ni le gain de performance.</p>
    </article>`;
  }

  /* ---------------- TESTS TERRAIN ---------------- */
  function renderTests() {
    const ov = window.GlycoRide.overview(state);
    renderLadder(ov);
    const plan = state.plannedArm;
    $("fieldTests").innerHTML = ov.tests.map((t) => {
      const all = [...t.valuesA, ...t.valuesB];
      const lo = Math.min(...all), hi = Math.max(...all), pos = (v) => (hi === lo ? 50 : 6 + (88 * (v - lo)) / (hi - lo));
      const strip = (vals, arm) => `<div class="strip"><b>${arm}</b><div>${vals.map((v) => `<i style="left:${pos(v)}%" title="${v} ${t.unit}"></i>`).join("")}</div><span class="mono">${vals.length ? window.GlycoRide.median(vals) : "—"}</span></div>`;
      return `<article class="protocol-card" id="test-${t.id}">
        <div class="flex-between"><h3>${t.id}. ${esc(t.title)}</h3><span class="badge badge-${t.tone}">${esc(t.verdict)}</span></div>
        <dl class="arms"><dt>A</dt><dd>${esc(t.A)}</dd><dt>B</dt><dd>${esc(t.B)}</dd><dt>=</dt><dd>${esc(t.keep)}</dd></dl>
        ${all.length ? strip(t.valuesA, "A") + strip(t.valuesB, "B") : ""}
        ${t.extra.some((x) => x.A || x.B) ? `<table class="data-table"><thead><tr><th>À côté</th><th>A</th><th>B</th></tr></thead><tbody>${t.extra.map((x) => `<tr><td>${esc(x.label)}</td>${[x.A, x.B].map((v) => `<td class="mono">${v ? `${+v.med.toFixed(2)} <span class="text-muted">n=${v.n}</span>` : "—"}</td>`).join("")}</tr>`).join("")}</tbody></table>` : ""}
        ${probability(t)}
        ${t.warn.map((w) => `<p class="text-xs text-amber mt-8">${esc(w)}</p>`).join("")}
        ${t.evidence ? `<p class="text-xs text-muted mt-8">Étude : ${esc(t.evidence.text)} <a href="${esc(t.evidence.url)}" target="_blank" rel="noopener">Source</a></p>` : `<p class="text-xs text-muted mt-8">Aucune étude directe retenue : seuls vos essais comptent.</p>`}
        <p class="text-xs text-muted mt-8">Critère : ${esc(t.metric.toLowerCase())}, ${t.better === "bas" ? "plus bas" : "plus haut"} est mieux. Bruit d'une sortie à l'autre : environ ${num(t.stat.sd)} ${t.unit}.</p>
        <div class="mt-8">${plan && plan.arm.startsWith(t.id) ? `<b>Prochaine sortie : bras ${plan.arm.slice(3)}.</b> <button class="btn btn-sm btn-ghost" data-cancel-arm>Annuler</button>` : `<button class="btn btn-sm" data-draw="${t.id}">Tirer A ou B pour la prochaine sortie</button>`}</div>
      </article>`;
    }).join("");
    const setPlan = (p) => { state.plannedArm = p; state.prefsAt = Date.now(); api.save(); renderTests(); };
    $("fieldTests").querySelectorAll("[data-draw]").forEach((b) => b.addEventListener("click", () => setPlan({ arm: `${b.dataset.draw}-${window.GlycoRide.drawArm(ov.tests.find((t) => t.id === b.dataset.draw))}`, at: Date.now() })));
    $("fieldTests").querySelectorAll("[data-cancel-arm]").forEach((b) => b.addEventListener("click", () => setPlan(null)));
  }

  const num = (v) => String(+Number(v).toFixed(Math.abs(v) >= 10 ? 0 : 1)).replace(".", ",");
  function probability(t) {
    const s = t.stat, pc = (p) => Math.min(99, Math.max(1, Math.round(100 * p)));
    if (!s.own) return s.study ? `<p class="text-sm mt-8">Avant vos essais, d'après l'étude : <b>${pc(s.study.p)} %</b> de chances que B soit meilleur.</p>` : "";
    const bar = (label, p) => `<div class="prob"><span>${label}</span><div><i style="width:${pc(p)}%"></i></div><b class="mono">${pc(p)} %</b></div>`;
    const more = s.more === 0 ? "Assez net pour décider, si chaque bras a au moins 3 sorties." : s.more ? `Si l'écart se maintient, encore environ ${Math.max(s.more, 6 - t.valuesA.length - t.valuesB.length)} sortie(s).` : "Même avec 20 sorties de plus, ce serait encore indécis : passer à un autre test.";
    return `<div class="mt-8"><p class="text-sm"><b>Chances que B soit meilleur</b></p>
      ${bar("Vos essais seuls", s.own.p)}${s.study ? bar("Avec l'étude", s.study.p) : ""}
      <p class="text-xs mt-8">Gain estimé : ${num(s.own.mean)} ${t.unit}, probablement entre ${num(s.own.lo)} et ${num(s.own.hi)} (8 chances sur 10 ; négatif = A meilleur). Gain utile, au moins ${num(t.useful)} ${t.unit} : ${pc(s.useful)} %. ${more}</p></div>`;
  }

  /* ---------------- EXPORT DE LA JOURNÉE ---------------- */
  let noteDate = null;
  function renderExport() {
    const dk = state.activeDate, el = $("dayNote");
    $("exportDate").textContent = new Date(dk + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    if (document.activeElement !== el || noteDate !== dk) el.value = (state.dayNotes || {})[dk]?.text || "";
    noteDate = dk;
    loadPack();
  }

  /* Pack complet : fabriqué par le module de PhysioPulse, publié sur la même origine */
  let packState = "";
  async function loadPack() {
    if (packState) return;
    // PhysioPulse ne contient que les données du profil principal : ne jamais les mêler à celles d'un autre
    if (!api.isMain) { $("packStatus").textContent = "Pack complet réservé au profil principal : PhysioPulse n'a pas de profils. L'export simple fonctionne."; return; }
    packState = "chargement";
    const btns = ["packMdBtn", "packShareBtn", "packCopyBtn"].map($);
    const status = (m, tone) => { $("packStatus").textContent = m; $("packStatus").classList.toggle("text-signal", tone === "crit"); };
    try {
      const pack = await import(new URL("../physio-telemetry-pwa/day-pack.js", location.href).href);
      pack.bindPackButtons({
        download: btns[0], share: btns[1], copy: btns[2], onStatus: status,
        getOptions: () => {
          saveNote();
          return { date: state.activeDate, athleteId: state.settings.icuAthleteId, apiKey: state.settings.icuApiKey, glycoState: state.isDemo ? null : state };
        }
      });
      btns.forEach((b) => { b.disabled = false; });
      status("");
      packState = "prêt";
    } catch {
      packState = "";
      status("Pack complet indisponible pour l'instant (hors ligne, ou PhysioPulse pas à jour). L'export simple reste possible.");
    }
  }
  function saveNote() {
    const text = $("dayNote").value.trim(), old = (state.dayNotes || {})[noteDate]?.text || "";
    if (!noteDate || text === old) return;
    state.dayNotes = { ...(state.dayNotes || {}), [noteDate]: { text, at: Date.now() } };
    api.save();
  }
  function bindExport() {
    const dk = () => { saveNote(); return state.activeDate; };
    const md = () => window.GlycoExport.buildMarkdown(state, dk());
    const say = (m, tone = "moss") => api.toast(m, tone);
    $("dayNote").addEventListener("change", saveNote);
    $("exportMdBtn").addEventListener("click", () => { api.download(`GlycoLab_${api.fileTag()}${dk()}.md`, md(), "text/markdown"); say("Journée téléchargée."); });
    $("exportCsvBtn").addEventListener("click", () => { api.download(`GlycoLab_${api.fileTag()}${dk()}_1min.csv`, window.GlycoExport.buildCsv(state, dk()), "text/csv"); say("Série à la minute téléchargée."); });
    $("exportCopyBtn").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(md()); say("Journée copiée : collez-la dans la discussion."); }
      catch { say("Copie refusée par le navigateur : utilisez Télécharger.", "amber"); }
    });
    // Android partage un .txt, pas un .md
    const file = () => new File([md()], `GlycoLab_${api.fileTag()}${dk()}.txt`, { type: "text/plain" });
    const can = !!navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.txt", { type: "text/plain" })] });
    $("exportShareBtn").hidden = !can;
    $("exportShareBtn").addEventListener("click", async () => {
      try { await navigator.share({ files: [file()], title: "Journée GlycoLab" }); }
      catch (e) { if (e.name !== "AbortError") say("Partage impossible : utilisez Copier ou Télécharger.", "amber"); }
    });
  }

  function init(getState, hooks) {
    api = hooks;
    state = getState();
    bindFuel();
    bindExport();
    const t = new Date();
    $("fuelLateDate").value = window.GlycoCGM.toDateKey(t.getTime());
  }
  const setState = (s) => { state = s; };

  return { init, setState, renderStrategy, renderCurves, renderFuel, renderTests, renderStyle, renderGuides };
})();
