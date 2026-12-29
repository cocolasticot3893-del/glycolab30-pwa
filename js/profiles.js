/* ==========================================================================
   GLYCOLAB — PROFILS (plusieurs personnes sur un même navigateur)
   Le profil principal garde la clé historique : aucune migration, et PhysioPulse
   continue de la lire. Chaque autre profil a sa propre clé et n'accède jamais au
   coffre partagé de Sport Hub, qui contient les identifiants du principal.
   ========================================================================== */

window.GlycoProfiles = (function () {
  const REGISTRY = "glycolab_profiles_v1";
  const MAIN = "principal";
  const MAIN_KEY = "glycolab_state_v2";

  const DIETS = {
    "": "non précisé",
    omni: "omnivore",
    peu: "peu de viande et de poisson",
    vege: "végétarien",
    vegan: "végétalien"
  };
  /* Points de départ d'un nouveau profil : de 30 à 90 g/h selon la durée, à relever palier par palier */
  const START_STRATEGY = { courte: 45, longue: 60, tempo: 60, intense: 75, max: 90 };

  const store = () => window.localStorage;
  const keyOf = (id) => (id === MAIN ? MAIN_KEY : `${MAIN_KEY}::${id}`);

  function read() {
    let reg = null;
    try { reg = JSON.parse(store().getItem(REGISTRY) || "null"); } catch { /* registre illisible : repartir du principal */ }
    const others = (Array.isArray(reg?.list) ? reg.list : []).filter((p) => p && /^p[a-z0-9]+$/.test(p.id)).map((p) => ({ id: p.id, name: String(p.name || "Sans nom") }));
    const main = (Array.isArray(reg?.list) ? reg.list : []).find((p) => p?.id === MAIN);
    const list = [{ id: MAIN, name: String(main?.name || "") }, ...others];
    return { active: list.some((p) => p.id === reg?.active) ? reg.active : MAIN, list };
  }
  const write = (reg) => store().setItem(REGISTRY, JSON.stringify(reg));

  const label = (p) => p.name || "Profil principal";
  function activate(id) {
    const reg = read();
    if (!reg.list.some((p) => p.id === id)) throw new Error("Profil inconnu.");
    write({ ...reg, active: id });
  }
  function rename(id, name) {
    const reg = read();
    const p = reg.list.find((x) => x.id === id);
    if (p) { p.name = String(name || "").trim().slice(0, 40); write(reg); }
  }
  /* Crée un profil vide sans l'ouvrir ; un nom déjà pris est refusé */
  function create(name) {
    const clean = String(name || "").trim().slice(0, 40);
    if (!clean) throw new Error("Donnez un nom au profil.");
    const reg = read();
    if (reg.list.some((p) => label(p).toLowerCase() === clean.toLowerCase())) throw new Error("Ce nom est déjà utilisé.");
    const id = "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    reg.list.push({ id, name: clean });
    write(reg);
    return id;
  }
  function remove(id) {
    if (id === MAIN) throw new Error("Le profil principal ne se supprime pas.");
    const reg = read();
    store().removeItem(keyOf(id));
    write({ active: reg.active === id ? MAIN : reg.active, list: reg.list.filter((p) => p.id !== id) });
  }

  /* ---------- Un capteur n'appartient qu'à une personne ---------- */
  const sidsOf = (points) => new Set((points || []).map((p) => p.sid).filter(Boolean));
  function storedSids(id) {
    try {
      const s = JSON.parse(store().getItem(keyOf(id)) || "null");
      if (!s || s.isDemo) return new Set();
      return new Set([...(s.cgmPacked || []), ...(s.cgmPoints || [])].map((r) => r.sid).filter(Boolean));
    } catch { return new Set(); }
  }
  /* Profil de cet appareil qui possède déjà un des capteurs reçus, sinon null */
  function ownerOf(incoming, ownPoints, activeId) {
    const own = sidsOf(ownPoints);
    const fresh = [...sidsOf(incoming)].filter((s) => !own.has(s));
    if (!fresh.length) return null;
    for (const p of read().list) {
      if (p.id === activeId) continue;
      const theirs = storedSids(p.id);
      if (fresh.some((s) => theirs.has(s))) return p;
    }
    return null;
  }
  /* Raison de croire que deux jeux de données viennent de deux personnes, sinon "" */
  function mismatch(a, b) {
    const na = String(a.name || "").trim().toLowerCase(), nb = String(b.name || "").trim().toLowerCase();
    if (na && nb && na !== nb) return `ces données portent le nom « ${b.name} », pas « ${a.name} »`;
    const sa = sidsOf(a.points), sb = sidsOf(b.points);
    if (sa.size && sb.size && ![...sa].some((s) => sb.has(s))) return "aucun capteur en commun avec ce profil";
    return "";
  }

  return { MAIN, DIETS, START_STRATEGY, read, keyOf, label, activate, rename, create, remove, sidsOf, ownerOf, mismatch };
})();
