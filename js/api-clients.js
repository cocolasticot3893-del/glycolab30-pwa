/* ==========================================================================
   GLYCOLAB 30 — API CLIENTS: INTERVALS.ICU, GITHUB GIST SYNC & GEMINI COACH
   ========================================================================== */

window.GlycoAPIs = (function () {
  /* ---------------- 1. INTERVALS.ICU CLIENT ---------------- */
  const ICU_BASE = "https://intervals.icu/api/v1";

  const CUSTOM_FIELDS_SPEC = [
    {
      code: "CGMNuit",
      name: "CGM Nuit (GNB 02-05h)",
      description: "Glycemie Nocturne Basale filtree 02h-05h (mg/dL)",
      units: "mg/dL",
      decimals: 0,
      min: 40,
      max: 220
    },
    {
      code: "CGMCV",
      name: "CGM Variabilite CV%",
      description: "Coefficient de variation glycemique 24h (%)",
      units: "%",
      decimals: 1,
      min: 0,
      max: 60
    },
    {
      code: "ScoreGI",
      name: "Score Digestion GI",
      description: "Inconfort digestif maximal du jour (0=Parfait a 5=Severe)",
      units: "/5",
      decimals: 0,
      min: 0,
      max: 5
    },
    {
      code: "GlucidesVeloGH",
      name: "Glucides Velo (g/h)",
      description: "Debit glucidique moyen consomme sur le velo (g/h)",
      units: "g/h",
      decimals: 0,
      min: 0,
      max: 160
    },
    {
      code: "GlucidesJour",
      name: "Glucides Total Jour",
      description: "Total glucides consommes sur + hors velo (g)",
      units: "g",
      decimals: 0,
      min: 0,
      max: 1500
    }
  ];

  function icuHeaders(apiKey) {
    const token = btoa("API_KEY:" + apiKey.trim());
    return {
      "Authorization": "Basic " + token,
      "Content-Type": "application/json",
      "Accept": "application/json"
    };
  }

  async function icuTestConnection(athleteId, apiKey) {
    const id = (athleteId || "0").trim();
    const res = await fetch(`${ICU_BASE}/athlete/${encodeURIComponent(id)}`, {
      headers: icuHeaders(apiKey)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} — vérifiez votre Athlete ID et Clé API.`);
    return await res.json();
  }

  /* Verify & create the 5 custom wellness fields via /custom-item (exact Intervals.icu v1 spec) */
  async function icuEnsureCustomFields(athleteId, apiKey) {
    const id = (athleteId || "0").trim();
    const headers = icuHeaders(apiKey);
    const listRes = await fetch(`${ICU_BASE}/athlete/${encodeURIComponent(id)}/custom-item`, { headers });
    if (!listRes.ok) throw new Error(`GET /custom-item HTTP ${listRes.status}`);
    const existing = await listRes.json();

    const existingCodes = new Set();
    for (const item of existing || []) {
      if (item.type === "INPUT_FIELD" && item.content?.code) {
        existingCodes.add(item.content.code);
      }
    }

    const metaByCode = {
      CGMNuit:        { aggregate: "AVERAGE", icon: "mdi-weather-night",    color: "#141413" },
      CGMCV:          { aggregate: "AVERAGE", icon: "mdi-chart-bell-curve", color: "#1D54B8" },
      ScoreGI:        { aggregate: "MAX",     icon: "mdi-stomach",          color: "#E04624" },
      GlucidesVeloGH: { aggregate: "AVERAGE", icon: "mdi-bike",             color: "#1B7A4E" },
      GlucidesJour:   { aggregate: "SUM",     icon: "mdi-food-apple",       color: "#C9820B" }
    };

    const report = [];
    for (const spec of CUSTOM_FIELDS_SPEC) {
      if (existingCodes.has(spec.code)) {
        report.push({ code: spec.code, status: "exists" });
        continue;
      }
      const m = metaByCode[spec.code] || { aggregate: "AVERAGE", icon: "mdi-chart-line", color: "#141413" };
      const payload = {
        type: "INPUT_FIELD",
        visibility: "PRIVATE",
        name: spec.name,
        description: spec.description,
        image: null,
        content: {
          code: spec.code,
          type: "numeric",
          aggregate: m.aggregate,
          units: spec.units,
          min: spec.min ?? null,
          max: spec.max ?? null,
          icon: m.icon,
          color: m.color,
          gauge: false,
          prefix: "",
          suffix: "",
          convert: "",
          link: "",
          script: null,
          example: ""
        }
      };

      const postRes = await fetch(`${ICU_BASE}/athlete/${encodeURIComponent(id)}/custom-item`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload)
      });
      if (postRes.ok) {
        report.push({ code: spec.code, status: "created" });
      } else {
        const txt = await postRes.text();
        report.push({ code: spec.code, status: "error", detail: `HTTP ${postRes.status}: ${txt.slice(0, 120)}` });
      }
    }
    return report;
  }

  /* Push daily CGM & GI wellness summary to Intervals.icu with safe 422 fallback to comments */
  async function icuPushDailyWellness(athleteId, apiKey, dateKey, metrics) {
    const id = (athleteId || "0").trim();
    const headers = icuHeaders(apiKey);
    const url = `${ICU_BASE}/athlete/${encodeURIComponent(id)}/wellness/${dateKey}`;

    // Read existing day comments so we append non-destructively
    let existingComments = "";
    try {
      const getRes = await fetch(url, { headers });
      if (getRes.ok) {
        const cur = await getRes.json();
        existingComments = cur?.comments || "";
      }
    } catch (_) {}

    const tagLine = `[GlycoLab] GNB:${metrics.CGMNuit ?? "-"} | CV:${metrics.CGMCV ?? "-"}% | GI:${metrics.ScoreGI ?? 0}/5 | Vélo:${metrics.GlucidesVeloGH ?? 0}g/h | Jour:${metrics.GlucidesJour ?? 0}g`;
    const cleanedPrev = existingComments
      .split("\n")
      .filter((l) => !l.trim().startsWith("[GlycoLab]"))
      .join("\n")
      .trim();
    const mergedComments = cleanedPrev ? `${cleanedPrev}\n${tagLine}` : tagLine;

    const fullPayload = { comments: mergedComments };
    for (const k of ["CGMNuit", "CGMCV", "ScoreGI", "GlucidesVeloGH", "GlucidesJour"]) {
      if (metrics[k] !== null && metrics[k] !== undefined && !Number.isNaN(metrics[k])) {
        fullPayload[k] = metrics[k];
      }
    }

    const putRes = await fetch(url, {
      method: "PUT",
      headers,
      body: JSON.stringify(fullPayload)
    });

    if (putRes.ok) {
      return { ok: true, mode: "full", message: "Champs Wellness + résumé synchronisés sur Intervals.icu." };
    }

    const errTxt = await putRes.text();
    if (putRes.status === 422) {
      // Fallback: push at least the comment so data is saved while clearly warning about missing custom fields
      await fetch(url, {
        method: "PUT",
        headers,
        body: JSON.stringify({ comments: mergedComments })
      });
      return {
        ok: false,
        mode: "fallback-comment",
        message: `Champs personnalisés non reconnus (HTTP 422 : ${errTxt.slice(0, 140)}). Résumé enregistré dans comments — cliquez sur « Créer / Vérifier les 5 champs ».`
      };
    }
    throw new Error(`PUT Wellness HTTP ${putRes.status}: ${errTxt.slice(0, 140)}`);
  }

  /* Sync Wellness, Rides (+ multi-sensor streams for latest rides), and Planned J+1/J+2 Events */
  async function icuSyncAll(athleteId, apiKey, oldestDate, newestDate, opts = {}) {
    const id = (athleteId || "0").trim();
    const headers = icuHeaders(apiKey);

    const plus2 = window.GlycoCGM.toDateKey(new Date(newestDate + "T12:00:00").getTime() + 3 * 86400000);

    const [wellRes, actRes, evtRes] = await Promise.all([
      fetch(`${ICU_BASE}/athlete/${encodeURIComponent(id)}/wellness?oldest=${oldestDate}&newest=${newestDate}`, { headers }),
      fetch(`${ICU_BASE}/athlete/${encodeURIComponent(id)}/activities?oldest=${oldestDate}&newest=${newestDate}`, { headers }),
      fetch(`${ICU_BASE}/athlete/${encodeURIComponent(id)}/events?oldest=${newestDate}&newest=${plus2}`, { headers })
    ]);

    if (!wellRes.ok) throw new Error(`Wellness GET HTTP ${wellRes.status}`);
    const wellArr = await wellRes.json();
    const actArr = actRes.ok ? await actRes.json() : [];
    const evtArr = evtRes.ok ? await evtRes.json() : [];

    // Map Wellness
    const wellnessMap = {};
    for (const w of wellArr || []) {
      const dk = w.id || w.date;
      if (!dk) continue;
      wellnessMap[dk] = {
        date: dk,
        hrv: w.hrv ?? w.rmssd ?? null,
        rhr: w.restingHR ?? null,
        handgripG: w.HandgripGauche ?? w.handgrip_left ?? null,
        handgripD: w.HandgripDroit ?? w.handgrip_right ?? null,
        wbltG: w.WBLTG ?? null,
        wbltD: w.WBLTD ?? null,
        spo2Min: w.spO2 ?? null,
        sleepScore: w.sleepScore ?? null
      };
    }

    // Vélo uniquement, trié du plus ancien au plus récent (l'API renvoie l'ordre inverse)
    const rideActs = (actArr || []).filter((a) =>
      /ride|cycling|velo|gravel|mtb/i.test(a.type || "") && (a.moving_time || 0) >= 600
    ).sort((x, y) => String(x.start_date_local).localeCompare(String(y.start_date_local)));
    const [cgmFrom, cgmTo] = opts.cgmRange || [0, 0];
    const have = opts.haveStreams || new Set();

    const syncedRides = [], streamErrors = [];
    for (let i = 0; i < rideActs.length; i++) {
      const a = rideActs[i];
      const startLocal = a.start_date_local || "";
      const dk = startLocal.slice(0, 10);
      const stTime = startLocal.slice(11, 16) || "09:00";
      const durMin = Math.round((a.moving_time || 0) / 60);
      const measuredKj = Math.round((a.icu_joules || a.joules || 0) / 1000);
      const manual = !measuredKj && !(a.stream_types || []).length;
      const kj = measuredKj || (a.icu_average_watts ? Math.round((a.icu_average_watts * (a.moving_time || 0)) / 1000) : 0);
      const startTs = new Date(startLocal.slice(0, 19)).getTime();
      const elapsedMin = Math.max(a.elapsed_time || 0, a.moving_time || 0) / 60;
      const np = Math.round(a.icu_weighted_avg_watts || a.weighted_average_watts || a.average_watts || 0);
      const intensity = a.icu_intensity || 0;
      const zone = intensity >= 88 ? "SV2/PMA" : (intensity >= 74 ? "Tempo" : (intensity >= 58 ? "Z2" : "Train Low"));

      // Flux détaillés : sorties couvertes par le capteur, à défaut les 4 dernières
      let stream = [];
      let maxCoreTemp = null;
      const covered = cgmTo > cgmFrom && startTs < cgmTo && startTs + elapsedMin * 60000 > cgmFrom;
      if (a.id && !manual && !have.has(a.id) && (covered || i >= rideActs.length - 4)) {
        try {
          // Un seul type inconnu du compte et Intervals.icu refuse tout (HTTP 422) : redemander alors sans filtre
          const stUrl = `${ICU_BASE}/activity/${encodeURIComponent(a.id)}/streams.json`;
          let stRes = await fetch(`${stUrl}?types=time,watts,heartrate,core_temperature,dfa_a1,tidal_volume_min,respiration`, { headers });
          if (stRes.status === 422) stRes = await fetch(stUrl, { headers });
          if (!stRes.ok) streamErrors.push(`${dk} : HTTP ${stRes.status}`);
          else {
            const stData = await stRes.json();
            const byType = {};
            if (Array.isArray(stData)) {
              stData.forEach((s) => { byType[s.type] = s.data || []; });
            } else {
              Object.assign(byType, stData);
            }
            const tArr = byType.time || [];
            const all = { watts: byType.watts, ve: byType.tyme_minute_volume || byType.tidal_volume_min, rf: byType.tyme_breathing_rate || byType.respiration, coreTemp: byType.core_temperature, dfa: byType.dfa_a1, hr: byType.heartrate };
            for (const v of all.coreTemp || []) if (v != null && (maxCoreTemp == null || v > maxCoreTemp)) maxCoreTemp = v;
            if (maxCoreTemp != null) maxCoreTemp = +Number(maxCoreTemp).toFixed(2);

            // Moyenne par tranche (temps réel écoulé, pauses comprises) au lieu d'un point isolé
            const totalSec = tArr[tArr.length - 1] || 0;
            const binSec = Math.max(60, Math.ceil(totalSec / 180 / 60) * 60);
            const bins = new Map();
            for (let k = 0; k < tArr.length; k++) {
              const b = Math.floor((tArr[k] || 0) / binSec);
              let o = bins.get(b);
              if (!o) { o = {}; bins.set(b, o); }
              for (const key of Object.keys(all)) {
                const v = all[key] && all[key][k];
                if (v == null || Number.isNaN(Number(v))) continue;
                const c = o[key] || (o[key] = [0, 0]);
                c[0] += Number(v); c[1]++;
              }
            }
            for (const [b, o] of bins) {
              const avg = (key, d) => (o[key] ? +(o[key][0] / o[key][1]).toFixed(d) : null);
              const sec = (b + 0.5) * binSec;
              stream.push({ min: Math.round(sec / 60), ts: startTs + sec * 1000, watts: avg("watts", 0), ve: avg("ve", 0), rf: avg("rf", 0), coreTemp: avg("coreTemp", 2), dfa: avg("dfa", 2), hr: avg("hr", 0) });
            }
          }
        } catch (e) { streamErrors.push(`${dk} : ${e.message}`); }
      }

      syncedRides.push({
        id: `icu_${a.id}`,
        icuId: a.id,
        date: dk,
        startTime: stTime,
        startTs,
        elapsedMin: +elapsedMin.toFixed(1),
        manual,
        icuCarbsG: a.carbs_ingested ?? null,
        carbsUsed: a.carbs_used ?? null,
        ftp: a.icu_ftp ?? null,
        icuRpe: a.icu_rpe ?? null,
        name: a.name || "Sortie Intervals.icu",
        durationMin: durMin,
        kj,
        np,
        zone,
        maxCoreTemp,
        stream
      });
    }

    // Map Planned Workouts (J+1 / J+2)
    const plannedEvents = (evtArr || [])
      .filter((e) => e.category === "WORKOUT" && e.start_date_local)
      .map((e) => {
        const durMin = Math.round((e.moving_time || 5400) / 60);
        const estKj = e.joules ? Math.round(e.joules / 1000) : Math.round(durMin * 14);
        return {
          date: e.start_date_local.slice(0, 10),
          name: e.name || "Séance planifiée",
          estimatedKj: estKj,
          intensity: estKj >= 2600 ? "High" : "Moderate"
        };
      });

    return { wellnessMap, syncedRides, plannedEvents, streamErrors };
  }

  /* ---------------- 1 bis. JUGGLUCO, SERVEUR LOCAL DU TÉLÉPHONE ----------------
     GET /x/stream : même tableau que l'export « Flux ». Le serveur autorise les requêtes d'autres origines. */
  async function jugglucoFetch(baseUrl, secret, sinceTs) {
    const base = (baseUrl || "http://127.0.0.1:17580").trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s/]+/.test(base)) throw new Error("Adresse Juggluco invalide.");
    const now = Math.floor(Date.now() / 1000);
    const start = Math.max(Math.floor((sinceTs || 0) / 1000), now - 35 * 86400);
    const token = (secret || "").trim();
    const url = `${base}/x/stream?header&mg/dL&starttime=${start}&endtime=${now + 60}${token ? "&token=" + encodeURIComponent(token) : ""}`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      // Chrome 142+ : déclare la cible locale, sinon la page https ne peut pas lire une adresse http
      const host = new URL(base).hostname;
      const space = /^(localhost|127\.|\[?::1)/.test(host) ? "loopback" : "local";
      const res = await fetch(url, { signal: ctl.signal, cache: "no-store", targetAddressSpace: space });
      if (res.status === 403) throw new Error("Juggluco refuse l'accès : vérifiez le secret.");
      if (!res.ok) throw new Error(`Juggluco a répondu HTTP ${res.status}.`);
      return await res.text();
    } catch (e) {
      if (e.name === "AbortError") throw new Error("Juggluco n'a pas répondu en 20 s.");
      if (e instanceof TypeError && /\/\/(localhost|127\.)/.test(base) && !/Android/i.test(navigator.userAgent)) throw new Error("Page ouverte sur un ordinateur : 127.0.0.1 désigne cet ordinateur, pas le téléphone. Mettez l'adresse Wi-Fi du téléphone (http://192.168.x.x:17580) après avoir décoché « Local seulement » dans Juggluco, ou importez l'export « Flux ».");
      if (e instanceof TypeError) throw new Error("Juggluco injoignable. Ouvrez GlycoLab sur le téléphone du capteur, serveur web activé, et acceptez la demande de Chrome.");
      throw e;
    } finally { clearTimeout(timer); }
  }

  /* ---------------- 1 ter. CE QU'UN CHAMP CONNECT IQ OBTIENDRAIT DE JUGGLUCO ----------------
     Même adresse que les champs du commerce, sans secret : ils n'ont en général pas de réglage pour l'envoyer.
     200 : lisible. 403 : secret exigé. Échec réseau : serveur arrêté, ou navigateur seul bloqué. */
  async function edgeCheck(baseUrl, now = Date.now()) {
    const base = (baseUrl || "http://127.0.0.1:17580").replace(/\/+$/, "");
    if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(base)) return { ok: false, message: "À lancer sur le téléphone relié à l'Edge, avec l'adresse 127.0.0.1 : c'est la seule que Garmin accepte sans https." };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(`${base}/sgv.json?brief_mode=Y&count=2`, { signal: ctl.signal, cache: "no-store", targetAddressSpace: "loopback" });
      if (res.status === 403) return { ok: false, code: 403, message: "Juggluco exige le secret. Un champ qui ne sait pas l'envoyer restera vide : voir les deux réglages possibles ci-dessus." };
      if (!res.ok) return { ok: false, message: `Juggluco a répondu HTTP ${res.status}.` };
      const last = (await res.json())[0];
      if (!last || !(last.sgv > 0)) return { ok: false, message: "Juggluco répond, mais sans mesure récente." };
      const age = Math.round((now - Number(last.date)) / 60000);
      return { ok: age <= 15, message: `Juggluco donne ${Math.round(last.sgv)} mg/dL, mesuré il y a ${age} min. ${age <= 15 ? "Un champ sans secret peut le lire ; reste à vérifier sur l'Edge." : "Trop ancien : vérifiez la liaison avec le capteur."}` };
    } catch (e) {
      return { ok: false, message: e.name === "AbortError" ? "Juggluco n'a pas répondu en 15 s." : "Pas de réponse lisible. Soit le serveur web est arrêté, soit Chrome n'a pas l'autorisation, soit « Local seulement » est coché sans secret : dans ce dernier cas l'Edge peut lire, mais pas GlycoLab." };
    } finally { clearTimeout(timer); }
  }

  /* ---------------- 2. GITHUB GIST PRIVATE SYNC (PIXEL 7 <-> PC) ---------------- */
  async function gistPush(token, gistId, stateSnapshot) {
    const headers = {
      "Authorization": `Bearer ${token.trim()}`,
      "Accept": "application/vnd.github+json",
      "Content-Type": "application/json"
    };
    const body = {
      description: "GlycoLab 30 — Sync Privée Pixel 7 <-> PC",
      public: false,
      files: {
        "glycolab30-state.json": {
          content: JSON.stringify(stateSnapshot)
        }
      }
    };
    const url = gistId
      ? `https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`
      : "https://api.github.com/gists";
    const res = await fetch(url, {
      method: gistId ? "PATCH" : "POST",
      headers,
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error(`GitHub Gist HTTP ${res.status}`);
    const data = await res.json();
    return { gistId: data.id, updatedAt: data.updated_at };
  }

  async function gistPull(token, gistId) {
    if (!gistId) throw new Error("Gist ID manquant.");
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`, {
      headers: {
        "Authorization": `Bearer ${token.trim()}`,
        "Accept": "application/vnd.github+json"
      }
    });
    if (!res.ok) throw new Error(`GitHub Gist HTTP ${res.status}`);
    const data = await res.json();
    const file = data.files?.["glycolab30-state.json"];
    if (!file || !file.content) throw new Error("Fichier glycolab30-state.json absent du Gist.");
    return JSON.parse(file.content);
  }

  /* ---------------- 2 bis. LIAISON AUTOMATIQUE TÉLÉPHONE ↔ PC ----------------
     Un second fichier du même Gist, fusionné et jamais écrasé : mesures, prises, réponses, notes de sortie. */
  const LINK_FILE = "glycolab-liaison.json";
  const ghHeaders = (token) => ({ "Authorization": `Bearer ${token.trim()}`, "Accept": "application/vnd.github+json", "Content-Type": "application/json" });
  async function linkPull(token, gistId) {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`, { headers: ghHeaders(token), cache: "no-store" });
    if (!res.ok) throw new Error(`Liaison : GitHub HTTP ${res.status}`);
    const file = (await res.json()).files?.[LINK_FILE];
    if (!file) return null;
    // Au-delà de 1 Mo, l'API tronque le contenu : lire l'adresse brute
    const text = file.truncated ? await (await fetch(file.raw_url, { cache: "no-store" })).text() : file.content;
    return JSON.parse(text);
  }
  async function linkPush(token, gistId, payload) {
    const res = await fetch(gistId ? `https://api.github.com/gists/${encodeURIComponent(gistId.trim())}` : "https://api.github.com/gists", {
      method: gistId ? "PATCH" : "POST", headers: ghHeaders(token),
      body: JSON.stringify({ ...(gistId ? {} : { description: "GlycoLab : liaison téléphone et PC", public: false }), files: { [LINK_FILE]: { content: JSON.stringify(payload) } } })
    });
    if (!res.ok) throw new Error(`Liaison : GitHub HTTP ${res.status}`);
    return (await res.json()).id;
  }

  /* ---------------- 3. GEMINI API COACH & MEAL ESTIMATOR ---------------- */
  const GEMINI_MODELS_CACHE_KEY = "SPORT_HUB_GEMINI_MODELS_V1";
  const GEMINI_MODELS_TTL_MS = 24 * 60 * 60 * 1000;
  const GEMINI_FALLBACK_MODELS = Object.freeze([
    "gemini-4-hydrogen",
    "gemini-4-argon",
    "gemini-3.8-flash",
    "gemini-3-flash",
    "gemini-2.5-flash"
  ]);
  const EXCLUDED_MODEL_RE = /(?:nano[\s_-]?banana|imagen|veo|tts|audio|embedding|aqa|deep[\s_-]?research|antigravity|computer[\s_-]?use|robotics|lyria|gemma|learnlm|exp[\s_-]?image|image[\s_-]?generation|native[\s_-]?audio|live-)/i;
  const FAMILY_RANKS = [
    ["hydrogen", 60],
    ["argon", 55],
    ["carbon", 50],
    ["ultra", 48],
    ["pro", 45]
  ];

  function getFallbackGeminiModels() {
    return GEMINI_FALLBACK_MODELS.map((id) => ({ id, displayName: id }));
  }

  function getGeminiFamilyRank(lowerId) {
    for (const [token, rank] of FAMILY_RANKS) {
      if (lowerId.includes(token)) return rank;
    }
    if (lowerId.includes("flash")) {
      return lowerId.includes("lite") ? 30 : 40;
    }
    return 20;
  }

  function scoreGeminiModel(id) {
    const lowerId = id.toLowerCase();
    const match = /^gemini-(\d+)(?:\.(\d+))?(?:-|$)/.exec(lowerId);
    const major = match ? Number(match[1]) : 0;
    const minor = match && match[2] ? Number(match[2]) : 0;
    const familyRank = getGeminiFamilyRank(lowerId);
    const isStable = /(?:^|[-_.])(?:preview|exp(?:erimental)?|latest)(?:[-_.]|\d|$)/.test(lowerId) ? 0 : 1;
    const isDated = /-(?:\d{3}|\d{2}-\d{2,4}|\d{4}-\d{2}-\d{2}|\d{8})$/.test(lowerId) ? 1 : 0;
    return [major, minor, familyRank, isStable, -isDated];
  }

  function compareRankedModels(a, b) {
    for (let i = 0; i < a.tuple.length; i += 1) {
      if (b.tuple[i] !== a.tuple[i]) return b.tuple[i] - a.tuple[i];
    }
    return a.id.localeCompare(b.id);
  }

  function toModelCandidate(raw) {
    const isStr = typeof raw === "string";
    const rawName = isStr ? raw : (raw?.name ?? raw?.id ?? "");
    const id = String(rawName).trim().replace(/^models\//i, "");
    if (!id || !/^gemini-/i.test(id)) return null;
    const methods = !isStr && Array.isArray(raw?.supportedGenerationMethods)
      ? raw.supportedGenerationMethods
      : null;
    if (methods && !methods.includes("generateContent")) return null;
    const rawDisplay = !isStr && typeof raw?.displayName === "string" ? raw.displayName.trim() : "";
    const displayName = rawDisplay || id;
    if (EXCLUDED_MODEL_RE.test(id) || EXCLUDED_MODEL_RE.test(displayName)) return null;
    return {
      id,
      displayName,
      normId: id.toLowerCase(),
      normDisplay: displayName.replace(/\s+/g, " ").toLowerCase(),
      tuple: scoreGeminiModel(id)
    };
  }

  function filterAndRankGeminiModels(rawModels) {
    if (!Array.isArray(rawModels)) return [];
    const candidates = rawModels.map(toModelCandidate).filter(Boolean);
    candidates.sort(compareRankedModels);
    const seenIds = new Set();
    const seenDisp = new Set();
    const ranked = [];
    for (const item of candidates) {
      if (seenIds.has(item.normId) || seenDisp.has(item.normDisplay)) continue;
      seenIds.add(item.normId);
      seenDisp.add(item.normDisplay);
      ranked.push({ id: item.id, displayName: item.displayName });
    }
    return ranked;
  }

  function pickPreferredGeminiModel(models, savedModel = "") {
    const list = Array.isArray(models) && models.length > 0 ? models : getFallbackGeminiModels();
    const ids = list.map((m) => (typeof m === "string" ? m : m?.id)).filter(Boolean);
    const cleanSaved = typeof savedModel === "string" ? savedModel.trim().replace(/^models\//i, "") : "";
    if (cleanSaved && ids.includes(cleanSaved)) return cleanSaved;
    return ids[0] || GEMINI_FALLBACK_MODELS[0];
  }

  function readCachedGeminiModels(allowStale = false) {
    try {
      const raw = localStorage.getItem(GEMINI_MODELS_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.models)) return null;
      if (!allowStale && Date.now() - Number(parsed.updatedAt || 0) > GEMINI_MODELS_TTL_MS) {
        return null;
      }
      const ranked = filterAndRankGeminiModels(parsed.models);
      return ranked.length > 0 ? ranked : null;
    } catch (_) {
      return null;
    }
  }

  async function fetchLiveGeminiModels(apiKey, { forceRefresh = false } = {}) {
    if (!forceRefresh) {
      const cached = readCachedGeminiModels(false);
      if (cached) return cached;
    }
    const cleanKey = typeof apiKey === "string" ? apiKey.trim() : "";
    if (!cleanKey) {
      return readCachedGeminiModels(true) || getFallbackGeminiModels();
    }
    try {
      const collected = [];
      let pageToken = "";
      for (let page = 0; page < 10; page += 1) {
        const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=100${tokenParam}`, {
          method: "GET",
          headers: { "x-goog-api-key": cleanKey }
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data?.models)) collected.push(...data.models);
        pageToken = typeof data?.nextPageToken === "string" ? data.nextPageToken.trim() : "";
        if (!pageToken) break;
      }
      const ranked = filterAndRankGeminiModels(collected);
      if (ranked.length > 0) {
        try {
          localStorage.setItem(GEMINI_MODELS_CACHE_KEY, JSON.stringify({ updatedAt: Date.now(), models: ranked }));
        } catch (_) {}
        return ranked;
      }
    } catch (_) {
      // Hors-ligne ou erreur : repli sur cache ou liste statique
    }
    return readCachedGeminiModels(true) || getFallbackGeminiModels();
  }

  async function geminiCall(apiKey, model, parts, responseMimeType = null) {
    if (!apiKey || !apiKey.trim()) {
      throw new Error("Ajoutez votre clé API Gemini dans l'onglet Labo & Sync (stockée uniquement en local sur votre appareil).");
    }
    const mdl = model || GEMINI_FALLBACK_MODELS[0];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent`;
    const body = {
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.35,
        ...(responseMimeType ? { responseMimeType } : {})
      }
    };
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey.trim()
      },
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Gemini API HTTP ${res.status}: ${txt.slice(0, 180)}`);
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    if (!text) throw new Error("Réponse Gemini vide.");
    return text;
  }

  async function askGeminiCoach(apiKey, model, userQuestion, telemetryContext, athlete) {
    const systemBrief = `Tu es le physiologiste nutrition & endurance de GlycoLab 30 pour un cycliste d'endurance (${athlete.weightKg} kg ; régime : ${athlete.diet} ; capteur : ${athlete.sensor}).
Règles strictes :
- Réponds en français, direct, concret, actionnable (zéro blabla générique, zéro avertissement médical bateau).
- Distingue toujours le mode Repos/Stabilité du mode Effort/Flux (hyperglycémie fonctionnelle normale en SV2/PMA).
- Les repas hors vélo ne sont pas pesés : donne des repères en portions, jamais un total en grammes.
- Distingue ce qui est mesuré, supposé et inconnu ; un capteur CGM est moins précis à l'effort et sous 70 mg/dL.
${athlete.glucoseMeds ? "- PRIORITAIRE : cette personne déclare un diabète ou un traitement qui fait baisser la glycémie. Ne propose ni dose ni ajustement de traitement, ne présente jamais un creux comme anodin, et renvoie ces décisions à son équipe soignante. Cette règle prime sur la consigne de ne pas donner d'avertissement.\n" : ""}${athlete.rebalance ? "- Objectif de cette personne : faire baisser une glycémie qu'elle trouve haute hors effort, sans sous-alimenter l'entraînement. Juge la nuit et les heures hors vélo, pas les pics à l'effort. Ne propose ni régime pauvre en glucides ni sortie à jeun, et ne pose aucun diagnostic : seul un dosage en laboratoire le permet.\n" : ""}- Débits visés par l'athlète : ${athlete.strategy}, à valider palier par palier ; au-delà de 120 g/h, dis que le bénéfice n'est pas démontré.
- Prends en compte la concentration des bidons, les FODMAPs J-1 et le lien digestion GI -> HRV/Handgrip.
Voici les données réelles actuelles de l'athlète (JSON) :
${JSON.stringify(telemetryContext, null, 2)}

Demande de l'athlète : ${userQuestion}`;

    return await geminiCall(apiKey, model, [{ text: systemBrief }]);
  }

  async function estimateMealWithGemini(apiKey, model, textDescription, imageBase64 = null, imageMime = "image/jpeg", diet = "non précisé") {
    const prompt = `Analyse ce repas d'un athlète d'endurance (régime : ${diet}).
Retourne UNIQUEMENT un objet JSON valide avec ces clés exactes :
{
  "name": "Nom court clair en français",
  "carbs": nombre entier en grammes de glucides,
  "protein": nombre entier en grammes de protéines,
  "fat": nombre entier en grammes de lipides,
  "fiber": nombre entier en grammes de fibres,
  "fodmap": "Basse" ou "Moy" ou "Haute",
  "leucineOk": true si protéines >= 28g avec bon profil leucine (œufs, skyr, fromage blanc, soja, pois/riz) sinon false,
  "notes": "1 phrase courte sur la digestibilité pré-vélo ou post-effort"
}
Description utilisateur : ${textDescription || "(voir photo jointe)"}`;

    const parts = [{ text: prompt }];
    if (imageBase64) {
      parts.push({ inline_data: { mime_type: imageMime, data: imageBase64 } });
    }
    const raw = await geminiCall(apiKey, model, parts, "application/json");
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    return JSON.parse(cleaned);
  }

  return {
    CUSTOM_FIELDS_SPEC,
    GEMINI_FALLBACK_MODELS,
    filterAndRankGeminiModels,
    pickPreferredGeminiModel,
    fetchLiveGeminiModels,
    icuTestConnection,
    icuEnsureCustomFields,
    icuPushDailyWellness,
    icuSyncAll,
    jugglucoFetch,
    edgeCheck,
    linkPull,
    linkPush,
    gistPush,
    gistPull,
    askGeminiCoach,
    estimateMealWithGemini
  };
})();


