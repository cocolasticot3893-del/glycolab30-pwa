# GlycoLab 30 — Pilotage FreeStyle Libre 2, Volumes & Digestion

Application PWA dual-device (**Pixel 7** rapide au pouce ↔ **PC** workbench analytique multi-capteurs) conçue pour maximiser un test de 30 jours (2 capteurs FreeStyle Libre 2 : 4j Baseline + 21j Bloc Vélo + 5j Surcompensation).

## Fonctionnalités clés

- **Esthétique Swiss Bio-Atelier + Cockpit Nocturne** (bascule 1 clic `◐`).
- **Nettoyage biophysique FreeStyle Libre 2** : exclusion automatique rodage J1 & J15, détection/filtrage des *compression lows* nocturnes, projection *Lag Time* (+12 min), séparation **Nuit Profonde (02h–05h)** vs **Effet de l'Aube (05h30–08h)**.
- **6 Modules WorldTour intégrés** :
  1. Réservoir de Glycogène roulant 48h couplé au planning J+1/J+2 (Intervals.icu `GET /events`).
  2. Concentration des bidons (**Osmolalité %**) + Pesée Avant/Après pour taux de sudation réel (L/h).
  3. Audit **Freins Gastriques 12–24h** (tag express Fibres/FODMAPs corrélé au GI vélo du lendemain).
  4. Suivi Caféine (mg) + découpage Nuit vs Aube.
  5. Superposition Multi-Capteurs PC : **CGM + Lag +12m + Watts + TymeWear ($\dot{V}_E/R_f$) + CORE ($T_{\text{core}}$) + DFA $\alpha_1$**.
  6. Disponibilité Énergétique **EA 7 jours** (kcal/kg FFM) + suivi **Protéines/Leucine** (sans viande).
- **Système Évolutif en Boucle Fermée** : 4 boucles d'auto-calibration transparentes (GNB personnelle, plafond digestif vélo $G_{\text{gut}}$ + seuil thermique GI, classification empirique des repas, cartes de propositions à valider + **Passeport Métabolique J30** exportable en Markdown).
- **Aide contextuelle (`?`)** intégrée sur chaque métrique + **Coach IA Gemini (`✦`)** connecté à vos données réelles (analyse journée/sortie/digestion + estimation macros & FODMAPs par texte ou photo).
- **Connectivité complète** : import auto-détecté **Juggluco (1 min)** / **LibreView (15 min)** / **xDrip+**, API **Intervals.icu** (sync 30j + streams + création/push des 5 champs custom sans underscore), et sync privée **Pixel 7 ↔ PC** via GitHub Gist secret.

## Déploiement rapide (2 minutes)

1. Décompressez `glycolab30-pwa.zip` dans un dossier local (ex. `C:\Users\alexi\glycolab30-pwa`).
2. Lancez PowerShell dans ce dossier et exécutez :
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\deploy-glycolab30.ps1
   ```
   *(Crée automatiquement les 5 champs Wellness dans Intervals.icu et pousse sur GitHub Pages.)*
3. Activez **GitHub Pages** (`Settings → Pages → Branch: main / root`).
4. Ouvrez l'URL sur Chrome (Pixel 7) → **Ajouter à l'écran d'accueil**, et ouvrez la même URL sur votre PC.
5. Cliquez sur **▶ Charger Démo 14j** pour tester toutes les courbes immédiatement avant la pose du capteur #1.
