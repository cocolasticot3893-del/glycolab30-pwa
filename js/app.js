/* ==========================================================================
   GLYCOLAB 30 — MAIN APPLICATION CONTROLLER (PIXEL 7 + PC WORKBENCH)
   ========================================================================== */

(function () {
  // v2 : clé distincte de la v1, que le module GlycoLab de Sport Hub relit et réécrit avec sa propre copie
  const P = window.GlycoProfiles;
  const PROFILE_ID = P.read().active;
  const IS_MAIN = PROFILE_ID === P.MAIN;
  // Figée au chargement : un autre onglet peut changer de profil sans détourner les écritures de celui-ci
  const STORAGE_KEY = P.keyOf(PROFILE_ID);
  const LEGACY_KEY = "glycolab30_state_v1";

  function todayKey() {
    return window.GlycoCGM.toDateKey(Date.now());
  }

  function defaultState() {
    const today = todayKey();
    return {
      version: 2,
      isDemo: false,
      activeDate: today,
      selectedRideId: null,
      profile: {
        startDate: today,
        weightKg: 70,
        bodyFatPct: 10,
        diet: "peu",      // valeurs des sauvegardes d'avant les profils ; freshState() les remplace pour un nouvel arrivant
        sensor: "FreeStyle Libre 2",
        glucoseMeds: false // diabète ou traitement hypoglycémiant déclaré
      },
      settings: {
        theme: "atelier", // "atelier" | "nocturne"
        filterCompression: true,
        showLag: false,
        offBikeWeighed: false,
        juggUrl: "http://127.0.0.1:17580",
        juggSecret: "",
        juggAuto: true,
        juggOk: 0,        // dernière lecture réussie ; 0 = jamais, donc aucun essai automatique
        icuOk: 0,
        linkAuto: false,
        linkOk: 0,
        icuAthleteId: "0",
        icuApiKey: "",
        geminiApiKey: "",
        geminiModel: "gemini-4-hydrogen",
        gistToken: "",
        gistId: "",
        gistLastSync: ""
      },
      evo: {
        params: {
          personalGNB: 82,
          gutCeilingGH: 90,
          thermalGiLimitC: 38.5,
          choCostFactor: 1.0,
          lowFodmapPreRide: false
        },
        rules: [],
        dismissedIds: []
      },
      protocolProgress: {}, // { T1: [true, false...], ... }
      cgmPoints: [],
      meals: [],
      rides: [],
      wellness: {},
      plannedEvents: [],
      fuelLog: [],     // { id, ts, g, name } ; g = 0 pour un repère (ventre, coup de mou)
      products: [],
      live: null,
      strategy: {},    // débits visés par type de séance ; vide = valeurs par défaut
      fuelDeleted: [],
      prefsAt: 0,
      dayNotes: {},    // note libre par jour : { texte, date de saisie }
      eventTags: {},   // excursion -> origine
      answered: {},
      style: {}
    };
  }

  /* Personne qui ouvre GlycoLab pour la première fois : aucun réglage hérité d'un autre athlète */
  function freshState() {
    const s = defaultState();
    s.newcomer = true;
    s.profile.diet = "";
    s.profile.sensor = "";
    s.evo.params.personalGNB = 90; // repère de départ neutre, choisi pour l'application
    s.strategy = { ...P.START_STRATEGY };
    return s;
  }

  const { packPoints, unpackPoints } = window.GlycoCGM;

  function serialize(s) {
    const { cgmPoints, rev, ...rest } = s;
    return { ...rest, cgmPacked: packPoints(cgmPoints || []) };
  }

  /* Accepte une sauvegarde v1 (cgmPoints) ou v2 (cgmPacked), complète les champs manquants */
  function hydrate(raw) {
    const def = defaultState();
    const { cgmPacked, ...parsed } = raw || {};
    const s = {
      ...def,
      ...parsed,
      profile: { ...def.profile, ...(parsed.profile || {}) },
      settings: { ...def.settings, ...(parsed.settings || {}) },
      evo: { ...def.evo, ...(parsed.evo || {}), params: { ...def.evo.params, ...(parsed.evo?.params || {}) } },
      cgmPoints: cgmPacked ? unpackPoints(cgmPacked) : (Array.isArray(parsed.cgmPoints) ? parsed.cgmPoints : [])
    };
    if ((parsed.version || 1) < 2) { s.version = 2; s.settings.showLag = false; }
    for (const k of ["meals", "rides", "plannedEvents", "fuelLog", "products"]) if (!Array.isArray(s[k])) s[k] = [];
    return s.isDemo ? s : purgeDemo(s);
  }

  /* Retire les données simulées restées mélangées aux vraies (démo chargée puis import réel) */
  function purgeDemo(s) {
    const before = s.cgmPoints.length + s.meals.length + s.rides.length;
    s.cgmPoints = s.cgmPoints.filter((p) => p.source !== "demo-5m");
    s.meals = s.meals.filter((m) => !String(m.id).startsWith("demo_"));
    s.rides = s.rides.filter((r) => !String(r.id).startsWith("demo_"));
    const removed = before - s.cgmPoints.length - s.meals.length - s.rides.length;
    if (removed) {
      for (const [k, w] of Object.entries(s.wellness || {})) if (w && w.wbltG === 11.8 && w.wbltD === 11.6) delete s.wellness[k];
      s.plannedEvents = s.plannedEvents.filter((e) => !/^(Sortie Longue Durabilité 4h30|Récupération Active 1h30 Z1)/.test(e.name || ""));
      if (s.cgmPoints.length) alignStart(s);
      s.demoPurged = removed;
    }
    return s;
  }

  function alignStart(s) {
    const first = window.GlycoCGM.getSensors(s.cgmPoints)[0];
    s.profile.startDate = window.GlycoCGM.toDateKey(first ? first.start : s.cgmPoints[0].ts);
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || (IS_MAIN ? localStorage.getItem(LEGACY_KEY) : null);
      return raw ? hydrate(JSON.parse(raw)) : freshState();
    } catch (_) {
      return defaultState();
    }
  }

  /* Synchronisation bidirectionnelle avec le coffre-fort partagé Sport Hub */
  function readGlobalVaultFallback() {
    if (!IS_MAIN) return { icuAthleteId: "", icuApiKey: "", geminiApiKey: "", llmModel: "" };
    let vault = {};
    try {
      const raw = localStorage.getItem("GLOBAL_ATHLETE_VAULT_V1");
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        vault = parsed;
      }
    } catch (_) {}
    const str = (v) => (typeof v === "string" ? v.trim() : "");
    const id = str(vault.INTERVALS_ATHLETE_ID) || str(localStorage.getItem("INTERVALS_ATHLETE_ID"));
    return {
      icuAthleteId: id && id !== "0" ? id : "",
      icuApiKey: str(vault.INTERVALS_API_KEY) || str(localStorage.getItem("INTERVALS_API_KEY")),
      geminiApiKey: str(vault.GEMINI_API_KEY) || str(localStorage.getItem("GEMINI_API_KEY")),
      llmModel: str(vault.LLM_MODEL) || str(localStorage.getItem("LLM_MODEL"))
    };
  }

  function writeGlobalVaultPatch(patch) {
    if (!IS_MAIN) return;
    let current = {};
    try {
      const raw = localStorage.getItem("GLOBAL_ATHLETE_VAULT_V1");
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (k !== "__proto__" && k !== "constructor" && k !== "prototype") {
            current[k] = v;
          }
        }
      }
    } catch (_) {}
    const next = { ...current, updatedAt: new Date().toISOString() };
    for (const key of ["INTERVALS_ATHLETE_ID", "INTERVALS_API_KEY", "GEMINI_API_KEY", "LLM_MODEL"]) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        const val = String(patch[key] ?? "").trim();
        next[key] = val;
        try {
          localStorage.setItem(key, val);
        } catch (_) {}
      }
    }
    try {
      localStorage.setItem("GLOBAL_ATHLETE_VAULT_V1", JSON.stringify(next));
    } catch (_) {}
  }

  function resolveIcuCreds() {
    const fb = readGlobalVaultFallback();
    const localId = (state.settings.icuAthleteId || "").trim();
    const localKey = (state.settings.icuApiKey || "").trim();
    return {
      athleteId: (localId && localId !== "0") ? localId : (fb.icuAthleteId || "0"),
      apiKey: localKey || fb.icuApiKey
    };
  }

  function resolveGeminiKey() {
    const localKey = (state.settings.geminiApiKey || "").trim();
    return localKey || readGlobalVaultFallback().geminiApiKey;
  }

  function resolveGeminiModel() {
    const fb = readGlobalVaultFallback();
    return fb.llmModel || (state.settings.geminiModel || "").trim() || "gemini-4-hydrogen";
  }

  function syncFromGlobalVault() {
    const fb = readGlobalVaultFallback();
    if (fb.icuAthleteId) state.settings.icuAthleteId = fb.icuAthleteId;
    if (fb.icuApiKey) state.settings.icuApiKey = fb.icuApiKey;
    if (fb.geminiApiKey) state.settings.geminiApiKey = fb.geminiApiKey;
    if (fb.llmModel) state.settings.geminiModel = fb.llmModel;
  }

  let availableGeminiModels = (window.GlycoAPIs?.GEMINI_FALLBACK_MODELS || [
    "gemini-4-hydrogen",
    "gemini-4-argon",
    "gemini-3.8-flash",
    "gemini-3-flash",
    "gemini-2.5-flash"
  ]).map((id) => ({ id, displayName: id }));

  let state = loadState();
  let closing = false; // profil supprimé : plus aucune écriture avant le rechargement
  let mealMode = "express";
  let currentMealGi = 0;
  let currentMealFodmap = "Basse";
  let currentRideGi = 0;
  let editingRideId = null;
  let timerInterval = null;
  let timerRemainingSec = 0;

  function saveState(changed = true) {
    if (closing) return;
    if (changed) state.rev = (state.rev || 0) + 1;
    window.GlycoCurves?.setState(state);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize(state)));
    } catch (e) {
      toast("Stockage local plein — exportez un backup JSON.", "amber");
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function toast(msg, tone = "") {
    const box = $("toastContainer");
    if (!box) return;
    const el = document.createElement("div");
    el.className = "toast " + tone;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function formatDateFR(dateKey) {
    const d = new Date(dateKey + "T12:00:00");
    return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  }

  function getDayNumber(dateKey) {
    const s = new Date(state.profile.startDate + "T12:00:00").getTime();
    const c = new Date(dateKey + "T12:00:00").getTime();
    return Math.floor((c - s) / 86400000) + 1;
  }

  /* ---------------- THEME & NAVIGATION ---------------- */
  function applyTheme() {
    if (state.settings.theme === "nocturne") {
      document.documentElement.setAttribute("data-theme", "nocturne");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }

  function switchTab(tabId) {
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    const target = $(`tab-${tabId}`);
    if (target) target.classList.add("active");

    document.querySelectorAll(".rail-btn, .nav-item").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabId);
    });
    window.scrollTo({ top: 0, behavior: "instant" });
    renderAll();
  }

  /* ---------------- DRAWERS (HELP & GEMINI AI) ---------------- */
  function closeDrawers() {
    $("helpDrawer").classList.remove("open");
    $("aiDrawer").classList.remove("open");
    $("drawerBackdrop").classList.remove("open");
  }

  function openHelp(topicKey = null) {
    const body = $("helpDrawerBody");
    const title = $("helpDrawerTitle");
    const topics = window.GlycoHelp.topics;

    if (topicKey && topics[topicKey]) {
      const t = topics[topicKey];
      title.textContent = t.title;
      body.innerHTML = `
        <p class="fw-700 mb-12" style="color:var(--signal)">${esc(t.summary)}</p>
        <div class="text-sm">${t.body}</div>
        <div class="divider"></div>
        <button class="btn btn-sm" id="helpBackIndexBtn">← Voir tout le glossaire</button>
      `;
      $("helpBackIndexBtn").addEventListener("click", () => openHelp(null));
    } else {
      title.textContent = "Guide & Glossaire Physiologique";
      body.innerHTML = Object.entries(topics).map(([k, t]) => `
        <div class="card mb-8" style="cursor:pointer;padding:11px 13px" data-open-topic="${k}">
          <div class="fw-700 text-sm">${esc(t.title)}</div>
          <div class="text-xs text-muted mt-8">${esc(t.summary)}</div>
        </div>
      `).join("");
      body.querySelectorAll("[data-open-topic]").forEach((el) => {
        el.addEventListener("click", () => openHelp(el.dataset.openTopic));
      });
    }
    $("aiDrawer").classList.remove("open");
    $("helpDrawer").classList.add("open");
    $("drawerBackdrop").classList.add("open");
  }

  function openAiDrawer(autoPrompt = null) {
    $("helpDrawer").classList.remove("open");
    $("aiDrawer").classList.add("open");
    $("drawerBackdrop").classList.add("open");
    if (autoPrompt) {
      sendAiPrompt(autoPrompt);
    }
  }

  function buildTelemetryContextForAI() {
    const dk = state.activeDate;
    const dayCGM = window.GlycoCGM.analyzeDay(state.cgmPoints, dk, state.settings.filterCompression);
    const budget = window.GlycoFuel.computeDailyBudgetAndTank({
      dateKey: dk,
      weightKg: state.profile.weightKg,
      meals: state.meals,
      rides: state.rides,
      plannedEvents: state.plannedEvents,
      choCostFactor: state.evo.params.choCostFactor
    });
    const evo = window.GlycoEvo.evaluateEvolution(state);
    const ov = window.GlycoRide.overview(state);
    const ea7 = window.GlycoFuel.compute7DayEA({
      endDateKey: dk,
      weightKg: state.profile.weightKg,
      bodyFatPct: state.profile.bodyFatPct,
      meals: state.meals,
      rides: state.rides
    });
    const dayMeals = state.meals.filter((m) => m.date === dk).map((m) => ({
      time: m.time,
      cat: m.category,
      name: m.name,
      carbs: m.carbs,
      prot: m.protein,
      fodmap: m.fodmap,
      gi: m.giScore,
      cgmScore: window.GlycoCGM.scoreMealWithCGM(m, state.cgmPoints)?.deltaMax ?? null
    }));
    const dayRides = state.rides.filter((r) => r.date === dk).map((r) => ({
      name: r.name,
      durMin: r.durationMin,
      kj: r.kj,
      zone: r.zone,
      carbsGH: r.carbsGH,
      osmPct: r.osmolalityPct,
      gi: r.giScore,
      bonk: r.bonk,
      maxCoreTemp: r.maxCoreTemp,
      stasis: window.GlycoEvo.detectRideStasis(r, dayCGM)?.reason || null
    }));

    return {
      date: dk,
      dayNum: getDayNumber(dk),
      weightKg: state.profile.weightKg,
      calibratedParams: state.evo.params,
      cgmDay: dayCGM ? { gnb: dayCGM.gnb, dawnRise: dayCGM.dawnRise, cv: dayCGM.cv, mean: dayCGM.mean, min: dayCGM.min, max: dayCGM.max } : null,
      wellnessToday: state.wellness[dk] || null,
      offBikeMealsWeighed: !!state.settings.offBikeWeighed,
      ...(state.settings.offBikeWeighed ? { glycogenTank48hPct: budget.tankPct, budgetOffBikeTargetG: budget.targetOffBikeG, ea7Day: ea7.ea } : {}),
      plannedTomorrow: budget.next1Event,
      eatingStyle: state.style,
      curveFindings: ov.findings.map((f) => ({ constat: f.fact, incertitude: f.unknown, indices: f.idx })),
      recentOutings: ov.rows.filter((r) => r.a).slice(-6).map((r) => ({ date: r.o.date, h: +(r.o.durMin / 60).toFixed(1), kj: r.o.kj, gH: r.o.carbsGH, sourceGH: r.o.fuelSource, picDepart: r.a.startPeak, creuxDepart: r.a.startLow, moyenne: r.a.regimeMean, derive: r.a.drift, creuxApres: r.a.postLow, nuit: r.night?.mean ?? null })),
      dayMeals,
      dayRides,
      giCorrelations: {
        hrvClean: evo.corr.hrvClean,
        hrvGI: evo.corr.hrvGI,
        hrvDeltaPct: evo.corr.hrvDeltaPct,
        fodmapHighRideGI: evo.corr.fodmapHighAvgRideGI,
        fodmapLowRideGI: evo.corr.fodmapLowAvgRideGI
      },
      flockhartAlert: evo.flockhart.alert ? evo.flockhart.signals : false,
      learnedRules: state.evo.rules.map((r) => r.text)
    };
  }

  function athleteBrief() {
    const p = state.profile, S = window.GlycoFuel.strategyOf(state.strategy);
    return { weightKg: p.weightKg, diet: P.DIETS[p.diet] || P.DIETS[""], sensor: p.sensor || "non précisé", glucoseMeds: !!p.glucoseMeds, rebalance: (state.style || {}).goal === "equilibre", strategy: `${S.courte} g/h en endurance courte, ${S.longue} en longue, ${S.tempo} en tempo, ${S.intense} en intense, ${S.max} autour d'un effort max` };
  }

  async function sendAiPrompt(question) {
    const log = $("aiChatLog");
    const uDiv = document.createElement("div");
    uDiv.className = "chat-msg user";
    uDiv.textContent = question;
    log.appendChild(uDiv);

    const aDiv = document.createElement("div");
    aDiv.className = "chat-msg ai";
    aDiv.innerHTML = `<span class="mono text-xs">Analyse de vos flux physiologiques en cours…</span>`;
    log.appendChild(aDiv);
    log.scrollTop = log.scrollHeight;

    try {
      const ctx = buildTelemetryContextForAI();
      const resp = await window.GlycoAPIs.askGeminiCoach(
        resolveGeminiKey(),
        resolveGeminiModel(),
        question,
        ctx,
        athleteBrief()
      );
      // Lightweight safe markdown formatting
      aDiv.innerHTML = esc(resp)
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/\n/g, "<br>");
    } catch (err) {
      aDiv.innerHTML = `<strong class="text-signal">Erreur Gemini :</strong> ${esc(err.message)}`;
    }
    log.scrollTop = log.scrollHeight;
  }

  /* ---------------- RENDER ALL VIEWS ---------------- */
  function renderAll() {
    applyTheme();
    renderProfiles();
    const dk = state.activeDate;
    const dayNum = getDayNumber(dk);
    const clampedDay = Math.max(1, Math.min(30, dayNum));
    const phase = window.GlycoCGM.getPhaseInfo(clampedDay);

    $("activeDateInput").value = dk;
    const noon = new Date(dk + "T12:00:00").getTime();
    const sensor = window.GlycoCGM.sensorAt(state.cgmPoints, noon);
    const sensorDay = sensor ? Math.floor((noon - sensor.start) / 86400000) + 1 : null;
    const warm = sensor ? noon < sensor.warmupEnd : phase.isWarmup;
    const pill = sensor && sensorDay <= 16 ? `Capteur ${sensor.index} · j${sensorDay}/15` : `J${clampedDay}/30`;
    $("topDayPill").innerHTML = `<span class="dot ${warm ? "warmup" : ""}"></span><span>${pill}</span>`;
    $("railSensorStatus").textContent = pill.toUpperCase();

    // Demo banner visibility
    if (state.isDemo) {
      $("demoBanner").classList.remove("hidden");
      $("demoBannerText").textContent = "MODE DÉMO ACTIF (14 jours complets simulés : CGM, sorties, TymeWear/CORE/α1, repas, GI, stase gastrique).";
      $("loadDemoBtn").style.display = "none";
      $("clearDemoBtn").style.display = "inline-flex";
    } else if (state.cgmPoints.length === 0 && state.meals.length === 0) {
      $("demoBanner").classList.remove("hidden");
      $("demoBannerText").textContent = "Chargez un jeu de données réaliste de 14 jours pour explorer toute l'appli, ou importez votre 1er export FreeStyle Libre 2.";
      $("loadDemoBtn").style.display = "inline-flex";
      $("clearDemoBtn").style.display = "none";
    } else {
      $("demoBanner").classList.add("hidden");
    }

    const dayCGM = window.GlycoCGM.analyzeDay(state.cgmPoints, dk, state.settings.filterCompression);
    const budget = window.GlycoFuel.computeDailyBudgetAndTank({
      dateKey: dk,
      weightKg: state.profile.weightKg,
      meals: state.meals,
      rides: state.rides,
      plannedEvents: state.plannedEvents,
      choCostFactor: state.evo.params.choCostFactor
    });
    const ea7 = window.GlycoFuel.compute7DayEA({
      endDateKey: dk,
      weightKg: state.profile.weightKg,
      bodyFatPct: state.profile.bodyFatPct,
      meals: state.meals,
      rides: state.rides
    });
    const evo = window.GlycoEvo.evaluateEvolution(state);

    renderCockpit(dk, dayNum, phase, dayCGM, budget, ea7, evo);
    window.GlycoCurves.setState(state);
    window.GlycoCurves.renderGuides($("guidesList"), dk);
    window.GlycoCurves.renderFuel();
    window.GlycoCurves.renderCurves();
    window.GlycoCurves.renderStyle();
    renderNutrition(dk, evo);
    renderVelo(dk, dayCGM);
    renderTests(dk, evo);
    renderLabo(evo);
  }

  /* ---------------- 01 // COCKPIT ---------------- */
  function renderCockpit(dk, dayNum, phase, dayCGM, budget, ea7, evo) {
    $("cockpitDateTitle").textContent = formatDateFR(dk).replace(/^\w/, (c) => c.toUpperCase());
    const weighed = !!state.settings.offBikeWeighed;
    $("cockpitPhaseSub").textContent = dayCGM
      ? `Moyenne ${dayCGM.mean} mg/dL, de ${dayCGM.min} à ${dayCGM.max}. Couverture ${dayCGM.coveragePct} %.`
      : "Aucune mesure ce jour-là.";
    $("tankBox").classList.toggle("hidden", !weighed);
    $("guidesBox").classList.toggle("hidden", weighed);

    const well = state.wellness[dk] || {};
    const dayMeals = state.meals.filter((m) => m.date === dk);
    const dayRides = state.rides.filter((r) => r.date === dk);
    const maxGI = Math.max(
      dayMeals.reduce((a, m) => Math.max(a, m.giScore || 0), 0),
      dayRides.reduce((a, r) => Math.max(a, r.giScore || 0), 0)
    );

    // Morning Verdict Logic
    let stampClass = "green", stampText = "● FEU VERT MÉTABOLIQUE", headline = "Stabilité optimale — prêt pour la charge prévue", detail = "";
    const directives = [];

    if (!dayCGM && !well.hrv && dayMeals.length === 0) {
      stampClass = "amber";
      stampText = "● EN ATTENTE DE FLUX";
      headline = "Importez votre nuit FreeStyle Libre 2 ou synchronisez Intervals.icu";
      detail = "Une fois les données présentes, vous obtenez votre verdict matinal en 10 secondes.";
    } else {
      const pGNB = state.evo.params.personalGNB;
      const lowNight = dayCGM?.gnb != null && dayCGM.gnb < Math.min(73, pGNB - 9);
      const highNight = dayCGM?.gnb != null && dayCGM.gnb > Math.max(96, pGNB + 11);

      if (dayCGM?.sensorWarmup) {
        stampClass = "amber";
        stampText = "● RODAGE CAPTEUR (24H)";
        headline = "Premières 24 h du capteur : valeurs exclues des références";
        detail = "Mesures moins fiables juste après la pose ; les tendances restent lisibles.";
      } else if (evo.flockhart.alert || (lowNight && maxGI >= 2)) {
        stampClass = "red";
        stampText = "● ALERTE MÉTABOLIQUE / DIGESTIVE";
        headline = "Dette énergétique ou stress GI actif — sécuriser la recharge";
        detail = `GNB ${dayCGM?.gnb ?? "—"} mg/dL • Score GI max ${maxGI}/5${weighed ? ` • Réservoir 48h à ${budget.tankPct} %` : ""}.`;
      } else if (lowNight || highNight || maxGI >= 2 || (weighed && budget.tankPct < 55)) {
        stampClass = "amber";
        stampText = "● VIGILANCE — AJUSTEMENT REQUIS";
        headline = lowNight
          ? `Nuit basse (${dayCGM.gnb} mg/dL) : recharge hépatique prioritaire`
          : highNight
            ? `Nuit haute (${dayCGM.gnb} mg/dL) : vérifier l'heure/charge du dîner`
            : maxGI >= 2
              ? `Inconfort digestif (GI ${maxGI}/5) : alléger les fibres/FODMAPs`
              : `Réservoir 48h entamé (${budget.tankPct} %) : recharger avant demain`;
        detail = `Baseline personnelle GNB : ${pGNB} mg/dL • Plafond vélo calibré : ${state.evo.params.gutCeilingGH} g/h.`;
      } else {
        detail = `GNB ${dayCGM?.gnb ?? "—"} mg/dL (corridor ${pGNB - 10}–${pGNB + 10}) • CV% ${dayCGM?.cv ?? "—"} % • GI ${maxGI}/5.`;
      }

      if (weighed) directives.push(`Hors vélo aujourd'hui : viser ${budget.targetOffBikeG} g de glucides (${budget.remainingOffBikeG} g restants) + ${budget.targetProteinG} g protéines${state.profile.diet && state.profile.diet !== "omni" ? ` (${P.DIETS[state.profile.diet]})` : ""}.`);
      const suspectNight = (dayCGM?.artefacts || []).filter((e) => e.kind === "compression" && new Date(e.nadirTs).getHours() < 7).length;
      if (suspectNight) directives.push(`${suspectNight} creux nocturne${suspectNight > 1 ? "s" : ""} trop abrupt${suspectNight > 1 ? "s" : ""} pour être fiable${suspectNight > 1 ? "s" : ""} (capteur probablement comprimé) : écarté${suspectNight > 1 ? "s" : ""} du calcul.`);
      if (budget.next1Event && budget.next1Event.estimatedKj >= 2400) {
        directives.push(`Anticipation J+1 (${budget.next1Event.name}) : privilégier Fibres/FODMAPs Basse dès ce soir (riz blanc, pdt, levain) et clore le dîner à T-3h du coucher.`);
      } else {
        directives.push(`Verrou pré-sommeil : clore le dîner 3h avant le coucher (séquençage Fibres → Protéines → Glucides).`);
      }
      if (weighed && !budget.postRideLeucineOk) {
        directives.push(`Fenêtre post-effort : valider ≥ 30–35 g de protéines haute leucine (skyr, œufs ou isolat soja/pois-riz).`);
      } else if (state.evo.params.lowFodmapPreRide) {
        directives.push(`Règle apprise active : mode Fibres/FODMAPs Basse recommandé 24h avant toute sortie > 3h.`);
      }
    }

    $("verdictStamp").className = `verdict-stamp ${stampClass}`;
    $("verdictStamp").textContent = stampText;
    $("verdictHeadline").textContent = headline;
    $("verdictDetail").textContent = detail;
    $("verdictDirectives").innerHTML = directives.map((d) => `<li>${esc(d)}</li>`).join("");

    // 48h Rolling Glycogen Tank
    $("tankPctLabel").textContent = `${budget.tankPct} %`;
    const filledSegs = Math.round((budget.tankPct / 100) * 20);
    $("tankSegments").innerHTML = Array.from({ length: 20 }, (_, i) =>
      `<div class="tank-seg ${i < filledSegs ? "filled-" + budget.tankStatus : ""}"></div>`
    ).join("");
    $("tankPreloadInfo").textContent = budget.preloadReason;
    $("budgetRemainingLabel").textContent = `${budget.remainingOffBikeG} g / ${budget.targetOffBikeG} g`;
    const eatenPct = Math.min(100, Math.round((budget.todayOffBike / Math.max(1, budget.targetOffBikeG)) * 100));
    $("budgetBarFill").style.width = `${eatenPct}%`;
    $("budgetWindowsLine").textContent = `Post-effort: ${budget.windows.postRideG}g • Journée: ${budget.windows.dayMealsG}g • Soir(T-3h): ${budget.windows.eveningG}g`;

    // Flockhart Banner
    if (evo.flockhart.alert) {
      $("flockhartBanner").classList.remove("hidden");
      $("flockhartText").textContent = evo.flockhart.signals.join(" • ");
    } else {
      $("flockhartBanner").classList.add("hidden");
    }

    // 4 KPI Cards
    const pGNB = state.evo.params.personalGNB;
    $("kpiGnbVal").textContent = dayCGM?.gnb ?? "—";
    if (dayCGM?.gnb != null) {
      const ok = dayCGM.gnb >= pGNB - 10 && dayCGM.gnb <= pGNB + 10;
      $("kpiGnbBadge").className = `badge ${ok ? "badge-moss" : "badge-signal"}`;
      $("kpiGnbBadge").textContent = ok ? "STABLE" : (dayCGM.gnb < pGNB - 10 ? "BASSE" : "HAUTE");
      $("kpiGnbMeta").innerHTML = `Aube (05h30–08h): <strong>${dayCGM.dawnMean ?? "—"}</strong> (${dayCGM.dawnRise != null ? (dayCGM.dawnRise >= 0 ? "+" : "") + dayCGM.dawnRise : "—"}) <button class="help-btn" data-help="dawn">?</button>`;
    } else {
      $("kpiGnbBadge").className = "badge badge-neutral";
      $("kpiGnbBadge").textContent = "—";
    }

    $("kpiCvVal").textContent = dayCGM?.cv ?? "—";
    if (dayCGM?.cv != null) {
      const cvOk = dayCGM.cv <= 15;
      const cvWarn = dayCGM.cv > 15 && dayCGM.cv <= 21;
      $("kpiCvBadge").className = `badge ${cvOk ? "badge-moss" : (cvWarn ? "badge-amber" : "badge-signal")}`;
      $("kpiCvBadge").textContent = cvOk ? "CALME" : (cvWarn ? "ACTIF" : "INSTABLE");
      $("kpiCvMeta").innerHTML = `Compressions filtrées : <strong>${dayCGM.compressionCount}</strong> • <70: ${dayCGM.timeBelow70Pct}% <button class="help-btn" data-help="compression">?</button>`;
    }

    $("kpiHrvVal").textContent = well.hrv ?? "—";
    $("kpiFormMeta").textContent = `HG: ${well.handgripG ?? "—"}/${well.handgripD ?? "—"} kg • RHR: ${well.rhr ?? "—"} • SpO2: ${well.spo2Min ?? "—"}%`;

    const lastRow = window.GlycoRide.overview(state).rows.filter((r) => r.a && r.o.date <= dk).pop();
    if (!weighed) {
      $("kpiEaLabel").textContent = "DERNIÈRE SORTIE, PIC DE DÉPART";
      $("kpiEaUnit").textContent = "mg/dL";
      const d = lastRow?.a.startPeak?.delta;
      $("kpiEaVal").textContent = d != null ? (d > 0 ? "+" : "") + d : "—";
      $("kpiEaBadge").className = "badge badge-neutral";
      $("kpiEaBadge").textContent = lastRow ? lastRow.o.date.slice(8) + "/" + lastRow.o.date.slice(5, 7) : "—";
      $("kpiProtMeta").textContent = lastRow ? `Moyenne ensuite ${lastRow.a.regimeMean ?? "—"} • dérive ${lastRow.a.drift ?? "—"} • ${lastRow.o.carbsGH != null ? lastRow.o.carbsGH + " g/h" : "g/h à saisir"}` : "Synchronisez Intervals.icu";
    } else {
    $("kpiEaVal").textContent = ea7.ea ?? "—";
    $("kpiEaBadge").className = `badge badge-${ea7.status}`;
    $("kpiEaBadge").textContent = ea7.ea == null ? "—" : (ea7.ea >= 40 ? "OPTIMAL" : (ea7.ea >= 30 ? "LIMITE" : "DÉFICIT"));
    $("kpiProtMeta").innerHTML = `Protéines : <strong>${budget.todayProteinG}/${budget.targetProteinG}g</strong> • Leucine : ${budget.postRideLeucineOk ? '<span class="text-moss fw-700">OK</span>' : '<span class="text-signal fw-700">À valider</span>'}`;
    }

    // Evolutionary Proposals
    const props = evo.proposals;
    $("evoCountBadge").textContent = `${props.length} EN ATTENTE`;
    if (!props.length) {
      $("evoProposalsList").innerHTML = `<div class="text-xs text-muted mono">Toutes vos constantes sont alignées avec vos dernières observations (${state.evo.rules.length} règle(s) validée(s) dans le Passeport).</div>`;
    } else {
      $("evoProposalsList").innerHTML = props.map((p) => `
        <div class="evo-card ${p.tone}">
          <div class="flex-between">
            <span class="badge badge-${p.tone}">${esc(p.loop)}</span>
            <div class="flex-wrap">
              <button class="btn btn-sm btn-primary" data-evo-accept="${esc(p.id)}">✓ Accepter &amp; Calibrer</button>
              <button class="btn btn-sm btn-ghost" data-evo-dismiss="${esc(p.id)}">Ignorer</button>
            </div>
          </div>
          <div class="fw-700 mt-8">${esc(p.title)}</div>
          <div class="text-xs text-muted mt-8">${esc(p.evidence)}</div>
        </div>
      `).join("");

      $("evoProposalsList").querySelectorAll("[data-evo-accept]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const prop = props.find((x) => x.id === btn.dataset.evoAccept);
          if (!prop) return;
          Object.assign(state.evo.params, prop.patch || {});
          state.evo.rules.push({ id: prop.id, date: todayKey(), loop: prop.loop, text: prop.ruleText });
          saveState();
          toast("Calibration appliquée et ajoutée au Passeport J30 !", "moss");
          renderAll();
        });
      });

      $("evoProposalsList").querySelectorAll("[data-evo-dismiss]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.evo.dismissedIds.push(btn.dataset.evoDismiss);
          saveState();
          renderAll();
        });
      });
    }

    // Charts
    $("toggleLagChart").checked = state.settings.showLag;
    $("toggleCompFilter").checked = state.settings.filterCompression;
    window.GlycoCharts.renderDailyCGM($("dailyCgmChart"), dayCGM, dayMeals, dayRides, {
      showLag: state.settings.showLag,
      filterCompression: state.settings.filterCompression
    });
    window.GlycoCharts.render30DayTrend($("trend30Chart"), evo.summaries, state.wellness, state.meals, state.rides);
  }

  /* ---------------- 02 // NUTRITION & DIGESTION ---------------- */
  function renderNutrition(dk, evo) {
    // Preset 1-tap library with empirical classification badges
    const classMap = {};
    evo.corr.mealClassifications.forEach((c) => { classMap[c.name.toLowerCase()] = c; });

    $("presetMealsGrid").innerHTML = window.GlycoHelp.presetMeals.map((p) => {
      const match = Object.values(classMap).find((c) => p.name.toLowerCase().includes(c.name.toLowerCase().slice(0, 12)));
      const badgeHtml = match
        ? `<span class="badge badge-${match.badge}" style="margin-top:5px">${match.status}</span>`
        : `<span class="badge badge-neutral" style="margin-top:5px">FODMAP ${p.fodmap}</span>`;
      return `
        <button type="button" class="preset-tile" data-preset-id="${p.id}">
          <div class="preset-name">${esc(p.name)}</div>
          <div class="preset-macros">${p.carbs}g C • ${p.protein}g P • ${p.fiber}g Fib</div>
          ${badgeHtml}
        </button>
      `;
    }).join("");

    $("presetMealsGrid").querySelectorAll("[data-preset-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = window.GlycoHelp.presetMeals.find((x) => x.id === btn.dataset.presetId);
        if (!p) return;
        $("mealCategory").value = p.category;
        $("mealName").value = p.name;
        $("mealCarbs").value = p.carbs;
        $("mealProtein").value = p.protein;
        $("mealFat").value = p.fat;
        $("mealFiber").value = p.fiber;
        $("mealLeucineOk").checked = !!p.leucineOk;
        setFodmapSelection(p.fodmap);
        setMealMode("quant");
        toast(`Pré-rempli : ${p.name} (ajustez l'heure et le Score GI puis enregistrez).`);
      });
    });

    // Day Meals List
    const dayMeals = state.meals.filter((m) => m.date === dk).sort((a, b) => a.time.localeCompare(b.time));
    const totC = dayMeals.reduce((a, m) => a + (m.carbs || 0), 0);
    const totP = dayMeals.reduce((a, m) => a + (m.protein || 0), 0);
    const totCaf = dayMeals.reduce((a, m) => a + (m.caffeineMg || 0), 0);
    $("dayNutritionTotals").textContent = `${totC}g CHO • ${totP}g PRO • ${totCaf}mg CAF`;

    if (!dayMeals.length) {
      $("dayMealsList").innerHTML = `<div class="text-xs text-muted mono">Aucun repas enregistré pour le ${dk}. Utilisez la saisie express ou un preset 1-tap.</div>`;
    } else {
      $("dayMealsList").innerHTML = dayMeals.map((m) => {
        const sc = window.GlycoCGM.scoreMealWithCGM(m, state.cgmPoints);
        const giCls = (m.giScore || 0) >= 2 ? "badge-signal" : ((m.giScore || 0) === 1 ? "badge-amber" : "badge-moss");
        const cgmHtml = sc
          ? `<span class="badge ${sc.score >= 78 ? "badge-moss" : (sc.score >= 55 ? "badge-amber" : "badge-signal")}">CGM ${sc.score}/100 • Δ+${sc.deltaMax} • Ret ${sc.tRecovery}m${sc.hasCrash ? " • CRASH" : ""}</span>`
          : `<span class="badge badge-neutral">CGM en attente</span>`;
        return `
          <div class="meal-item">
            <div style="flex:1">
              <div class="flex-wrap">
                <strong class="mono text-xs">${esc(m.time)}</strong>
                <span class="badge badge-neutral">${esc(m.category)}</span>
                <span class="badge ${giCls}">GI ${m.giScore || 0}/5</span>
                <span class="badge badge-neutral">FODMAP ${esc(m.fodmap || "Moy")}</span>
                ${cgmHtml}
              </div>
              <div class="fw-700 mt-8">${esc(m.name)}</div>
              <div class="text-xs text-muted mono mt-8">
                ${m.carbs || 0}g C • ${m.protein || 0}g P • ${m.fat || 0}g L • ${m.fiber || 0}g Fib
                ${m.caffeineMg ? ` • ☕ ${m.caffeineMg}mg` : ""}
                ${(m.tags || []).length ? ` • [${m.tags.join(", ")}]` : ""}
              </div>
              ${m.notes ? `<div class="text-xs text-muted mt-8">${esc(m.notes)}</div>` : ""}
            </div>
            <button class="btn-icon" data-del-meal="${esc(m.id)}" title="Supprimer">✕</button>
          </div>
        `;
      }).join("");

      $("dayMealsList").querySelectorAll("[data-del-meal]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.meals = state.meals.filter((m) => m.id !== btn.dataset.delMeal);
          state.fuelDeleted = [...(state.fuelDeleted || []), btn.dataset.delMeal].slice(-500);
          saveState();
          renderAll();
        });
      });
    }

    // Meal A/B Comparator selectors
    const allSortedMeals = [...state.meals].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const selA = $("compareMealA"), selB = $("compareMealB");
    const prevA = selA.value, prevB = selB.value;
    const optionsHtml = allSortedMeals.map((m) =>
      `<option value="${esc(m.id)}">${m.date} ${m.time} — ${esc(m.name.slice(0, 40))}</option>`
    ).join("");
    selA.innerHTML = optionsHtml || `<option value="">Aucun repas</option>`;
    selB.innerHTML = optionsHtml || `<option value="">Aucun repas</option>`;

    // Auto-select Test 1A vs Test 1B if present in demo!
    if (prevA && allSortedMeals.some((m) => m.id === prevA)) selA.value = prevA;
    else {
      const t1a = allSortedMeals.find((m) => m.name.includes("Test 1A"));
      if (t1a) selA.value = t1a.id;
    }
    if (prevB && allSortedMeals.some((m) => m.id === prevB)) selB.value = prevB;
    else {
      const t1b = allSortedMeals.find((m) => m.name.includes("Test 1B"));
      if (t1b) selB.value = t1b.id;
      else if (allSortedMeals.length > 1) selB.value = allSortedMeals[1].id;
    }
    renderMealABComparator();
  }

  function renderMealABComparator() {
    const mA = state.meals.find((m) => m.id === $("compareMealA").value) || null;
    const mB = state.meals.find((m) => m.id === $("compareMealB").value) || null;
    const sA = mA ? window.GlycoCGM.scoreMealWithCGM(mA, state.cgmPoints) : null;
    const sB = mB ? window.GlycoCGM.scoreMealWithCGM(mB, state.cgmPoints) : null;
    window.GlycoCharts.renderMealAB($("mealABChart"), mA, sA, mB, sB);

    const lines = [];
    if (mA && sA) lines.push(`<span class="text-signal fw-700">A (${esc(mA.name.slice(0, 28))})</span> : ΔGmax +${sA.deltaMax} mg/dL • iAUC ${sA.iauc} • Retour ${sA.tRecovery}m • GI ${mA.giScore || 0}/5${sA.hasCrash ? " • CRASH!" : ""}`);
    if (mB && sB) lines.push(`<span class="text-moss fw-700">B (${esc(mB.name.slice(0, 28))})</span> : ΔGmax +${sB.deltaMax} mg/dL • iAUC ${sB.iauc} • Retour ${sB.tRecovery}m • GI ${mB.giScore || 0}/5${sB.hasCrash ? " • CRASH!" : ""}`);
    $("mealABSummary").innerHTML = lines.join("<br>");
  }

  function setMealMode(mode) {
    mealMode = mode;
    $("mealModeSwitch").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    $("expressCarbGroup").classList.toggle("hidden", mode !== "express");
    $("quantMacrosGroup").classList.toggle("hidden", mode !== "quant");
  }

  function setFodmapSelection(val) {
    currentMealFodmap = val;
    $("fodmapPills").querySelectorAll(".pill-btn").forEach((b) => b.classList.toggle("active", b.dataset.val === val));
  }

  /* ---------------- 03 // VÉLO & FLUX ---------------- */
  function renderPreRideCalc() {
    const durMin = Number($("calcDurMin").value) || 180;
    const kjH = Number($("calcKjH").value) || 850;
    const zone = $("calcZone").value;
    const tempC = Number($("calcTempC").value) || 18;
    const startTime = $("calcStartTime").value || "09:00";

    const hard = ["Tempo", "SV2/PMA", "MAX"].includes(zone);
    const step = window.GlycoRide.overview(state).ladder.find((l) => l.key === (hard ? "intense" : "endurance"));
    $("calcGutBadge").textContent = step.valid ? `Acquis : ${step.valid} g/h` : "Aucun palier acquis";
    $("calcGutBadge").className = `badge ${step.valid ? "badge-moss" : "badge-neutral"}`;
    window.GlycoCurves.renderStrategy($("strategyInputs"), () => { renderPreRideCalc(); window.GlycoCurves.renderFuel(); });

    const plan = window.GlycoFuel.computeRidePlan({
      durationMin: durMin,
      kjPerHr: kjH,
      zone,
      weightKg: state.profile.weightKg,
      gutCeilingGH: state.evo.params.gutCeilingGH,
      strategy: state.strategy,
      validatedGH: step.valid,
      tempC,
      choCostFactor: state.evo.params.choCostFactor,
      thermalGiLimitC: state.evo.params.thermalGiLimitC
    });

    // Compute T-180 min meal deadline
    const [hh, mm] = startTime.split(":").map(Number);
    const deadMins = ((hh * 60 + mm - 180) + 1440) % 1440;
    const deadStr = `${String(Math.floor(deadMins / 60)).padStart(2, "0")}:${String(deadMins % 60).padStart(2, "0")}`;

    const osmColor = plan.osmolalityStatus === "danger" ? "signal" : (plan.osmolalityStatus === "warn" ? "amber" : "moss");
    const osmWidth = Math.min(100, Math.round((plan.osmolalityPct / 15) * 100));

    $("ridePlanOutput").innerHTML = `
      <div class="grid grid-2 mb-8">
        <div class="card-recessed" style="padding:10px">
          <div class="text-xs mono text-muted">CIBLE EXOGÈNE</div>
          <div class="kpi-value">${plan.targetGH}<span class="kpi-unit">g/h</span></div>
          <div class="text-xs text-muted mono">Total : ${plan.totalExogenousG} g (${plan.ratio})</div>
        </div>
        <div class="card-recessed" style="padding:10px">
          <div class="text-xs mono text-muted">RECETTE PRATIQUE</div>
          <div class="fw-700 text-sm mt-8">${plan.bottlesCount} bidon(s) × ${plan.gPerBottle}g${plan.gels30g > 0 ? ` + ${plan.gels30g} gel(s) 30g` : ""}</div>
          <div class="text-xs text-muted mono">1 prise de ~${plan.dosePerTakeG}g / ${plan.microDoseMin} min</div>
        </div>
      </div>

      <div class="mb-8">
        <div class="flex-between text-xs mono">
          <span>CONCENTRATION (${plan.recommendedWaterMlH} mL/h + ${plan.sodiumMgL} mg Na/L)</span>
          <strong class="text-${osmColor}">${plan.osmolalityPct} %</strong>
        </div>
        <div class="bar-meter mt-8"><div class="bar-fill ${osmColor}" style="width:${osmWidth}%"></div></div>
      </div>

      <ul class="text-xs" style="margin:8px 0 0 16px;padding:0;line-height:1.6">
        <li><strong>Verrou anti-hypo échauffement :</strong> dernier repas clos à <strong class="mono">${deadStr}</strong> (T-180m), zéro sucre jusqu'à T-5m.</li>
        <li><strong>Oxydation estimée :</strong> ${plan.choOxidationGH} g/h (${plan.totalKj} kJ) → glycogène hépatique restant ~<strong>${plan.hepaticRemainingPct} %</strong>.</li>
        <li><strong>Dernière demi-heure :</strong> ${esc(plan.last30MinRule)}</li>
        ${plan.targetGH > 120 ? `<li><strong>Au-delà de 120 g/h :</strong> pratique de terrain, bénéfice non démontré.</li>` : ""}
        ${plan.stepNote ? `<li class="text-amber">${esc(plan.stepNote)}</li>` : ""}
        ${plan.heatNote ? `<li class="text-signal fw-700">${esc(plan.heatNote)}</li>` : ""}
      </ul>
    `;
  }

  function renderLiveOsmolality() {
    const res = window.GlycoFuel.computeOsmolalityAndSweat({
      carbsGH: Number($("rideCarbsGH").value) || 0,
      waterMlH: Number($("rideWaterMlH").value) || 0,
      weightPreKg: Number($("rideWeightPre").value) || 0,
      weightPostKg: Number($("rideWeightPost").value) || 0,
      durationMin: Number($("rideDurMin").value) || 120
    });
    const badgeCls = res.status === "danger" ? "badge-signal" : (res.status === "warn" ? "badge-amber" : "badge-moss");
    $("liveOsmolalityBox").innerHTML = `
      <div class="flex-between">
        <span class="mono text-xs fw-700">CONCENTRATION : ${res.osmolalityPct} %</span>
        <span class="badge ${badgeCls}">${res.status === "danger" ? "RISQUE STASE" : (res.status === "warn" ? "SOUTENUE" : "ISOTONIQUE OK")}</span>
      </div>
      <div class="text-xs text-muted mt-8">${esc(res.verdict)}</div>
      ${res.sweatRateLH !== null ? `<div class="text-xs mono mt-8 fw-700 text-cobalt">Taux de sudation mesuré : ${res.sweatRateLH} L/h • Déshydratation : ${res.dehydPct} % (cible < 2 %)</div>` : ""}
    `;
  }

  function renderVelo(dk, dayCGM) {
    renderPreRideCalc();
    renderLiveOsmolality();

    const sortedRides = [...state.rides].sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime));
    const sel = $("rideSelectWorkbench");
    sel.innerHTML = sortedRides.length
      ? sortedRides.map((r) => `<option value="${esc(r.id)}">${r.date} — ${esc(r.name)} (${r.carbsGH ?? "?"} g/h)</option>`).join("")
      : `<option value="">Aucune sortie enregistrée</option>`;

    if (state.selectedRideId && sortedRides.some((r) => r.id === state.selectedRideId)) {
      sel.value = state.selectedRideId;
    } else if (sortedRides.length) {
      const todayRide = sortedRides.find((r) => r.date === dk);
      state.selectedRideId = (todayRide || sortedRides[0]).id;
      sel.value = state.selectedRideId;
    }

    const activeRide = sortedRides.find((r) => r.id === state.selectedRideId) || null;
    const rideDayCGM = activeRide
      ? window.GlycoCGM.analyzeDay(state.cgmPoints, activeRide.date, state.settings.filterCompression)
      : null;

    // Stasis diagnostic banner
    const stasis = activeRide ? window.GlycoEvo.detectRideStasis(activeRide, rideDayCGM) : null;
    if (stasis && (stasis.isStasis || stasis.isUnderfueled)) {
      $("rideStasisBanner").innerHTML = `
        <div class="evo-card ${stasis.isStasis ? "" : "amber"}">
          <div class="flex-between">
            <span class="badge ${stasis.isStasis ? "badge-signal" : "badge-amber"}">${stasis.isStasis ? "DIAGNOSTIC : STASE GASTRIQUE / MALABSORPTION" : "DIAGNOSTIC : SOUS-ALIMENTATION"}</span>
            <button class="help-btn" data-help="stasis">?</button>
          </div>
          <div class="text-xs mt-8">${esc(stasis.reason)}</div>
        </div>
      `;
    } else if (activeRide) {
      $("rideStasisBanner").innerHTML = `<div class="text-xs mono text-muted">Sortie : <strong>${esc(activeRide.name)}</strong> • ${activeRide.kj} kJ • ${activeRide.carbsGH ?? "—"} g/h (${activeRide.osmolalityPct ?? "—"}%) • GI ${activeRide.giScore ?? "—"}/5${activeRide.maxCoreTemp ? ` • CORE max ${activeRide.maxCoreTemp}°C` : ""}</div>`;
    } else {
      $("rideStasisBanner").innerHTML = "";
    }

    window.GlycoCharts.renderRideMultiSensor(
      $("rideMultiSensorChart"),
      activeRide,
      rideDayCGM,
      {
        watts: $("layerWatts").checked,
        ve: $("layerVe").checked,
        core: $("layerCore").checked,
        dfa: $("layerDfa").checked,
        lag: state.settings.showLag
      },
      (rideId, min) => {
        const label = prompt(`Poser un repère à ${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")} (ex: ballonnement, coup de mou, gel) :`);
        if (!label || !label.trim()) return;
        const r = state.rides.find((x) => x.id === rideId);
        if (!r) return;
        if (!r.markers) r.markers = [];
        r.markers.push({ min, label: label.trim() });
        saveState();
        renderVelo(state.activeDate, dayCGM);
        toast("Repère posé sur la courbe !", "moss");
      }
    );

    // Rides History Table
    const tbody = $("ridesHistoryTable").querySelector("tbody");
    tbody.innerHTML = sortedRides.map((r) => {
      const rCGM = window.GlycoCGM.analyzeDay(state.cgmPoints, r.date, state.settings.filterCompression);
      const st = window.GlycoEvo.detectRideStasis(r, rCGM);
      const diag = st?.isStasis ? `<span class="badge badge-signal">STASE GI</span>`
        : st?.isUnderfueled ? `<span class="badge badge-amber">SOUS-ALIM</span>`
        : r.bonk ? `<span class="badge badge-signal">FRINGALE</span>`
        : r.carbsGH == null || r.giScore == null ? `<span class="badge badge-neutral">À COMPLÉTER</span>`
        : `<span class="badge badge-moss">FLUIDE</span>`;
      return `
        <tr>
          <td class="mono">${r.date}</td>
          <td class="fw-700">${esc(r.name)}</td>
          <td class="mono">${Math.floor(r.durationMin / 60)}h${String(r.durationMin % 60).padStart(2, "0")} • ${r.kj} kJ</td>
          <td class="mono">${r.carbsGH != null ? r.carbsGH + " g/h" : "—"}</td>
          <td class="mono">${r.osmolalityPct != null ? r.osmolalityPct + "%" : "—"}</td>
          <td>${r.giScore != null ? `<span class="badge ${r.giScore >= 2 ? "badge-signal" : "badge-moss"}">${r.giScore}/5</span>` : "—"}</td>
          <td>${diag}</td>
          <td>
            <button class="btn btn-sm" data-pick-ride="${esc(r.id)}">Voir</button>
            <button class="btn btn-sm btn-ghost" data-edit-ride="${esc(r.id)}">✎</button>
          </td>
        </tr>
      `;
    }).join("") || `<tr><td colspan="8" class="text-muted mono">Aucune sortie pour l'instant.</td></tr>`;

    tbody.querySelectorAll("[data-pick-ride]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedRideId = btn.dataset.pickRide;
        renderVelo(state.activeDate, dayCGM);
      });
    });

    tbody.querySelectorAll("[data-edit-ride]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const r = state.rides.find((x) => x.id === btn.dataset.editRide);
        if (!r) return;
        editingRideId = r.id;
        $("rideName").value = r.name || "";
        $("rideStartTime").value = r.startTime || "09:00";
        $("rideZone").value = r.zone || "Z2";
        $("rideDurMin").value = r.durationMin || 120;
        $("rideKj").value = r.kj || 1500;
        $("rideNp").value = r.np || 250;
        $("rideCarbsGH").value = r.carbsGH ?? 80;
        $("rideWaterMlH").value = r.waterMlH ?? 800;
        $("rideCoreMax").value = r.maxCoreTemp ?? "";
        $("rideWeightPre").value = r.weightPreKg ?? "";
        $("rideWeightPost").value = r.weightPostKg ?? "";
        $("rideBonk").value = r.bonk ? "1" : "0";
        setRideGi(r.giScore || 0);
        renderLiveOsmolality();
        toast(`Édition de "${r.name}" chargée dans le formulaire.`);
      });
    });
  }

  function setRideGi(val) {
    currentRideGi = Number(val) || 0;
    $("rideGiPills").querySelectorAll(".pill-btn").forEach((b) => b.classList.toggle("active", Number(b.dataset.gi) === currentRideGi));
  }

  /* ---------------- 04 // PLAN 30J & PROTOCOLES ---------------- */
  function renderTests(dk, evo) {
    const startMs = new Date(state.profile.startDate + "T12:00:00").getTime();
    const endKey = window.GlycoCGM.toDateKey(startMs + 29 * 86400000);
    $("protocolDateRange").textContent = `${state.profile.startDate} → ${endKey}`;

    const summaryDates = new Set(evo.summaries.map((s) => s.date));
    const giAlertDates = new Set([
      ...state.meals.filter((m) => (m.giScore || 0) >= 2).map((m) => m.date),
      ...state.rides.filter((r) => (r.giScore || 0) >= 2).map((r) => r.date)
    ]);

    $("timeline30Grid").innerHTML = Array.from({ length: 30 }, (_, idx) => {
      const dayNum = idx + 1;
      const cellDate = window.GlycoCGM.toDateKey(startMs + idx * 86400000);
      const isWarmup = window.GlycoCGM.getSensors(state.cgmPoints).some((s) => window.GlycoCGM.toDateKey(s.start) === cellDate);
      const isCur = cellDate === dk;
      const hasData = summaryDates.has(cellDate);
      const giAlert = giAlertDates.has(cellDate);
      const phaseTag = dayNum <= 4 ? "P1" : (dayNum <= 11 ? "S1" : (dayNum <= 18 ? "S2" : (dayNum <= 25 ? "S3" : "P3")));
      return `
        <div class="day-cell ${isWarmup ? "warmup" : ""} ${isCur ? "current" : ""} ${hasData ? "has-data" : ""} ${giAlert ? "gi-alert" : ""}" data-jump-date="${cellDate}" title="${cellDate} (${phaseTag})">
          <div>J${dayNum}</div>
          <div style="font-size:8.5px;color:var(--ink-faint)">${isWarmup ? "ROD" : phaseTag}</div>
        </div>
      `;
    }).join("");

    $("timeline30Grid").querySelectorAll("[data-jump-date]").forEach((el) => {
      el.addEventListener("click", () => {
        state.activeDate = el.dataset.jumpDate;
        saveState();
        renderAll();
      });
    });

    window.GlycoCurves.renderTests();

    // Calibrated Parameters Box
    const p = state.evo.params;
    $("calibratedParamsBox").innerHTML = `
      <div class="form-grid text-xs mono" style="gap:8px">
        <div class="flex-between"><span>GNB Personnelle (02h–05h)</span><strong>${p.personalGNB} mg/dL</strong></div>
        <div class="flex-between"><span>Plafond Digestif Vélo (G_gut)</span><strong class="text-moss">${p.gutCeilingGH} g/h</strong></div>
        <div class="flex-between"><span>Seuil Thermique GI (T_core)</span><strong class="text-amber">${p.thermalGiLimitC} °C</strong></div>
        <div class="flex-between"><span>Facteur Coût Glucidique</span><strong>×${p.choCostFactor.toFixed(2)}</strong></div>
        <div class="flex-between"><span>Verrou FODMAPs J-1</span><strong class="${p.lowFodmapPreRide ? "text-signal" : ""}">${p.lowFodmapPreRide ? "ACTIF STRICT" : "Standard"}</strong></div>
      </div>
    `;

    // Learned Rules List
    if (!state.evo.rules.length) {
      $("learnedRulesList").innerHTML = `<div class="text-xs text-muted mono">Acceptez vos premières propositions dans le Cockpit (onglet 01) pour bâtir votre Passeport Saison.</div>`;
    } else {
      $("learnedRulesList").innerHTML = state.evo.rules.map((r, i) => `
        <div class="meal-item">
          <div>
            <span class="badge badge-moss">${esc(r.loop)}</span>
            <div class="text-xs mt-8">${esc(r.text)}</div>
          </div>
          <button class="btn-icon" data-del-rule="${i}" title="Retirer">✕</button>
        </div>
      `).join("");

      $("learnedRulesList").querySelectorAll("[data-del-rule]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.evo.rules.splice(Number(btn.dataset.delRule), 1);
          saveState();
          renderTests(dk, evo);
        });
      });
    }
  }

  function renderGeminiModelSelect(models, chosenModel) {
    const sel = $("cfgGeminiModel");
    if (!sel) return;
    const list = Array.isArray(models) && models.length > 0 ? models : availableGeminiModels;
    const options = list.map((m) => {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.id;
      return opt;
    });
    sel.replaceChildren(...options);
    sel.value = chosenModel;
  }

  async function syncGeminiModels({ forceRefresh = false, notify = false } = {}) {
    const btn = $("refreshGeminiModelsBtn");
    if (btn) btn.disabled = true;
    const key = ($("cfgGeminiKey")?.value || "").trim() || resolveGeminiKey();
    try {
      const models = await window.GlycoAPIs.fetchLiveGeminiModels(key, { forceRefresh });
      availableGeminiModels = models;
      const candidate = forceRefresh ? ($("cfgGeminiModel")?.value || resolveGeminiModel()) : resolveGeminiModel();
      const chosen = window.GlycoAPIs.pickPreferredGeminiModel(models, candidate);
      renderGeminiModelSelect(models, chosen);
      if (chosen !== state.settings.geminiModel) {
        state.settings.geminiModel = chosen;
        saveState();
      }
      if (notify) {
        toast(key ? `Modèles Gemini actualisés (${models.length}).` : "Clé Gemini absente — liste de secours chargée.", "moss");
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------------- 05 // LABO GI & SYNC ---------------- */
  function renderLabo(evo) {
    const c = evo.corr;
    $("giCorrelationCards").innerHTML = `
      <div class="card">
        <div class="card-label">IMPACT GI → HRV (J+1)</div>
        <div class="kpi-value ${c.hrvDeltaPct !== null && c.hrvDeltaPct < -5 ? "text-signal" : ""}">${c.hrvDeltaPct !== null ? c.hrvDeltaPct + "%" : "—"}</div>
        <div class="kpi-meta">Sain: ${c.hrvClean ?? "—"} ms • GI≥2: ${c.hrvGI ?? "—"} ms</div>
      </div>
      <div class="card">
        <div class="card-label">IMPACT GI → HANDGRIP</div>
        <div class="kpi-value ${c.hgDeltaPct !== null && c.hgDeltaPct < -3 ? "text-signal" : ""}">${c.hgDeltaPct !== null ? c.hgDeltaPct + "%" : "—"}</div>
        <div class="kpi-meta">Sain: ${c.hgClean ?? "—"} kg • GI≥2: ${c.hgGI ?? "—"} kg</div>
      </div>
      <div class="card">
        <div class="card-label">FODMAP J-1 → GI VÉLO</div>
        <div class="kpi-value">${c.fodmapHighAvgRideGI ?? "—"}<span class="kpi-unit">/5</span></div>
        <div class="kpi-meta">Après FODMAP Basse : <strong>${c.fodmapLowAvgRideGI ?? "—"}/5</strong></div>
      </div>
      <div class="card">
        <div class="card-label">FC REPOS (GI SAIN VS ≥2)</div>
        <div class="kpi-value">${c.rhrGI ?? "—"}<span class="kpi-unit">bpm</span></div>
        <div class="kpi-meta">Baseline GI sain : <strong>${c.rhrClean ?? "—"} bpm</strong></div>
      </div>
    `;

    const tbody = $("foodClassificationTable").querySelector("tbody");
    tbody.innerHTML = c.mealClassifications.map((m) => `
      <tr>
        <td class="fw-700">${esc(m.name)}</td>
        <td class="mono">${m.count}×</td>
        <td class="mono">${esc(m.fodmap)}</td>
        <td class="mono">${m.avgGI}/5</td>
        <td class="mono">${m.avgDelta != null ? "+" + m.avgDelta : "—"}</td>
        <td><span class="badge badge-${m.badge}">${esc(m.status)}</span></td>
      </tr>
    `).join("") || `<tr><td colspan="6" class="text-muted mono">Loggez quelques repas pour lancer la classification empirique.</td></tr>`;

    const icuCreds = resolveIcuCreds();
    const geminiKey = resolveGeminiKey();

    $("cgmImportStats").textContent = `${state.cgmPoints.length.toLocaleString("fr-FR")} pts`;
    $("cfgIcuId").value = icuCreds.athleteId || "0";
    $("cfgIcuKey").value = icuCreds.apiKey || "";
    $("icuStatusBadge").textContent = state.settings.icuApiKey
      ? "CLÉ ENREGISTRÉE"
      : (icuCreds.apiKey ? "COFFRE-FORT ACTIF" : "NON CONFIGURÉ");
    $("icuStatusBadge").className = `badge ${icuCreds.apiKey ? "badge-moss" : "badge-neutral"}`;

    $("cfgGeminiKey").value = geminiKey || "";
    const activeModel = window.GlycoAPIs.pickPreferredGeminiModel(
      availableGeminiModels,
      resolveGeminiModel()
    );
    renderGeminiModelSelect(availableGeminiModels, activeModel);
    $("cfgStartDate").value = state.profile.startDate;
    $("cfgWeightKg").value = state.profile.weightKg;
    $("cfgBodyFat").value = state.profile.bodyFatPct;
    $("cfgWeighed").checked = !!state.settings.offBikeWeighed;
    $("cfgJuggUrl").value = state.settings.juggUrl || "";
    $("cfgJuggSecret").value = state.settings.juggSecret || "";
    $("cfgAutoJugg").checked = !!state.settings.juggAuto;
    $("cfgAutoLink").checked = !!state.settings.linkAuto;
    renderAutoStatus();

    $("cfgGistToken").value = state.settings.gistToken || "";
    $("cfgGistId").value = state.settings.gistId || "";
    $("gistLastSync").textContent = state.settings.gistLastSync ? `Dernier sync : ${state.settings.gistLastSync}` : "Jamais synchronisé";
  }

  const SECRET_KEYS = ["icuApiKey", "geminiApiKey", "gistToken", "juggSecret"];
  // Propres à l'appareil : ni exportées ni restaurées
  const DEVICE_KEYS = ["juggUrl", "juggAuto", "juggOk", "icuOk", "linkAuto", "linkOk"];
  function withoutSecrets(s) {
    const out = serialize(s);
    out.settings = { ...out.settings };
    out.owner = profileName();
    for (const k of SECRET_KEYS) out.settings[k] = "";
    return out;
  }
  /* Une restauration n'efface jamais les clés de l'appareil */
  function keepSecrets(next, prev) {
    for (const k of [...SECRET_KEYS, "gistId", "icuAthleteId"]) {
      const v = prev.settings[k];
      if (v && v !== "0") next.settings[k] = v;
    }
    for (const k of DEVICE_KEYS) next.settings[k] = prev.settings[k];
    return next;
  }

  /* ---------------- PROFILS ---------------- */
  function refuseForeignSensor(points) {
    const owner = P.ownerOf(points, state.isDemo ? [] : state.cgmPoints, PROFILE_ID);
    if (owner) throw new Error(`Ce capteur appartient déjà à « ${P.label(owner)} » : rien n'a été importé.`);
  }
  /* Remplacement complet (JSON, Pull) : vrai si l'on peut continuer */
  function confirmSamePerson(next) {
    refuseForeignSensor(next.cgmPoints);
    const why = P.mismatch({ name: profileName(), points: state.isDemo ? [] : state.cgmPoints }, { name: next.owner, points: next.cgmPoints });
    return !why || confirm(`Attention : ${why}. Remplacer quand même toutes les données de ce profil ?`);
  }
  const fileTag = () => { const n = profileName().normalize("NFD").replace(/[^A-Za-z0-9]+/g, ""); return n ? `${n}_` : ""; };
  const profileName = () => P.read().list.find((p) => p.id === PROFILE_ID)?.name || "";

  function renderProfiles() {
    const reg = P.read(), name = profileName();
    $("profileBadge").hidden = reg.list.length < 2 && !name;
    $("profileBadge").textContent = name || "Principal";
    $("medicalBanner").hidden = !state.profile.glucoseMeds;
    $("profileSelect").innerHTML = reg.list.map((p) => `<option value="${esc(p.id)}" ${p.id === PROFILE_ID ? "selected" : ""}>${esc(P.label(p))}${p.id === PROFILE_ID ? " (ouvert)" : ""}</option>`).join("");
    $("deleteProfileBtn").hidden = IS_MAIN;
    $("profileName").value = name;
    $("profileDiet").innerHTML = Object.entries(P.DIETS).map(([k, l]) => `<option value="${k}" ${k === (state.profile.diet || "") ? "selected" : ""}>${esc(l)}</option>`).join("");
    $("profileGoal").value = (state.style || {}).goal || "perf";
    $("profileSensor").value = state.profile.sensor || "";
    $("profileMeds").checked = !!state.profile.glucoseMeds;
  }

  function bindProfiles() {
    const open = (id) => { P.activate(id); location.reload(); };
    $("saveIdentityBtn").addEventListener("click", () => {
      const name = $("profileName").value.trim();
      if (P.read().list.some((p) => p.id !== PROFILE_ID && P.label(p).toLowerCase() === name.toLowerCase())) { toast("Ce nom est déjà utilisé.", "amber"); return; }
      P.rename(PROFILE_ID, name);
      Object.assign(state.profile, { diet: $("profileDiet").value, sensor: $("profileSensor").value.trim(), glucoseMeds: $("profileMeds").checked });
      if ($("profileGoal").value !== ((state.style || {}).goal || "perf")) { state.style = { ...(state.style || {}), goal: $("profileGoal").value }; state.prefsAt = Date.now(); }
      saveState(); renderAll(); toast("Profil enregistré.", "moss");
    });
    $("openProfileBtn").addEventListener("click", () => { if ($("profileSelect").value !== PROFILE_ID) open($("profileSelect").value); });
    $("createProfileBtn").addEventListener("click", () => {
      try { open(P.create($("newProfileName").value)); } catch (e) { toast(e.message, "amber"); }
    });
    $("deleteProfileBtn").addEventListener("click", () => {
      if (!confirm(`Supprimer « ${profileName()} » et toutes ses données de cet appareil ? Exportez d'abord un backup JSON : c'est définitif.`)) return;
      closing = true;
      P.remove(PROFILE_ID);
      location.reload();
    });
    $("profileBadge").addEventListener("click", () => { switchTab("labo"); $("profilesCard").scrollIntoView({ block: "start" }); });
  }

  /* ---------------- ENTRÉES CGM ---------------- */
  function ingestCGM(parsed, keepDate = false) {
    refuseForeignSensor(parsed.points);
    if (state.isDemo) { state.isDemo = false; purgeDemo(state); }
    const empty = !state.cgmPoints.length;
    state.cgmPoints = window.GlycoCGM.mergePoints(state.cgmPoints, parsed.points);
    if (empty || state.profile.startDate > window.GlycoCGM.toDateKey(state.cgmPoints[0].ts)) alignStart(state);
    if (!keepDate || empty) state.activeDate = window.GlycoCGM.toDateKey(parsed.points[parsed.points.length - 1].ts);
  }

  /* Un rafraîchissement de fond n'efface jamais une saisie en cours */
  const typing = () => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || "") && !["checkbox", "radio", "file"].includes(document.activeElement.type);
  let renderPending = false;
  function softRender() {
    if (typing()) { renderPending = true; return; }
    renderPending = false;
    renderAll();
  }

  let juggBusy = false;
  async function syncJuggluco({ silent = false } = {}) {
    if (juggBusy) return;
    juggBusy = true;
    if (!silent) {
      state.settings.juggUrl = $("cfgJuggUrl").value.trim() || "http://127.0.0.1:17580";
      state.settings.juggSecret = $("cfgJuggSecret").value.trim();
      toast("Lecture de Juggluco…");
    }
    const real = state.isDemo ? [] : state.cgmPoints;
    // Reprise d'après les mesures Juggluco seules : un import LibreView plus récent ne doit pas créer de trou
    const own = real.filter((p) => p.source === "ble-1m");
    const since = own.length ? own[own.length - 1].ts - 6 * 3600000 : 0;
    try {
      const text = await window.GlycoAPIs.jugglucoFetch(state.settings.juggUrl, state.settings.juggSecret, since);
      const parsed = window.GlycoCGM.parseCGMFile(text, "juggluco.tsv");
      if (!parsed.count) throw new Error("Juggluco n'a renvoyé aucune mesure sur la période.");
      const before = real.length;
      ingestCGM(parsed, silent);
      const added = state.cgmPoints.length - before;
      state.settings.juggOk = Date.now();
      autoError.jugg = "";
      saveState(added > 0 || !silent);
      $("cgmImportLog").textContent = `✓ Juggluco : ${added} nouvelles mesures.`;
      if (!silent) { toast(`Juggluco : ${added} nouvelles mesures.${state.settings.juggAuto ? " La lecture se fera seule désormais." : ""}`, "moss"); renderAll(); }
      else if (added) softRender(); else renderAutoStatus();
    } catch (err) {
      autoError.jugg = err.message;
      if (silent) { renderAutoStatus(); return; }
      saveState(false);
      $("cgmImportLog").textContent = `✕ ${err.message}`;
      toast(err.message, "amber");
    } finally { juggBusy = false; }
  }

  /* ---------------- SYNCHRONISATIONS AUTOMATIQUES ---------------- */
  const autoError = { jugg: "", link: "" };
  let icuAuto = null, linkBusy = false;
  const ago = (ts) => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 2880 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} jours`; };
  function renderAutoStatus() {
    const s = state.settings;
    $("juggAutoStatus").textContent = !s.juggAuto ? "" : autoError.jugg ? `Dernier essai : ${autoError.jugg}` : s.juggOk ? `Dernière lecture ${ago(s.juggOk)}.` : "Démarre après une première lecture réussie avec le bouton, le temps d'accepter la demande de Chrome.";
    $("linkStatus").textContent = !s.linkAuto ? "" : autoError.link ? `✕ ${autoError.link}` : s.linkOk ? `✓ Liaison faite ${ago(s.linkOk)}.` : "";
  }

  /* Sans permission déjà accordée, une requête locale au chargement est refusée ou affiche une invite surprise */
  async function localNetworkGranted(url) {
    const local = /\/\/(localhost|127\.|\[::1)/.test(url);
    for (const name of [local ? "loopback-network" : "local-network", "local-network-access"]) {
      try { return (await navigator.permissions.query({ name })).state === "granted"; } catch { /* nom inconnu de ce navigateur */ }
    }
    return true;
  }

  function linkPayload() {
    const notes = {};
    for (const r of state.rides) {
      if (r.icuId && (r.carbsGH != null || r.giScore != null || r.rpe != null || r.testArm)) notes[r.icuId] = { at: r.notedAt || 0, carbsGH: r.carbsGH ?? null, carbsSource: r.carbsSource || "", totalCarbsG: r.totalCarbsG ?? null, giScore: r.giScore ?? null, rpe: r.rpe ?? null, testArm: r.testArm || "", armPlanned: !!r.armPlanned };
    }
    return { v: 1, who: profileName(), cgm: packPoints(state.cgmPoints), fuelLog: state.fuelLog, fuelDeleted: state.fuelDeleted || [], notes, meals: state.meals, dayNotes: state.dayNotes || {}, eventTags: state.eventTags || {}, answered: state.answered || {}, prefsAt: state.prefsAt || 0, prefs: { style: state.style || {}, products: state.products || [], strategy: state.strategy || {}, plannedArm: state.plannedArm || null } };
  }

  /* Union des deux appareils ; à conflit, la note la plus récente gagne */
  function mergeLink(remote, silent) {
    const before = JSON.stringify(linkPayload());
    const pts = unpackPoints(remote.cgm);
    // La fusion est irréversible : tout vérifier avant de toucher à l'état
    refuseForeignSensor(pts);
    const why = P.mismatch({ name: profileName(), points: state.cgmPoints }, { name: remote.who, points: pts });
    if (why && (silent || !confirm(`Attention : ${why}. Ce Gist est peut-être celui d'une autre personne. Fusionner quand même ?`))) throw new Error(`Liaison arrêtée : ${why}. Vérifiez le Gist ID.`);
    if (pts.length) ingestCGM({ points: pts }, true);
    const dead = new Set([...(state.fuelDeleted || []), ...(remote.fuelDeleted || [])]);
    const byId = new Map([...(remote.fuelLog || []), ...state.fuelLog].map((x) => [x.id, x]));
    state.fuelLog = [...byId.values()].filter((x) => !dead.has(x.id)).sort((a, b) => a.ts - b.ts);
    state.fuelDeleted = [...dead].slice(-500);
    for (const r of state.rides) {
      const n = (remote.notes || {})[r.icuId];
      if (!n) continue;
      const newer = (n.at || 0) > (r.notedAt || 0);
      for (const k of ["carbsGH", "carbsSource", "totalCarbsG", "giScore", "rpe", "testArm", "armPlanned"]) if (newer || r[k] == null || r[k] === "") r[k] = n[k];
      if (newer) r.notedAt = n.at;
    }
    const meals = new Map([...(remote.meals || []), ...state.meals].map((x) => [x.id, x]));
    state.meals = [...meals.values()].filter((x) => !dead.has(x.id));
    const days = { ...(remote.dayNotes || {}) };
    for (const [k, v] of Object.entries(state.dayNotes || {})) if (!days[k] || (v.at || 0) >= (days[k].at || 0)) days[k] = v;
    state.dayNotes = days;
    state.eventTags = { ...(remote.eventTags || {}), ...(state.eventTags || {}) };
    state.answered = { ...(remote.answered || {}), ...(state.answered || {}) };
    // Nouvel appareil d'un athlète connu : ses réglages remplacent ceux d'un nouvel arrivant
    if (((remote.prefsAt || 0) > (state.prefsAt || 0) || (state.newcomer && !state.prefsAt)) && remote.prefs) { Object.assign(state, remote.prefs); state.prefsAt = remote.prefsAt || 0; }
    delete state.newcomer;
    return JSON.stringify(linkPayload()) !== before;
  }

  async function syncLink({ silent = false } = {}) {
    const s = state.settings;
    if (linkBusy || state.isDemo) return;
    if (!s.gistToken) { if (!silent) toast("Renseignez d'abord votre jeton GitHub.", "amber"); return; }
    linkBusy = true;
    try {
      const remote = s.gistId ? await window.GlycoAPIs.linkPull(s.gistToken, s.gistId) : null;
      const changed = remote ? mergeLink(remote, silent) : false;
      const mine = linkPayload();
      // Notes de sorties que cet appareil n'a pas encore : les conserver dans l'envoi
      if (remote) mine.notes = { ...(remote.notes || {}), ...mine.notes };
      const same = remote && JSON.stringify(mine) === JSON.stringify(remote);
      if (!same) s.gistId = await window.GlycoAPIs.linkPush(s.gistToken, s.gistId, mine);
      s.linkOk = Date.now();
      autoError.link = "";
      saveState(changed);
      if (changed) softRender(); else renderAutoStatus();
      if (!silent) { renderLabo(window.GlycoEvo.evaluateEvolution(state)); toast("Liaison téléphone et PC à jour.", "moss"); }
    } catch (err) {
      autoError.link = err.message;
      renderAutoStatus();
      if (!silent) toast(err.message, "amber");
    } finally { linkBusy = false; }
  }

  /* Première ouverture d'une nouvelle journée : se placer sur aujourd'hui, sinon on note et exporte la veille */
  function newDay() {
    const today = todayKey();
    if (state.isDemo || state.lastOpen === today) return;
    const first = !state.lastOpen && !state.cgmPoints.length;
    state.lastOpen = today;
    if (first || state.activeDate === today) { saveState(false); return; }
    state.activeDate = today;
    saveState();
    softRender();
  }

  let autoRunning = false;
  async function autoSync() {
    if (autoRunning || document.visibilityState !== "visible" || state.isDemo) return;
    newDay();
    autoRunning = true;
    try {
      const s = state.settings, now = Date.now();
      if (s.juggAuto && s.juggOk && await localNetworkGranted(s.juggUrl)) await syncJuggluco({ silent: true });
      if (s.icuOk && now - s.icuOk > 3 * 3600000 && icuAuto) await icuAuto({ silent: true });
      if (s.linkAuto && s.gistToken && now - (s.linkOk || 0) > 30 * 60000) await syncLink({ silent: true });
    } finally { autoRunning = false; }
  }

  /* ---------------- EVENT BINDINGS ---------------- */
  function bindEvents() {
    // Navigation (Rail + Bottom Nav)
    document.querySelectorAll(".rail-btn, .nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("mobileQuickLogFab").addEventListener("click", () => {
      switchTab("velo");
      $("fuelCard").scrollIntoView({ block: "start" });
    });

    // Date navigation
    $("activeDateInput").addEventListener("change", (e) => {
      if (e.target.value) { state.activeDate = e.target.value; saveState(); renderAll(); }
    });
    $("prevDayBtn").addEventListener("click", () => {
      const ms = new Date(state.activeDate + "T12:00:00").getTime() - 86400000;
      state.activeDate = window.GlycoCGM.toDateKey(ms);
      saveState(); renderAll();
    });
    $("nextDayBtn").addEventListener("click", () => {
      const ms = new Date(state.activeDate + "T12:00:00").getTime() + 86400000;
      state.activeDate = window.GlycoCGM.toDateKey(ms);
      saveState(); renderAll();
    });

    // Theme Toggle
    $("themeToggleBtn").addEventListener("click", () => {
      state.settings.theme = state.settings.theme === "nocturne" ? "atelier" : "nocturne";
      saveState();
      applyTheme();
      toast(`Thème : ${state.settings.theme === "nocturne" ? "Cockpit Nocturne" : "Swiss Bio-Atelier"}`);
    });

    // Help & AI Drawers (Delegated click for all .help-btn)
    document.addEventListener("click", (e) => {
      const hBtn = e.target.closest(".help-btn");
      if (hBtn) {
        e.preventDefault();
        openHelp(hBtn.dataset.help || null);
      }
    });
    $("openHelpIndexBtn").addEventListener("click", () => openHelp(null));
    $("closeHelpDrawerBtn").addEventListener("click", closeDrawers);
    $("openAiDrawerBtn").addEventListener("click", () => openAiDrawer());
    $("closeAiDrawerBtn").addEventListener("click", closeDrawers);
    $("drawerBackdrop").addEventListener("click", closeDrawers);

    $("quickAiDayBtn").addEventListener("click", () => openAiDrawer("Analyse ma journée et ma nuit CGM, ma dernière sortie et ma digestion, puis donne-moi 3 actions concrètes sans pesée."));
    $("aiAnalyzeRideBtn").addEventListener("click", () => {
      const r = state.rides.find((x) => x.id === state.selectedRideId);
      const q = r
        ? `Diagnostique ma sortie "${r.name}" (${r.date}, ${r.kj} kJ, ${r.carbsGH} g/h, concentration ${r.osmolalityPct}%, GI ${r.giScore}/5, T_core max ${r.maxCoreTemp || "n/a"}°C) : flux, risque de stase gastrique et ajustement exact pour la prochaine.`
        : "Diagnostique ma dernière sortie vélo et mon ravitaillement.";
      openAiDrawer(q);
    });

    $("aiQuickPrompts").querySelectorAll("[data-prompt]").forEach((btn) => {
      btn.addEventListener("click", () => sendAiPrompt(btn.dataset.prompt));
    });
    $("aiChatForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const q = $("aiChatInput").value.trim();
      if (!q) return;
      $("aiChatInput").value = "";
      sendAiPrompt(q);
    });

    // Demo Loader / Clearer
    $("loadDemoBtn").addEventListener("click", () => {
      const demo = window.GlycoCGM.generateDemoDataset(todayKey());
      state.isDemo = true;
      state.profile.startDate = demo.startDate;
      state.activeDate = todayKey();
      state.cgmPoints = demo.cgmPoints;
      state.meals = demo.meals;
      state.rides = demo.rides;
      state.wellness = demo.wellness;
      state.plannedEvents = demo.plannedEvents;
      state.evo.rules = [];
      state.evo.dismissedIds = [];
      saveState();
      renderAll();
      toast("Démo 14 jours chargée ! Explorez Cockpit, A/B Repas, Multi-Capteurs PC et Labo GI.", "moss");
    });

    $("clearDemoBtn").addEventListener("click", () => {
      if (!confirm("Effacer les données de démonstration et repartir vierge à votre J1 ? (Vos clés API sont conservées)")) return;
      const keepSettings = { ...state.settings };
      const keepProfile = { ...state.profile, startDate: todayKey() };
      const { strategy, prefsAt, newcomer } = state;
      state = defaultState();
      Object.assign(state, { strategy, prefsAt }, newcomer ? { newcomer } : {});
      state.settings = keepSettings;
      state.profile = keepProfile;
      saveState();
      renderAll();
      toast("Application réinitialisée pour votre vrai J1 !", "moss");
    });

    // Cockpit Chart toggles
    $("toggleLagChart").addEventListener("change", (e) => {
      state.settings.showLag = e.target.checked; saveState(); renderAll();
    });
    $("toggleCompFilter").addEventListener("change", (e) => {
      state.settings.filterCompression = e.target.checked; saveState(); renderAll();
    });

    // Nutrition Mode Switch & Pills
    $("mealModeSwitch").querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => setMealMode(b.dataset.mode));
    });
    $("carbLevelPills").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => {
        $("carbLevelPills").querySelectorAll(".pill-btn").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        $("mealCarbs").value = b.dataset.carbs;
        $("mealProtein").value = b.dataset.prot;
        $("mealFat").value = b.dataset.fat;
        $("mealFiber").value = b.dataset.fiber;
      });
    });
    $("fodmapPills").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => setFodmapSelection(b.dataset.val));
    });
    $("mealTagPills").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => b.classList.toggle("active"));
    });
    $("mealGiPills").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => {
        currentMealGi = Number(b.dataset.gi);
        $("mealGiPills").querySelectorAll(".pill-btn").forEach((x) => x.classList.toggle("active", Number(x.dataset.gi) === currentMealGi));
        $("mealGiSymptomsBox").classList.toggle("hidden", currentMealGi === 0);
      });
    });
    $("mealGiSymptomPills").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => b.classList.toggle("active"));
    });

    // Gemini Meal Estimator
    $("toggleAiMealBoxBtn").addEventListener("click", () => {
      $("aiMealBox").classList.toggle("hidden");
    });
    $("runAiMealEstBtn").addEventListener("click", async () => {
      const desc = $("aiMealPrompt").value.trim();
      const file = $("aiMealPhotoInput").files[0];
      if (!desc && !file) { toast("Décrivez un repas ou sélectionnez une photo.", "amber"); return; }
      const btn = $("runAiMealEstBtn");
      btn.disabled = true; btn.textContent = "Analyse…";
      try {
        let b64 = null, mime = "image/jpeg";
        if (file) {
          mime = file.type || "image/jpeg";
          b64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }
        const est = await window.GlycoAPIs.estimateMealWithGemini(
          resolveGeminiKey(), resolveGeminiModel(), desc, b64, mime,
          P.DIETS[state.profile.diet] || P.DIETS[""]
        );
        setMealMode("quant");
        $("mealName").value = est.name || desc;
        $("mealCarbs").value = est.carbs ?? 60;
        $("mealProtein").value = est.protein ?? 25;
        $("mealFat").value = est.fat ?? 12;
        $("mealFiber").value = est.fiber ?? 6;
        $("mealLeucineOk").checked = !!est.leucineOk;
        setFodmapSelection(est.fodmap || "Moy");
        if (est.notes) $("mealNotes").value = est.notes;
        toast("Macros & FODMAPs pré-remplis par Gemini !", "moss");
      } catch (err) {
        toast("Erreur Gemini : " + err.message, "amber");
      } finally {
        btn.disabled = false; btn.textContent = "✦ Estimer";
      }
    });

    // Meal Form Submit
    $("mealForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const tags = [...$("mealTagPills").querySelectorAll(".pill-btn.active")].map((b) => b.dataset.tag);
      const syms = currentMealGi > 0
        ? [...$("mealGiSymptomPills").querySelectorAll(".pill-btn.active")].map((b) => b.dataset.sym)
        : [];
      const meal = {
        id: "m_" + Date.now(),
        date: state.activeDate,
        time: $("mealTime").value || "12:00",
        category: $("mealCategory").value,
        name: $("mealName").value.trim(),
        carbs: Number($("mealCarbs").value) || 0,
        protein: Number($("mealProtein").value) || 0,
        fat: Number($("mealFat").value) || 0,
        fiber: Number($("mealFiber").value) || 0,
        leucineOk: $("mealLeucineOk").checked,
        fodmap: currentMealFodmap,
        caffeineMg: Number($("mealCaffeine").value) || 0,
        giScore: currentMealGi,
        giSymptoms: syms,
        tags,
        notes: $("mealNotes").value.trim()
      };
      state.meals.push(meal);
      saveState();
      $("mealName").value = "";
      $("mealNotes").value = "";
      $("mealCaffeine").value = "0";
      $("mealTagPills").querySelectorAll(".pill-btn").forEach((b) => b.classList.remove("active"));
      $("mealGiSymptomPills").querySelectorAll(".pill-btn").forEach((b) => b.classList.remove("active"));
      currentMealGi = 0;
      $("mealGiPills").querySelectorAll(".pill-btn").forEach((x) => x.classList.toggle("active", Number(x.dataset.gi) === 0));
      $("mealGiSymptomsBox").classList.add("hidden");
      toast("Repas & Score GI enregistrés !", "moss");
      renderAll();
    });

    $("compareMealA").addEventListener("change", renderMealABComparator);
    $("compareMealB").addEventListener("change", renderMealABComparator);

    // Pre-ride calculator live inputs
    ["calcDurMin", "calcKjH", "calcZone", "calcTempC", "calcStartTime"].forEach((id) => {
      $(id).addEventListener("input", renderPreRideCalc);
      $(id).addEventListener("change", renderPreRideCalc);
    });

    // Post-ride osmolality live inputs
    ["rideCarbsGH", "rideWaterMlH", "rideWeightPre", "rideWeightPost", "rideDurMin"].forEach((id) => {
      $(id).addEventListener("input", renderLiveOsmolality);
    });
    $("rideGiPills").querySelectorAll(".pill-btn").forEach((b) => {
      b.addEventListener("click", () => setRideGi(b.dataset.gi));
    });

    // Ride Form Submit (add or update)
    $("rideForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const durMin = Number($("rideDurMin").value) || 120;
      const carbsGH = Number($("rideCarbsGH").value) || 0;
      const waterMlH = Number($("rideWaterMlH").value) || 0;
      const osm = waterMlH > 0 ? +((carbsGH / waterMlH) * 100).toFixed(1) : 0;
      const totalCarbsG = Math.round((carbsGH * durMin) / 60);

      const edited = editingRideId ? state.rides.find((r) => r.id === editingRideId) : null;
      const rideData = {
        date: edited ? edited.date : state.activeDate,
        name: $("rideName").value.trim(),
        startTime: $("rideStartTime").value || "09:00",
        zone: $("rideZone").value,
        durationMin: durMin,
        kj: Number($("rideKj").value) || 0,
        np: Number($("rideNp").value) || 0,
        carbsGH,
        carbsSource: "saisi",
        notedAt: Date.now(),
        totalCarbsG,
        waterMlH,
        osmolalityPct: osm,
        maxCoreTemp: $("rideCoreMax").value ? Number($("rideCoreMax").value) : null,
        weightPreKg: $("rideWeightPre").value ? Number($("rideWeightPre").value) : null,
        weightPostKg: $("rideWeightPost").value ? Number($("rideWeightPost").value) : null,
        bonk: $("rideBonk").value === "1",
        giScore: currentRideGi
      };

      if (editingRideId) {
        const idx = state.rides.findIndex((r) => r.id === editingRideId);
        if (idx >= 0) {
          const old = state.rides[idx];
          state.rides[idx] = { ...old, ...rideData };
          if (old.startTime !== rideData.startTime) delete state.rides[idx].startTs;
          state.selectedRideId = editingRideId;
        }
        editingRideId = null;
        toast("Sortie mise à jour !", "moss");
      } else {
        const newId = "r_" + Date.now();
        state.rides.push({ id: newId, ...rideData, stream: [], markers: [] });
        state.selectedRideId = newId;
        toast("Sortie vélo enregistrée !", "moss");
      }
      window.GlycoRide.applyPlan(state);
      saveState();
      renderAll();
    });

    // Multi-sensor Workbench controls
    $("rideSelectWorkbench").addEventListener("change", (e) => {
      state.selectedRideId = e.target.value;
      const dayCGM = window.GlycoCGM.analyzeDay(state.cgmPoints, state.activeDate, state.settings.filterCompression);
      renderVelo(state.activeDate, dayCGM);
    });
    ["layerWatts", "layerVe", "layerCore", "layerDfa"].forEach((id) => {
      $(id).addEventListener("change", () => {
        const dayCGM = window.GlycoCGM.analyzeDay(state.cgmPoints, state.activeDate, state.settings.filterCompression);
        renderVelo(state.activeDate, dayCGM);
      });
    });

    // Protocol Live Timer
    document.querySelectorAll("[data-timer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        clearInterval(timerInterval);
        const mins = Number(btn.dataset.timer);
        timerRemainingSec = mins * 60;
        $("protocolTimerLabel").textContent = `Chrono actif (${mins} min) — en cours`;
        updateTimerDisplay();
        timerInterval = setInterval(() => {
          timerRemainingSec--;
          updateTimerDisplay();
          if (timerRemainingSec <= 0) {
            clearInterval(timerInterval);
            toast(`Chrono ${mins} min terminé !`, "moss");
            $("protocolTimerLabel").textContent = `Terminé (${mins} min) !`;
          }
        }, 1000);
      });
    });
    $("stopTimerBtn").addEventListener("click", () => {
      clearInterval(timerInterval);
      timerRemainingSec = 0;
      updateTimerDisplay();
      $("protocolTimerLabel").textContent = "Chrono arrêté.";
    });

    // Export J30 Season Passport (.md)
    $("exportPassportMdBtn").addEventListener("click", () => {
      const md = window.GlycoEvo.generatePassportMarkdown(state);
      downloadFile(`Passeport_GlycoLab30_${fileTag()}${todayKey()}.md`, md, "text/markdown");
      toast("Passeport Métabolique J30 téléchargé (.md) !", "moss");
    });

    // CGM File Import
    $("railImportBtn").addEventListener("click", () => { switchTab("labo"); $("cgmFileInput").click(); });
    $("cgmFileInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = window.GlycoCGM.parseCGMFile(text, file.name);
        if (!parsed.count) throw new Error("Aucun point glycémique valide trouvé.");

        ingestCGM(parsed);
        saveState();
        $("cgmImportLog").textContent = `✓ ${parsed.count} pts importés (${parsed.format}, résolution ~${parsed.resolutionMin} min).`;
        toast(`Import réussi : ${parsed.count} points (${parsed.format})`, "moss");
        renderAll();
      } catch (err) {
        $("cgmImportLog").textContent = `✕ Erreur : ${err.message}`;
        toast("Erreur import CGM : " + err.message, "amber");
      }
      e.target.value = "";
    });

    $("edgeCheckBtn").addEventListener("click", async () => {
      $("edgeCheckLog").textContent = "Lecture…";
      const r = await window.GlycoAPIs.edgeCheck($("cfgJuggUrl").value.trim());
      $("edgeCheckLog").textContent = `${r.ok ? "✓" : "✕"} ${r.message}`;
    });

    for (const id of ["railJuggBtn", "curvesJuggBtn", "laboJuggBtn"]) $(id).addEventListener("click", () => syncJuggluco());

    // JSON Backup & Restore
    $("exportAllJsonBtn").addEventListener("click", () => {
      downloadFile(`GlycoLab30_Backup_${fileTag()}${todayKey()}.json`, JSON.stringify(withoutSecrets(state)), "application/json");
      toast("Backup JSON complet exporté !", "moss");
    });
    $("importAllJsonInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const next = hydrate(JSON.parse(await file.text()));
        if (!confirmSamePerson(next)) { e.target.value = ""; return; }
        state = keepSecrets(next, state);
        saveState();
        renderAll();
        toast("Sauvegarde restaurée avec succès !", "moss");
      } catch (err) {
        toast(err instanceof SyntaxError ? "Fichier JSON invalide." : err.message, "amber");
      }
      e.target.value = "";
    });

    // Intervals.icu Controls
    $("saveIcuBtn").addEventListener("click", () => {
      state.settings.icuAthleteId = $("cfgIcuId").value.trim() || "0";
      state.settings.icuApiKey = $("cfgIcuKey").value.trim();
      writeGlobalVaultPatch({
        INTERVALS_ATHLETE_ID: state.settings.icuAthleteId,
        INTERVALS_API_KEY: state.settings.icuApiKey
      });
      saveState();
      renderAll();
      toast("Identifiants Intervals.icu enregistrés et synchronisés.", "moss");
    });

    $("testIcuBtn").addEventListener("click", async () => {
      const id = $("cfgIcuId").value.trim() || "0";
      const key = $("cfgIcuKey").value.trim();
      if (!key) { toast("Saisissez votre Clé API Intervals.icu.", "amber"); return; }
      try {
        const ath = await window.GlycoAPIs.icuTestConnection(id, key);
        $("icuLogBox").textContent = `✓ Connecté : ${ath.name || ath.id} (ID: ${ath.id})`;
        toast(`Connecté à Intervals.icu (${ath.name || ath.id})`, "moss");
      } catch (err) {
        $("icuLogBox").textContent = `✕ ${err.message}`;
        toast(err.message, "amber");
      }
    });

    $("createIcuFieldsBtn").addEventListener("click", async () => {
      const id = $("cfgIcuId").value.trim() || "0";
      const key = $("cfgIcuKey").value.trim();
      if (!key) { toast("Saisissez votre Clé API Intervals.icu.", "amber"); return; }
      $("icuLogBox").textContent = "Vérification / création des 5 champs custom Wellness…";
      try {
        const rep = await window.GlycoAPIs.icuEnsureCustomFields(id, key);
        $("icuLogBox").textContent = rep.map((r) => `${r.code}: ${r.status}${r.detail ? " (" + r.detail + ")" : ""}`).join(" | ");
        toast("Champs Intervals.icu vérifiés/créés !", "moss");
      } catch (err) {
        $("icuLogBox").textContent = `✕ ${err.message}`;
        toast(err.message, "amber");
      }
    });

    $("cfgAutoJugg").addEventListener("change", (e) => { state.settings.juggAuto = e.target.checked; saveState(false); renderAutoStatus(); });
    $("cfgAutoLink").addEventListener("change", (e) => {
      const token = $("cfgGistToken").value.trim();
      if (e.target.checked && !token) { e.target.checked = false; toast("Renseignez d'abord votre jeton GitHub.", "amber"); return; }
      state.settings.linkAuto = e.target.checked;
      if (e.target.checked) { state.settings.gistToken = token; state.settings.gistId = $("cfgGistId").value.trim(); }
      saveState(false);
      if (e.target.checked) syncLink();
      else renderAutoStatus();
    });

    async function doFullIcuSync({ silent = false } = {}) {
      const { athleteId: id, apiKey: key } = resolveIcuCreds();
      if (!key) { if (!silent) { switchTab("labo"); toast("Configurez d'abord votre Clé API Intervals.icu.", "amber"); } return; }
      if (!silent) toast("Synchronisation Intervals.icu en cours…");
      try {
        const oldest = state.profile.startDate;
        const newest = todayKey();
        if (state.isDemo) { state.isDemo = false; purgeDemo(state); }
        const pts = state.cgmPoints;
        const res = await window.GlycoAPIs.icuSyncAll(id, key, oldest, newest, {
          cgmRange: pts.length ? [pts[0].ts, pts[pts.length - 1].ts] : null,
          haveStreams: new Set(state.rides.filter((r) => r.icuId && (r.stream || []).length > 20 && r.startTs).map((r) => r.icuId))
        });
        // Merge wellness
        state.wellness = { ...state.wellness, ...res.wellnessMap };
        // Merge rides (preserve user GI/carbs/markers if ride already exists)
        for (const nr of res.syncedRides) {
          let idx = state.rides.findIndex((r) => r.icuId === nr.icuId);
          // Sortie saisie à la main le même jour : même travail ET départ à moins d'une heure
          if (idx < 0) idx = state.rides.findIndex((r) => !r.icuId && r.date === nr.date && Math.abs((r.kj || 0) - (nr.kj || 0)) < 150 && Math.abs(window.GlycoRide.rideStart(r) - nr.startTs) < 3600000);
          const old = idx >= 0 ? state.rides[idx] : { carbsGH: null, waterMlH: null, osmolalityPct: null, giScore: null, bonk: false, markers: [], stream: [] };
          const merged = { ...old, ...nr, id: old.id || nr.id, stream: nr.stream.length ? nr.stream : old.stream, maxCoreTemp: nr.maxCoreTemp ?? old.maxCoreTemp ?? null };
          if (merged.carbsGH == null && nr.icuCarbsG > 0) {
            merged.carbsGH = Math.round(nr.icuCarbsG / (nr.elapsedMin / 60));
            merged.totalCarbsG = nr.icuCarbsG;
            merged.carbsSource = "Intervals.icu";
          }
          if (idx >= 0) state.rides[idx] = merged; else state.rides.push(merged);
        }
        state.plannedEvents = res.plannedEvents;
        window.GlycoRide.applyPlan(state);
        state.settings.icuOk = Date.now();
        saveState();
        if (silent) softRender(); else renderAll();
        $("icuLogBox").textContent = `✓ Sync OK : ${Object.keys(res.wellnessMap).length} j Wellness, ${res.syncedRides.length} sorties, ${res.plannedEvents.length} séances planifiées J+1/J+2.${res.streamErrors.length ? ` ✕ Flux non lus : ${res.streamErrors.join(" ; ")}.` : ""}`;
        if (!silent) toast("Intervals.icu synchronisé (Wellness + Sorties + Streams + J+1/J+2) !", "moss");
      } catch (err) {
        $("icuLogBox").textContent = `✕ Erreur Sync : ${err.message}`;
        if (!silent) toast("Erreur Intervals.icu : " + err.message, "amber");
      }
    }
    icuAuto = doFullIcuSync;

    $("syncIcuFullBtn").addEventListener("click", () => doFullIcuSync());
    $("railSyncIcuBtn").addEventListener("click", () => doFullIcuSync());
    $("curvesIcuBtn").addEventListener("click", () => doFullIcuSync());

    $("quickPushIcuBtn").addEventListener("click", async () => {
      const icuCreds = resolveIcuCreds();
      if (!icuCreds.apiKey) { switchTab("labo"); toast("Configurez d'abord votre Clé API Intervals.icu.", "amber"); return; }
      const dk = state.activeDate;
      const dayCGM = window.GlycoCGM.analyzeDay(state.cgmPoints, dk, state.settings.filterCompression);
      const budget = window.GlycoFuel.computeDailyBudgetAndTank({
        dateKey: dk, weightKg: state.profile.weightKg, meals: state.meals, rides: state.rides, plannedEvents: state.plannedEvents
      });
      const dayMeals = state.meals.filter((m) => m.date === dk);
      const dayRides = state.rides.filter((r) => r.date === dk);
      const maxGI = Math.max(
        dayMeals.reduce((a, m) => Math.max(a, m.giScore || 0), 0),
        dayRides.reduce((a, r) => Math.max(a, r.giScore || 0), 0)
      );
      const day = window.GlycoRide.overview(state).outings.filter((o) => o.date === dk && o.carbsGH != null);
      const hours = day.reduce((a, o) => a + o.durMin / 60, 0);
      const avgBikeGH = hours ? Math.round(day.reduce((a, o) => a + o.carbsGH * (o.durMin / 60), 0) / hours) : null;
      const giKnown = dayMeals.length || dayRides.some((r) => r.giScore != null);

      try {
        const res = await window.GlycoAPIs.icuPushDailyWellness(
          icuCreds.athleteId,
          icuCreds.apiKey,
          dk,
          {
            CGMNuit: dayCGM?.gnb ?? null,
            CGMCV: dayCGM?.cv ?? null,
            ScoreGI: giKnown ? maxGI : null,
            GlucidesVeloGH: avgBikeGH,
            GlucidesJour: state.settings.offBikeWeighed ? budget.todayTotalCarbs : null
          }
        );
        toast(res.message, res.ok ? "moss" : "amber");
      } catch (err) {
        toast("Erreur Push Intervals : " + err.message, "amber");
      }
    });

    // Refresh & Save Profile + Gemini
    $("refreshGeminiModelsBtn")?.addEventListener("click", () => {
      syncGeminiModels({ forceRefresh: true, notify: true });
    });

    $("saveProfileGeminiBtn").addEventListener("click", () => {
      state.settings.geminiApiKey = $("cfgGeminiKey").value.trim();
      state.settings.geminiModel = $("cfgGeminiModel").value || "gemini-4-hydrogen";
      state.profile.startDate = $("cfgStartDate").value || todayKey();
      state.profile.weightKg = Number($("cfgWeightKg").value) || 70;
      state.profile.bodyFatPct = Number($("cfgBodyFat").value) || 10;
      state.settings.offBikeWeighed = $("cfgWeighed").checked;
      writeGlobalVaultPatch({
        GEMINI_API_KEY: state.settings.geminiApiKey,
        LLM_MODEL: state.settings.geminiModel
      });
      saveState();
      renderAll();
      toast("Profil athlète et configuration Gemini synchronisés !", "moss");
    });

    // GitHub Gist Private Sync (Pixel 7 <-> PC)
    $("gistPushBtn").addEventListener("click", async () => {
      const token = $("cfgGistToken").value.trim();
      const gistId = $("cfgGistId").value.trim();
      if (!token) { toast("Renseignez votre GitHub Token (scope: gist).", "amber"); return; }
      state.settings.gistToken = token;
      // Push everything except secret tokens
      const snapshot = withoutSecrets(state);
      try {
        const res = await window.GlycoAPIs.gistPush(token, gistId, snapshot);
        state.settings.gistId = res.gistId;
        state.settings.gistLastSync = new Date().toLocaleString("fr-FR");
        saveState();
        renderAll();
        toast(`Sync Gist Push OK ! ID: ${res.gistId}`, "moss");
      } catch (err) {
        toast("Erreur Gist Push : " + err.message, "amber");
      }
    });

    $("gistPullBtn").addEventListener("click", async () => {
      const token = $("cfgGistToken").value.trim();
      const gistId = $("cfgGistId").value.trim();
      if (!token || !gistId) { toast("Renseignez votre Token et votre Gist ID.", "amber"); return; }
      try {
        const remote = await window.GlycoAPIs.gistPull(token, gistId);
        const next = hydrate(remote);
        if (!confirmSamePerson(next)) return;
        state.settings.gistToken = token;
        state.settings.gistId = gistId;
        state = keepSecrets(next, state);
        state.settings.gistLastSync = new Date().toLocaleString("fr-FR");
        saveState();
        renderAll();
        toast("Données synchronisées depuis votre Gist privé !", "moss");
      } catch (err) {
        toast("Erreur Gist Pull : " + err.message, "amber");
      }
    });

    window.addEventListener("storage", (e) => {
      // Un autre onglet vient d'enregistrer : reprendre son état, sinon celui-ci l'écraserait
      if (e.key === STORAGE_KEY && e.newValue) {
        try { state = hydrate(JSON.parse(e.newValue)); window.GlycoCurves.setState(state); softRender(); } catch { /* état illisible : garder le nôtre */ }
        return;
      }
      if (
        !IS_MAIN ? false :
        e.key === "GLOBAL_ATHLETE_VAULT_V1" ||
        e.key === "INTERVALS_ATHLETE_ID" ||
        e.key === "INTERVALS_API_KEY" ||
        e.key === "GEMINI_API_KEY" ||
        e.key === "LLM_MODEL"
      ) {
        syncFromGlobalVault();
        renderLabo(window.GlycoEvo.evaluateEvolution(state));
      }
    });
  }

  function updateTimerDisplay() {
    const m = Math.floor(Math.max(0, timerRemainingSec) / 60);
    const s = Math.max(0, timerRemainingSec) % 60;
    $("protocolTimerDisplay").textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /* ---------------- BOOT ---------------- */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  bindEvents();
  bindProfiles();
  window.GlycoCurves.init(() => state, { save: saveState, rerender: renderAll, toast, switchTab, download: downloadFile, isMain: IS_MAIN, fileTag, profileName });
  if (state.demoPurged) {
    toast(`${state.demoPurged.toLocaleString("fr-FR")} éléments de démonstration mêlés à vos données ont été retirés.`, "amber");
    delete state.demoPurged;
    saveState();
  }
  renderAll();
  syncGeminiModels({ forceRefresh: false });
  document.addEventListener("visibilitychange", autoSync);
  document.addEventListener("focusout", () => setTimeout(() => { if (renderPending) softRender(); }, 200));
  setInterval(autoSync, 5 * 60000);
  autoSync();
})();
