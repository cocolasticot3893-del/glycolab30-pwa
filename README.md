# GlycoLab 30 — Pilotage FreeStyle Libre 2, Volumes & Digestion

Application PWA dual-device (**Pixel 7** rapide au pouce ↔ **PC** workbench analytique multi-capteurs) conçue pour maximiser un test de 30 jours (2 capteurs FreeStyle Libre 2 : 4j Baseline + 21j Bloc Vélo + 5j Surcompensation).

## Version 2 : courbes et alimentation à l'effort

- **Courbes** : sorties recollées (départs oubliés compris), pic de départ, vagues, dérive, après-effort, nuit suivante, comparés aux jours sans vélo.
- **Ravito en direct** : un bouton par prise, horodatée ; saisie après coup possible.
- **Questions** : l'application demande ce que la courbe ne dit pas (origine d'un pic, ressenti d'un creux). Rien à peser.
- **Tests terrain S1 à S5** : A/B à un seul paramètre, conclusion à partir de 3 sorties par bras.
- **Cinq indices** par piste (validité, potentiel, jouabilité, sécurité, solidité) et probabilité de répétition.
- **Juggluco** : lecture automatique de `http://127.0.0.1:17580/x/stream` sur le téléphone (à l'ouverture puis toutes les 5 min, une fois la première lecture manuelle acceptée), ou import de l'export « Flux ».
- **Hors vélo non pesé** par défaut : repères en portions. Réservoir de glycogène et EA réapparaissent en cochant « Je pèse mes repas » dans Labo.

Tests : `node --test tests/engine.test.mjs`. Données stockées sous `glycolab_state_v2` ; l'ancienne clé v1 est lue une fois et laissée intacte.

## Fonctionnalités clés

- **Esthétique Swiss Bio-Atelier + Cockpit Nocturne** (bascule 1 clic `◐`).
- **Nettoyage biophysique FreeStyle Libre 2** : exclusion automatique des premières 24 h de chaque capteur, détection/filtrage des *compression lows* nocturnes, séparation **Nuit Profonde (02h–05h)** vs **Effet de l'Aube (05h30–08h)**.
- **6 Modules WorldTour intégrés** :
  1. Réservoir de Glycogène roulant 48h couplé au planning J+1/J+2 (Intervals.icu `GET /events`).
  2. Concentration des bidons (**Osmolalité %**) + Pesée Avant/Après pour taux de sudation réel (L/h).
  3. Audit **Freins Gastriques 12–24h** (tag express Fibres/FODMAPs corrélé au GI vélo du lendemain).
  4. Suivi Caféine (mg) + découpage Nuit vs Aube.
  5. Superposition Multi-Capteurs PC : **CGM + Lag +12m + Watts + TymeWear ($\dot{V}_E/R_f$) + CORE ($T_{\text{core}}$) + DFA $\alpha_1$**.
  6. Disponibilité Énergétique **EA 7 jours** (kcal/kg FFM) + suivi **Protéines/Leucine** (sans viande).
- **Système Évolutif en Boucle Fermée** : 4 boucles d'auto-calibration transparentes (GNB personnelle, plafond digestif vélo $G_{\text{gut}}$ + seuil thermique GI, classification empirique des repas, cartes de propositions à valider + **Passeport Métabolique J30** exportable en Markdown).
- **Aide contextuelle (`?`)** intégrée sur chaque métrique + **Coach IA Gemini (`✦`)** connecté à vos données réelles (analyse journée/sortie/digestion + estimation macros & FODMAPs par texte ou photo).
- **Connectivité complète** : import auto-détecté **Juggluco (1 min)** / **LibreView (15 min)** / **xDrip+**, API **Intervals.icu** (sync 30j + streams + création/push des 5 champs custom sans underscore), et liaison **Pixel 7 ↔ PC** par GitHub Gist secret, fusionnée et automatique si elle est activée.

## Déploiement rapide (2 minutes)

1. Décompressez `glycolab30-pwa.zip` dans un dossier local (ex. `C:\Workspace\01_SPORT_BIO\glycolab30-pwa`).
2. Lancez PowerShell dans ce dossier et exécutez :
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\deploy-glycolab30.ps1
   ```
   *(Crée automatiquement les 5 champs Wellness dans Intervals.icu et pousse sur GitHub Pages.)*
3. Activez **GitHub Pages** (`Settings → Pages → Branch: main / root`).
4. Ouvrez l'URL sur Chrome (Pixel 7) → **Ajouter à l'écran d'accueil**, et ouvrez la même URL sur votre PC.
5. Cliquez sur **▶ Charger Démo 14j** pour tester toutes les courbes immédiatement avant la pose du capteur #1.

## Export de la journée
Onglet Courbes : `.md` prêt à coller dans une discussion avec une IA, `.csv` à la minute, copie ou partage Android. Généré par `js/day-export.js`, sans réseau, sans clé ni identifiant.

Le « pack complet » réunit GlycoLab, Intervals.icu et PhysioPulse. Il est fabriqué par `physio-telemetry-pwa/day-pack.js`, chargé depuis la même origine ; sans lui, l'export simple reste disponible.

## Deuxième utilisateur

**Sur son propre téléphone (Android)** : ouvrir la même adresse GlycoLab suffit, les données restent dans son navigateur. Labo > Profils : nom, capteur, régime. Il lui faut son capteur, Juggluco sur ce téléphone, sa clé Intervals.icu et, pour la liaison PC, son propre jeton et son propre Gist.

**Sur un PC partagé** : Labo > Profils > « Ajouter une personne ». Chaque profil a ses données, ses clés et son Gist. Ce n'est pas une protection : aucun mot de passe.

- Le profil principal garde la clé `glycolab_state_v2` ; les autres utilisent `glycolab_state_v2::<id>`. Seul le principal accède au coffre Sport Hub et au pack PhysioPulse.
- Un capteur déjà connu d'un profil est refusé dans un autre. Une liaison sans capteur commun, ou portant un autre nom, s'arrête avant la fusion.
- Un nouvel arrivant démarre à 45, 60, 60, 75 et 90 g/h (courte, longue, tempo, intense, max) : réglage prudent choisi pour l'application, à relever palier par palier.
- Objectif « Rééquilibrer la glycémie hors effort » : ajoute dans Courbes une tendance par blocs de 7 jours, sorties exclues, et adapte directives, questions, constats et tests (E1 à E4 remplacent S3 à S7).
- Ne jamais déposer d'export ni de sauvegarde dans ce dépôt : il est public.

## Glycémie en direct sur Edge 1040

Capteur → Juggluco → `http://127.0.0.1:17580/sgv.json` → Garmin Connect (même téléphone Android) → champ Connect IQ.

1. Juggluco > Settings > Exchange data > Web server : actif.
2. GlycoLab, sur ce téléphone : Labo > « Tester la lecture pour l'Edge ».
3. Installer un champ compatible xDrip / Juggluco (essai conseillé : Glucose Dash Mini), choisir cette source dans ses réglages Garmin Connect, puis l'ajouter à une page de données de l'Edge.
4. Vérifier l'âge de la valeur à l'arrêt, puis sur une sortie courte.

| Réglage Juggluco | GlycoLab | Champ sans secret | Exposition |
|---|---|---|---|
| Secret de 8 caractères ou plus, « Local seulement » coché | oui | non (403) | téléphone seul |
| Sans secret, « Local seulement » décoché | oui | oui | tout le réseau Wi-Fi |
| Sans secret, « Local seulement » coché | non | oui | téléphone seul |

Tableau établi par lecture du code de Juggluco (`watchserver.cpp`, révision 81f5968), pas par essai sur téléphone.
