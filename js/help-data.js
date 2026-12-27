/* ==========================================================================
   GLYCOLAB 30 — CONTEXTUAL HELP DICTIONARY, 5 PROTOCOLS & PRESET MEAL LIBRARY
   ========================================================================== */

window.GlycoHelp = {
  topics: {
    gnb: {
      title: "GNB — Glycémie Nocturne Basale (02h–05h)",
      summary: "Votre ancre métabolique hors digestion et hors réveil.",
      body: `
        <p>La <strong>GNB</strong> est la moyenne filtrée de votre glycémie entre <strong>02h00 et 05h00</strong> du matin — après la digestion du dîner et avant la montée hormonale du réveil (<em>Effet de l'Aube</em> entre 05h30 et 08h00).</p>
        <ul>
          <li><strong>Cible optimale :</strong> 75 à 90 mg/dL, ligne plate (variation &lt; 5 mg/dL/h).</li>
          <li><strong>Nuit basse (&lt; 72 mg/dL) :</strong> déplétion hépatique. Le corps sécrète du cortisol/adrénaline la nuit, ce qui écrase votre HRV et votre Handgrip au réveil.</li>
          <li><strong>Nuit haute (&gt; 98 mg/dL) :</strong> dîner trop tardif (&lt; 3h avant coucher), stress nerveux ou début de résistance insulinique transitoire.</li>
        </ul>
        <p><strong>Action :</strong> Si la GNB décroche de ±10 mg/dL vs votre baseline personnelle, ajustez la recharge post-sortie ou avancez le dîner.</p>
      `
    },
    dawn: {
      title: "Nuit Profonde (02h–05h) vs Effet de l'Aube (05h30–08h)",
      summary: "Pourquoi la glycémie monte avant même de manger.",
      body: `
        <p>Entre 05h30 et 08h00, le pic naturel de <strong>cortisol</strong> (CAR) demande au foie de libérer du glucose pour préparer le réveil. C'est l'<em>Effet de l'Aube</em>.</p>
        <p>GlycoLab 30 sépare automatiquement ces deux fenêtres afin que votre montée matinale normale ne fausse jamais votre baseline nocturne (GNB).</p>
      `
    },
    cv: {
      title: "CV% — Variabilité Glycémique",
      summary: "Mesure la stabilité de votre flux énergétique sur 24h.",
      body: `
        <p>Formule : <code>CV% = (Écart-type σ / Moyenne μ) × 100</code>.</p>
        <ul>
          <li><strong>Repos / Baseline :</strong> cible <strong>&lt; 15 %</strong> (métabolisme calme, pas de montagnes russes).</li>
          <li><strong>Journée vélo intense :</strong> une montée à 140–165 mg/dL en SV2/PMA est <strong>fonctionnelle et souhaitable</strong> ; le CV% peut naturellement atteindre 18–20 %.</li>
          <li><strong>Alerte Semaine 3 (&gt; 22 %) :</strong> combinée à des pics repas longs, signale une fatigue mitochondriale (paradoxe de Flockhart).</li>
        </ul>
      `
    },
    lag: {
      title: 'Extrapolation +12 min',
      summary: 'Désactivée par défaut : elle ajoute du bruit.',
      body: `<p>Le liquide interstitiel suit le sang avec retard. Prolonger la pente de 12 min semble logique, mais testé sur 14 000 mesures réelles à la minute, le calcul prédit la valeur à +12 min avec une erreur de 25 mg/dL, contre 17 mg/dL en gardant simplement la dernière mesure.</p><p>Pour décider en selle, regardez la valeur et la flèche de tendance, pas une projection.</p>`
    },
    compression: {
      title: 'Creux de compression et signal suspect',
      summary: 'Un creux abrupt des deux côtés est rarement physiologique.',
      body: `<p>Dormir sur le bras du capteur fait chuter la mesure sans que le sang ne bouge. Dans une étude sur 72 porteurs de capteurs, ces artefacts duraient 45 min en médiane, pour 24 mg/dL (Facchinetti 2016, doi 10.1089/dia.2015.0250).</p><p>L\'application écarte la nuit les creux sous 80 mg/dL dont la remontée dépasse 3,5 mg/dL par minute, et signale à toute heure les variations d\'au moins 9 mg/dL par minute. C\'est une présomption : seule une glycémie au doigt tranche.</p>`
    },
    tank48: {
      title: "Réservoir de Glycogène Roulant 48h (FFTWR)",
      summary: "La méthode WorldTour : manger pour le travail d'aujourd'hui ET de demain.",
      body: `
        <p>Une sortie de 3 500–4 500 kJ crée une dette glycogénique qui se comble sur <strong>36 à 48 heures</strong>. Inversement, pour un bloc clé demain (SV2/PMA ou sortie longue), le chargement commence dès aujourd'hui.</p>
        <p>GlycoLab estime votre stock relatif (%) en combinant : le déficit de la veille, la dépense mécanique (kJ) et les apports d'aujourd'hui, et vos <strong>séances planifiées J+1 / J+2</strong> importées d'Intervals.icu.</p>
      `
    },
    osmolality: {
      title: "Concentration des bidons (g/100 mL) et sudation",
      summary: "Le premier coupable caché des problèmes digestifs à l'effort.",
      body: `
        <p>Ce pourcentage est une masse de glucides par volume, pas une osmolalité : à concentration égale, une maltodextrine est bien moins osmotique que du glucose.</p>
        <p>La concentration se calcule simplement : <code>(Glucides g/h ÷ Eau totale mL/h) × 100</code> (en incluant les gels si non compensés par de l'eau pure).</p>
        <ul>
          <li><strong>6 à 9 % (Isotonique / optimal) :</strong> vidange gastrique rapide, risque GI minimal.</li>
          <li><strong>10 à 12 % (Zone vigilance) :</strong> nécessite un ratio Glucose:Fructose <strong>1:0,8</strong> (SGLT1 + GLUT5) et un bon gut-training.</li>
          <li><strong>&gt; 12 % (Hypertonique) :</strong> appel d'eau dans l'intestin, risque élevé de <strong>stase gastrique</strong>, ballonnements et crampes.</li>
        </ul>
        <p><strong>Pesée Avant/Après :</strong> pesez-vous nu avant et après la sortie pour calculer votre vrai taux de sudation (L/h) et ajuster votre volume d'eau + sodium (800–1 200 mg/L).</p>
      `
    },
    stasis: {
      title: "Détecteur de Stase Gastrique / Malabsorption",
      summary: "Quand manger plus ne fait plus monter la glycémie.",
      body: `
        <p>Si vous ingérez ≥ 80 g/h mais que votre courbe CGM continue de descendre sous 85 mg/dL (souvent couplée à une température CORE ≥ 38,5 °C ou une sensation d'estomac lourd), le glucose <strong>stagne dans l'estomac</strong> au lieu de passer dans le sang.</p>
        <p><strong>Réflexe clé :</strong> ne rajoutez PAS de gels concentrés. Buvez de l'eau claire + électrolytes, baissez temporairement l'intensité de 10–15 W pour restaurer le flux sanguin intestinal, puis reprenez à concentration plus basse (&lt; 9 %).</p>
      `
    },
    fodmap: {
      title: "Freins Gastriques 12–24h (Fibres, Lipides, FODMAPs)",
      summary: "La digestion sur le vélo se joue dès le dîner de la veille.",
      body: `
        <p>Avec une alimentation peu carnée (légumineuses, céréales complètes, pain au levain complet, oléagineux), un excès de fibres insolubles ou de FODMAPs la veille au soir ralentit la vidange gastrique et favorise ballonnements/urgences en selle le lendemain.</p>
        <p>Le tag express <strong>Fibres/FODMAPs (Basse / Moy / Haute)</strong> permet à GlycoLab de corréler vos repas J-1 avec votre Score GI vélo de J.</p>
      `
    },
    flockhart: {
      title: "Paradoxe de Flockhart (Surcharge / Overreaching)",
      summary: "Le marqueur précoce de surmenage mitochondrial en Semaine 3.",
      body: `
        <p>L'étude de Flockhart et al. (<em>Cell Metabolism</em>) montre que lors d'un bloc excessif, la glycémie présente un double visage paradoxal :</p>
        <ol>
          <li><strong>Au repos / après repas :</strong> résistance insulinique transitoire → pics post-prandiaux anormalement hauts (&gt; +45 mg/dL) et lents à redescendre (&gt; 110 min).</li>
          <li><strong>La nuit &amp; à PMA/SV2 :</strong> GNB nocturne écrasée (&lt; 72 mg/dL) et incapacité à faire monter la glycémie lors des intervalles intenses (épuisement hépatique).</li>
        </ol>
      `
    },
    ea_leucine: {
      title: "Disponibilité Énergétique (EA 7j) & Seuil de Leucine",
      summary: "Sécuriser la récupération tendineuse et musculaire sans viande.",
      body: `
        <p><strong>EA (Energy Availability) :</strong> <code>(Apport kcal - Dépense vélo kJ) ÷ Masse maigre (kg)</code>. Sous <strong>30 kcal/kg FFM</strong> sur plusieurs jours, le corps bascule en économie (baisse HRV, nuits basses, récupération lente). Cible bloc vélo : <strong>≥ 40–45 kcal/kg</strong>.</p>
        <p><strong>Seuil de Leucine (régime peu carné) :</strong> dans les 2h post-séance, visez <strong>30–35 g de protéines</strong> apportant ~3 g de leucine (skyr/fromage blanc, œufs, isolat de soja, ou mélange pois/riz) + 1,0–1,2 g/kg de glucides.</p>
      `
    },
    evo: {
      title: "Moteur Évolutif en Boucle Fermée",
      summary: "Comment l'application apprend votre physiologie au fil des 30 jours.",
      body: `
        <p>GlycoLab ne reste jamais figé sur des moyennes théoriques. À mesure que vous importez vos courbes CGM et notez vos repas/sorties, 4 boucles tournent en continu :</p>
        <ul>
          <li><strong>Boucle 1 :</strong> Recalibre votre vraie GNB personnelle et votre seuil individuel de fringale.</li>
          <li><strong>Boucle 2 :</strong> Ajuste votre plafond digestif vélo <code>G_gut</code> (+10 g/h si GI ≤ 1 et stable ; verrouillage + conseil de concentration si GI ≥ 2 ou stase) et votre seuil thermique GI.</li>
          <li><strong>Boucle 3 :</strong> Classe empiriquement vos repas habituels en <em>Validé</em>, <em>Conditionnel</em> ou <em>Déclencheur</em>.</li>
          <li><strong>Boucle 4 :</strong> Vous soumet des <strong>Propositions d'Évolution</strong> chiffrées (à accepter ou ignorer) et génère votre <strong>Passeport Métabolique J30</strong> pour toute la saison.</li>
        </ul>
      `
    },
    juggluco: {
      title: 'Lire Juggluco',
      summary: 'Lecture directe sur le téléphone, ou import du fichier « Flux ».',
      body: `<p><strong>Direct :</strong> sur le téléphone du capteur, activez le serveur web de Juggluco (menu gauche, Settings, Exchange data, Web server), puis touchez « Lire Juggluco » dans GlycoLab ouvert sur ce même téléphone. Seules les nouvelles mesures sont lues.</p><p><strong>Fichier :</strong> Juggluco, menu gauche, Exporter, Flux. Le numéro de capteur et son âge sont lus dans le fichier : les premières 24 h et la fin nominale à 15 jours sont calculées toutes seules.</p>`
    },
    indices: {
      title: 'Les cinq indices',
      summary: 'Chaque piste est notée de 0 à 100 sur cinq axes. Le plus bas donne l\'action.',
      body: `<ul><li><strong>Validité :</strong> fiabilité de la mesure pour ce constat. Baisse quand le signal est suspect, quand il s\\'agit de valeurs basses, ou quand un jour sans vélo montre presque la même chose.</li><li><strong>Potentiel :</strong> taille de l\\'effet observé, sur une échelle fixe.</li><li><strong>Jouabilité :</strong> facilité d\\'exécution, barème fixé à l\\'avance.</li><li><strong>Sécurité :</strong> absence de risque, barème fixé à l\\'avance.</li><li><strong>Solidité :</strong> borne basse de la probabilité de répétition.</li></ul><p>Le pourcentage affiché est la probabilité de revoir le phénomène à la prochaine occasion, estimée par un modèle bêta-binomial à partir du nombre de fois observé. Il ne dit rien d\\'un gain de performance.</p>`
    },
    multisensor: {
      title: "Diagnostic Différentiel Multi-Capteurs (PC)",
      summary: "Croiser CGM + Watts + TymeWear + CORE + DFA α1.",
      body: `
        <p>En fin de sortie longue (3–5 h), une sensation de fatigue peut avoir 4 origines distinctes. La superposition des flux tranche immédiatement :</p>
        <ul>
          <li><strong>CGM &lt; 85 mg/dL + α1 &lt; 0,75 :</strong> déplétion énergétique / manque de flux glucidique.</li>
          <li><strong>CGM stable (115 mg/dL) + hausse fR / baisse Vt (TymeWear) :</strong> fatigue diaphragmatique ou neuromusculaire (pas un manque de sucre).</li>
          <li><strong>T_core ≥ 38,5 °C + baisse CGM malgré ≥ 80 g/h :</strong> ischémie splanchnique / stase gastrique thermique (et attention au biais chaud +10–15 mg/dL du capteur).</li>
        </ul>
      `
    }
  },

  protocols: [
    {
      id: "T1",
      days: "J2 & J3",
      phase: "Phase 1 — Baseline",
      title: "Test 1 : Phénotypage Post-Prandial & Séquençage A/B",
      objective: "Mesurer votre pic glycémique (ΔGmax), votre temps de retour et l'effet réel du séquençage + marche 10 min.",
      timerMin: 120,
      steps: [
        "J2 matin à jeun : ingérez 1,0 g/kg de glucides (ex. 70 g via flocons d'avoine + lait végétal) en 10 min, puis restez assis 2h.",
        "Loggez le repas avec le tag « Repas Test » et notez votre Score GI.",
        "J3 matin à jeun : même charge glucidique exacte, MAIS précédée 10 min avant par protéines/lipides/fibres (2 œufs ou 200 g skyr + 15 g amandes) + marche active de 10 min à T+15 min.",
        "Comparez J2 vs J3 dans l'onglet Nutrition (Comparateur A/B) : cible ΔGmax < +35 mg/dL, retour ≤ 90 min, zéro crash < basal -10."
      ]
    },
    {
      id: "T2",
      days: "J4 vs J6",
      phase: "Phase 1 → 2A",
      title: "Test 2 : Anti-Hypoglycémie Réactionnelle d'Échauffement",
      objective: "Éliminer définitivement les jambes coupées dans les 20–30 premières minutes sur le vélo.",
      timerMin: 30,
      steps: [
        "Terminez votre dernier repas complet exactement à T-180 min avant le départ.",
        "Zéro glucide rapide entre T-180 min et T-5 min (eau / café noir toléré selon sensibilité).",
        "Prenez votre 1re gorgée de bidon ou gel à T-5 min OU après 5 min de pédalage (dès que les catécholamines bloquent l'insuline).",
        "Vérifiez sur la courbe CGM des 30 premières minutes que la glycémie ne plonge jamais sous 80 mg/dL."
      ]
    },
    {
      id: "T3",
      days: "Sem. 1 & 2 (J5–J18)",
      phase: "Phase 2A/2B — Gut-Training",
      title: "Test 3 : Ramp Test Glucidique (60 → 90 → 110 g/h)",
      objective: "Trouver votre plafond d'oxydation exogène sans inconfort digestif sur sorties de 3h30–4h00.",
      timerMin: 15,
      steps: [
        "Sortie A (3h30–4h, ~70–75 % FTP) : palier 60 g/h en micro-dosing toutes les 15 min. Notez Score GI et pente CGM H3–H4.",
        "Sortie B (profil équivalent) : palier 90 g/h en ratio Glucose:Fructose 1:0,8 (concentration bidon ≤ 10 %). Notez Score GI + pesée avant/après.",
        "Sortie C (si Sortie B GI ≤ 1) : palier 110 g/h en ratio 1:0,8 + 800–1 000 mg Na/L. Maintenez l'apport jusqu'aux 15 dernières minutes.",
        "Validation : le palier optimal garde la glycémie > 105 mg/dL en dernière heure avec GI ≤ 1 et découplage Pa:Hr / Pa:VE < 3,5 %."
      ]
    },
    {
      id: "T4",
      days: "J10 vs J24",
      phase: "Phase 2A vs 2C — Surcharge",
      title: "Test 4 : Réponse Sympatho-Adrénergique à PMA / SV2",
      objective: "Détecter objectivement l'épuisement hépatique et le surmenage en fin de bloc 3 semaines.",
      timerMin: 25,
      steps: [
        "J10 (athlète frais) : sur séance 5×5 min PMA ou 3×12 min SV2, relevez la montée glycémique ΔG induite par l'adrénaline (attendu : +25 à +50 mg/dL).",
        "J24 (fin de Semaine 3 surcharge) : répétez un stimulus comparable.",
        "Diagnostic : si la courbe reste plate ou descend sous 100 mg/dL à RPE 9–10, c'est un signal formel d'épuisement hépatique / surcharge → déclencher décharge + recharge."
      ]
    },
    {
      id: "T5",
      days: "J14 & J26",
      phase: "Phase 2B & Phase 3",
      title: "Test 5 : Cinétique du « Puits Musculaire » Post-Effort",
      objective: "Calibrer la vitesse de resynthèse et vérifier la sensibilité insulinique post-bloc.",
      timerMin: 90,
      steps: [
        "Juste après une sortie > 2 500–3 000 kJ (dans les 30 min), ingérez 1,0–1,2 g/kg de glucides modérés/rapides + 30–35 g protéines haute leucine (sans viande).",
        "Observez la courbe CGM sur 90 min : sur muscle vidé et sain, le pic reste étonnamment modéré et bref.",
        "Si pic prolongé > 160 mg/dL en fin de Semaine 3, réduisez la charge mécanique 48h et fractionnez les glucides (Phase 3)."
      ]
    }
  ],

  /* Low-meat / sans viande endurance athlete preset meal library */
  presetMeals: [
    {
      id: "p_avoine_oeufs",
      name: "Porridge avoine + 2 œufs + amandes",
      category: "Petit-déjeuner",
      carbs: 68, protein: 26, fat: 18, fiber: 9,
      fodmap: "Moy",
      leucineOk: true,
      tags: ["Séquençage"]
    },
    {
      id: "p_levain_skyr",
      name: "Pain au levain + Skyr 250g + miel/banane",
      category: "Petit-déjeuner",
      carbs: 78, protein: 28, fat: 5, fiber: 5,
      fodmap: "Basse",
      leucineOk: true,
      tags: ["Pré-sortie digeste"]
    },
    {
      id: "p_riz_tofu",
      name: "Riz blanc basmati + Tofu mariné + légumes cuits",
      category: "Déjeuner",
      carbs: 92, protein: 32, fat: 14, fiber: 5,
      fodmap: "Basse",
      leucineOk: true,
      tags: ["Pré-bloc 24h", "Séquençage"]
    },
    {
      id: "p_pdt_oeufs",
      name: "Pommes de terre vapeur + 3 œufs + huile olive",
      category: "Dîner",
      carbs: 72, protein: 24, fat: 18, fiber: 6,
      fodmap: "Basse",
      leucineOk: true,
      tags: ["Pré-bloc 24h"]
    },
    {
      id: "p_lentilles_quinoa",
      name: "Quinoa + Lentilles corail + légumes verts",
      category: "Déjeuner",
      carbs: 75, protein: 28, fat: 10, fiber: 14,
      fodmap: "Haute",
      leucineOk: false,
      tags: ["Jours repos / Hors veille bloc"]
    },
    {
      id: "p_recup_shake",
      name: "Shake Récup : Isolat soja/pois-riz + banane + avoine",
      category: "Post-effort",
      carbs: 82, protein: 35, fat: 6, fiber: 5,
      fodmap: "Basse",
      leucineOk: true,
      tags: ["Post-effort 0-2h"]
    },
    {
      id: "p_patate_douce_froid",
      name: "Patate douce refroidie + Tempeh + avocat",
      category: "Dîner",
      carbs: 62, protein: 26, fat: 16, fiber: 10,
      fodmap: "Moy",
      leucineOk: true,
      tags: ["Amidon résistant", "Séquençage"]
    },
    {
      id: "p_skyr_compote",
      name: "Collation Skyr 200g + compote + flocons",
      category: "Collation",
      carbs: 42, protein: 21, fat: 2, fiber: 3,
      fodmap: "Basse",
      leucineOk: true,
      tags: ["Digeste"]
    }
  ]
};
