<div align="center">

<img src="docs/banner.svg" alt="AutoLab — Simulateur d'Automatique Continue" width="720">

**Simulateur interactif d'Automatique Continue** — fidèle au cours de Pr. Chatti (INSAT)

`Next.js 16` · `React 19` · `TypeScript` · `Three.js` · moteur mathématique **sans dépendance** · **566 tests ✔**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmohamedahmedzahi-ai%2Fautolab)

[![Déploiement GitHub Pages](https://github.com/mohamedahmedzahi-ai/autolab/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/mohamedahmedzahi-ai/autolab/actions/workflows/deploy-pages.yml)

[Démo GitHub Pages](https://mohamedahmedzahi-ai.github.io/autolab/) · [Démarrage rapide](#démarrage-rapide) · [Déploiement](#déploiement-gratuit)

</div>

---

**AutoLab** est une application web de simulation en automatique continue, entièrement en
français et fidèle aux notations du cours (D%, m, ω₀, τ, Ti, Td, ke, km…). Elle reprend le
périmètre des logiciels de TP type **D_Syn** (FT, correcteurs, courbes) et va plus loin :
**maquette 3D animée du système réel**, **paramètres réels issus des TD/DS/annales**,
**générateur d'étude complète en 1 clic** et **mode TP guidé à vérification automatique**.

## Fonctionnalités

- **Moteur mathématique complet** (TypeScript pur, zéro dépendance) : fractions rationnelles,
  pôles/zéros (Durand-Kerner), réponses temporelles exactes (1ᵉʳ et 2ᵉ ordre, 3 régimes)
  + RK4 pour le cas général, Bode exact **et asymptotique**, Nyquist, **abaque de Black**
  (iso-modules / iso-phases), marges mφ/mG, tableau de **Routh** avec les cas piégés du cours
  (ligne nulle → polynôme auxiliaire → ±jω), K critique par dichotomie, tableau des erreurs
  statiques (classe 0/1/2), retard de transport e^(−Tr·p).
- **Correcteurs** : P, I, PI, PD, PID (formes mixte / série / parallèle, avec α), avance et
  retard de phase — et 5 méthodes de synthèse : mφ imposée, D% imposé, compensation
  pôle-zéro (Ti = τ dominant), placement de pôles PI/PD, retour tachymétrique.
- **8 systèmes réels du cours**, préchargés avec les paramètres attestés des
  TD / DS / annales (chaque paramètre affiche sa source dans l'interface).
- **Maquette 3D animée** (Three.js, orbite/zoom/pan) **pilotée par le calcul** — jamais par
  des valeurs préchargées : le panneau suit le soleil, l'antenne pointe le satellite, le radar
  poursuit le missile, la barre du navire reste déviée en régime établi (l'erreur de cap de
  classe 0 se voit physiquement)…
- **Schéma 2D animé** (onglet « 2D ▶ ») : 8 scènes Canvas calculées — la FTBF **exacte avec
  retard** (DDE) anime la veine de la soufflerie, la capsuleuse, l'antenne… même physique
  que la 3D, sur un schéma de cours.
- **Boucle fermée EXACTE avec retard de transport** (`loopsim.ts`) : le retard est **dans la
  boucle** (équation différentielle à retard, RK4 + historique) — la soufflerie montre son
  vrai gain critique k_crit ≈ 8,5 (Nyquist, ω_π ≈ 1,69 rad/s) et diverge visiblement à
  k = 10 000, là où l'ancien « ratio polynomial + retard de sortie » restait immobile.
- **Saisie libre des paramètres** : chaque glissière accepte une valeur directe même **hors
  plage** (ex. k = 10 000, badge « hors plage du curseur ») — pour reproduire les cas
  extrêmes des DS sans toucher au code.
- **Générateur « Étude complète »** : 1 clic → l'étude structurée façon DS corrigé
  (I Modélisation · II Temporel · III Précision · IV Routh · V Harmonique · VI Correcteur ·
  VII Synthèse), avec tracés « papier », mise à jour en direct des paramètres, impression PDF.
- **Mode TP guidé** : 4 fascicules (MCC, correcteur P, intégration I/PI, PID) avec relevés
  et QCM à **vérification automatique** — la valeur attendue est recalculée par le moteur
  avec les mêmes fonctions que les onglets. Progression sauvegardée, compte-rendu
  « papier » imprimable avec annexe de corrigés.
- **Atelier Identification Bode** (le « 4 pts » du DS 2026) : retrouver la FTBO cachée
  depuis son diagramme asymptotique — pentes → facteurs, cassures → constantes de temps,
  ancrage BF → K, paliers de phase → multiplicités. Banque de 11 archétypes d'annales,
  générateur aléatoire à graine reproductible, cible exacte DS 2026, tolérances d'examen
  (±0,05 décade, ±1 dB), chrono « objectif 3 min » et série de scores.
- **Mode Annales 2009-2026** : les 16 événements d'examen du recueil — chaque question
  cite ses pages, charge son preset Studio (liens profonds) et garde son corrigé masqué
  « Voir le corrigé ». Plan de bataille 90 min du DS 2026 (70 min capsuleuse / 15 min
  identification / 5 min relecture) et fiche « à mémoriser » : kit du 2ᵉ ordre,
  4 résultats canoniques, 2 identités de modélisation, pièges du recueil.
- **Studio FTBO** : éditeur par briques du cours (K, 1/p, 1/(1+τp), 1+τp, 2ᵉ ordre, retard)
  avec 20 presets sourcés (dont 9 « Annales » chargeables par lien profond /studio?preset=…),
  et un laboratoire 2ᵉ ordre interactif (presets de régimes).
- Interface 100 % **française**, thème « dark lab ».

## Les 8 systèmes

| Système | Source des paramètres |
|---|---|
| ☀️ Suiveur solaire (panneaux PV) | DS avril 2016 P2 · mars 2019 P2 · 2021-22 P1 + corrigé officiel |
| 📡 Antenne parabolique | DS avril 2016 P1 · mars 2019 P1 · 2022-23 P1 · 2025-26 P1 |
| 🎯 Radar de poursuite | DS 2021-22 P2 · 2022-23 P2 · 18 mai 2018 P2 |
| ⚙️ Moteur CC (vitesse, 2 boucles) | TD n°2 / Série n°2 Ex3 (2016-17, corrigé manuscrit) |
| 🌬️ Soufflerie (retard de transport) | Examen du 18 mai 2018 P1 |
| 🫙 Capsuleuse de bocaux | Examen du 9 juillet 2020 P1 |
| ⚓ Navire de guerre (pilote de cap) | structure annoncée au cours — valeurs « scénario » (badgées) |
| ✈️ Pilote automatique Airbus & drone | structure DS 2008 Ex4 — valeurs « scénario » (badgées) |

Règle du projet : **aucune donnée inventée sans badge** — tout paramètre non attesté par
les annales est explicitement marqué « scénario pédagogique » dans l'interface.

## Démarrage rapide

```bash
git clone https://github.com/mohamedahmedzahi-ai/autolab.git
cd autolab
npm install
npm run dev        # http://localhost:3000
```

Construction du site statique (dossier `out/`, hébergeable n'importe où) :

```bash
npm run build      # → out/  (export 100 % statique, aucun serveur requis)
npx serve out      # prévisualisation locale du build
```

## Tests

```bash
npm test           # 566 PASS / 0 FAIL
```

10 suites (`scripts/*-tests.ts`) : moteur (100), systèmes (41), scènes 3D (49), scènes 2D
(50), correcteurs (67), étude complète (74), TP (54), reproduction des annales (32), atelier
identification (36), mode annales (63). Chaque valeur est recoupée avec les corrigés officiels
du cours et des annales 2009-2026 (K critique antenne = 12 166, D% = 9 % à A = 312,5, D% = 4,6 %
à m = 0,7, K(mφ = 45°) = 6,7, k > 6, ω₂ = 17,8 rad/s…), et avec la physique exacte (blocs F1-F5 :
asymptotes 1 cassure par paire complexe, résonance K·Q, retard simulé en temporel, boucle
fermée DDE — soufflerie k_crit = √(1+25ω_π²) ≈ 8,50).

## Déploiement gratuit

**Vercel** (recommandé) — [vercel.com/new](https://vercel.com/new) → importer le dépôt →
Deploy (zéro configuration, Next.js détecté). Le plan Hobby gratuit suffit ; le GitHub
Student Pack donne accès au plan Pro étudiant.

**GitHub Pages** — le workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml)
construit et publie automatiquement à chaque push. Une seule activation :
*Settings → Pages → Build and deployment → Source : **GitHub Actions***.
Le site est alors servi sur `https://<user>.github.io/autolab/` (le `basePath` est géré
automatiquement par le workflow via `NEXT_BASE_PATH`).

## Structure du code

```
src/
├─ lib/
│  ├─ engine/      # moteur math : complex, poly, tf, time, freq, loopsim, routh, black, correcteur, errors
│  ├─ systems/      # les 8 systèmes : paramètres sourcés, presets, chaînes (types.ts = contrat)
│  ├─ three/        # maquettes 3D : Scene3D (canvas commun) + 8 scènes + common (palette dark lab)
│  ├─ twod/         # schémas 2D animés : 8 scènes Canvas pilotées par la FTBF exacte (retard DDE)
│  ├─ etude.ts      # générateur d'étude complète (données pures, testables)
│  ├─ tp.ts         # fascicules TP (valeurs attendues recalculées par le moteur)
│  └─ studio.ts     # briques FTBO du cours + presets
├─ app/             # pages : accueil, labo, studio, systemes/[id], etude, tp/[id]
└─ ...
scripts/            # 10 suites de tests (npx tsx)
```

## Crédits

Cours d'Automatique Continue — **Pr. Chatti**, INSAT (Institut National des Sciences
Appliquées et de Technologie, Tunis). Paramètres sourcés : TD et séries corrigés, DS et
annales 2009-2026. Projet pédagogique étudiant, sans affiliation officielle.
