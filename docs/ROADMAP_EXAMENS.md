# ROADMAP — Alignement AutoLab sur les examens finaux (2009-2026)

> Source : analyse des 14 sujets distincts / 16 événements d'examens INSAT IIA2
> (Pr. Chatti), documents `Automatique_Continue_Exam_Analysis_2009-2026.pdf` et
> `Automatique_Continue_Exam_Parameters.xlsx` (banque de 79 paramètres).
> Créé le 2026-12-09 — mise à jour après chaque phase. Dernière màj : Phase 5 (revue
> qualité F1-F5 : boucle fermée exacte avec retard DDE, schémas 2D, 8 systèmes, saisie
> libre, Studio FTBO) — 566 tests / 0 FAIL.

## 0. Ce que les annales imposent (constats clés)

- **14 archétypes recyclés = 100 % des questions** ; 7 « recettes » couvrent toute la banque.
- **2026 = capsuleuse (16 pts, modélisation MCC + Bode + boucle de position) + identification Bode (4 pts)**.
- 2023/2024 : bascule vers les problèmes industriels (radar, antenne) — 100 % des sujets.
- Jamais demandé : synthèse PID complète, retard de phase, lieu des racines, représentation d'état, échantillonné.
- L'étude complète doit couvrir : **Bode, marges, Routh, précision, 2ᵉ ordre, identification, avance de phase**.

### Matrice couverture recettes → AutoLab (audit 2026-12-09, màj Phase 3)

| # | Recette (annales) | État AutoLab | Verdict |
|---|---|---|---|
| 1 | Modélisation MCC → G(p), normalisation 2ᵉ ordre | 8 systèmes + étude section I ; capsuleuse/radar/antenne | ✅ |
| 2 | Bode asymptotique à échelles imposées | étude section V (exact + asymptotes + cassures marquées) | ✅ |
| 3 | Extraction/réglage des marges (K pour mφ = 45°, MG = 10 dB) | **solveKFor (freq.ts) + encart « Synthèse du gain » + 2 lignes dans l’étude section V** | ✅ Phase 2 |
| 4 | Routh rapide (0 < K < ab, ligne nulle, pôle imposé) | routh.ts + K critique (bissection) + pièges | ✅ |
| 5 | Identification Bode (pentes → facteurs, cassures → τ) | **page /identification : atelier en aveugle (banque 11 + aléatoire à graine + cible DS 2026)** | ✅ Phase 3 |
| 6 | Précision (classe, εp/εv, boucle auxiliaire λ, tachy β) | errors.ts + étude III + soufflerie λ + radar β | ✅ |
| 7 | Correcteurs & boucles internes (avance aT = 1/2, tachy) | 8 structures + avant/après + **panneau « Recette du DS » (5 étapes guidées)** | ✅ Phase 2 |

## PHASE 1 — Alignement des données d'annales ✅ FAITE (2026-12-09)

1. **Correction capsuleuse** (le bug des annales) : `f = 3,15·10⁻³` (copie 2024) →
   `f = 3,15·10⁻⁵` (copie 2020/2026B). Le moteur reproduit désormais **exactement le
   corrigé officiel** : gain 100, ωn ≈ 1 690 rad/s, ζ ≈ 2,96, ωc ≈ 286 rad/s,
   mφ ≈ 44°, Kv ≈ 400. Note de preset documentant les variantes d'exposant entre copies.
2. **8 presets « Annales » dans le Studio** : Marges 1/[p(1+0,1p)(1+0,05p)] (K crit = 30,
   K(mφ 45°) = 6,7, K(MG 10 dB) = 9,5) ; Avance K/[p(p+2)] (Kv = K/2, ω₀ = 4,25) ;
   3ᵉ ordre K/[p(p²+2p+2)] (k crit = ab = 4, MG 12 dB ⟹ k = ab/4 = 1) ;
   Stabilisation (1+p)/[p(p−1)(p+3)] (pôle instable τ = −1, Routh ⟹ k > 6) ;
   Nyquist k/[p(1+20p)²] ; Identification 10(1+4p)/[p(1+5p)(1+p)²] (la cible 2026) ;
   Régul. vitesse 10K/[(1+0,001p)(1+0,02p)] (K(m = 0,7) = 1,025) ; Nacelle ωn = 60, m = 0,6.
3. **Saisie directe au clavier** dans le Studio (input numérique à côté de chaque glissière)
   — indispensable pour τ = 20 s, ω₀ = 60, τ = −1, gain négatif.
4. **`scripts/repro-annales.ts`** (28 vérifications, ajouté à `npm test`) : chaque valeur
   clé du corrigé est vérifiée par le moteur. Suite totale : **343 PASS / 0 FAIL**.

## PHASE 2 — Outils d'examen : résoudre K à rebours + synthèse guidée de l'avance ✅ FAITE (2026-12-09)

*Recettes 3 et 7. Questions-types : « déterminer K pour mφ = 45° », « MG = 10 dB »,
« D% ≤ 9 % », « compenser le pôle à 1/2 et calculer a, T ».*

- **2a. Solveur K-cahier des charges — FAIT**
  - `freq.ts` : `solveKFor(G, 'mphi' | 'mg' | 'd', goal)` — bissection géométrique
    (le prototype de `repro-annales.ts` est devenu la fonction moteur ; le script teste
    désormais directement l'outil livré). D% mesuré sur la FTBF avec fenêtre
    temporelle adaptée aux pôles complexes (t_peak = π/ω_d + 4/|Re|).
  - UI : encart « Synthèse du gain — K à rebours » dans l'onglet Correcteur
    (3 cahiers éditables : mφ / mG / D%, boutons Résoudre + Appliquer — la brique
    gain devient K_brique × K dans le Studio, correcteur P ailleurs).
  - Étude section V : lignes « K(mφ = 45°) » et « K(mG = 10 dB) » (multiplicateur
    du gain de boucle, ou « inatteignable »).
  - **Acceptation vérifiée** : preset Marges ⟹ K(mφ 45°) = 6,7 et K(MG 10 dB) = 9,5
    s'affichent (étude + encart) ; 3ᵉ ordre ⟹ k(mG 12 dB) = 1 = ab/4.
- **2b. Synthèse guidée de l'avance de phase — FAIT**
  - `correcteur.ts` : `syntheseAvance(G, {evCible, mCible, mphiCible})` — les 5 étapes :
    (1) Kv = 1/εv ⟹ multiplicateur de gain ; (2) pôle à compenser (aT = τ dominant) ;
    (3) **deux méthodes** — identification 2ᵉ ordre du corrigé (T = 1/(4m²·Kv),
    éligibilité détectée : classe 1 + un pôle réel + sans zéro) ET formule du cours
    (φmax = mφ* − mφ + sécurité ; a = (1+sin φmax)/(1−sin φmax)) ;
    (4) C(p) = (1+aT·p)/(1+T·p) applicable en 1 clic ; (5) vérif ωc, mφ avant/après,
    BF dominante (m, ω₀).
  - UI : panneau « Recette du DS » quand structure = avance + bouton « Charger
    l'exercice du DS (G = 20/[p(p+2)]) » dans le Studio (preset + C(p) posés).
  - **Acceptation vérifiée** : l'exercice complet 2010/2016/2019 se reproduit
    automatiquement — Kv = 10 (K = 20), aT = 0,5 (« le pôle à 1/2 »), T = 0,05,
    a = 10, ωc = 4,25 rad/s, mφ 25,2° → 65,5°, BF m = 0,707 / ω₀ = 14,1 rad/s.

## PHASE 3 — Atelier « Identification Bode » ✅ FAITE (2026-12-09)

*Recette 5 : pentes → facteurs, cassures → constantes de temps, ancrage BF → gain.
Apparu en 2016/2017/2018/2019/2026 ; la moitié de la partie B du DS 2026.*

- **Moteur — `src/lib/engine/identification.ts`** :
  - FTBO en « forme factorisée » (briques du cours) : `IdSpec {K, α, breaks[{ω, pôle/zéro, mult}]}`
    — exactement la famille des sujets 2016→2026 (pôles/zéros réels, multiplicité 1-2, α = 0-2).
  - **Banque de 11 archétypes d'annales** (DS 2026, Marges, Avance, Nyquist k/[p(1+20p)²],
    Régul. vitesse, TD4 Ex1/Ex2, trois pôles, dérivée filtrée, classe 2, ch.9) — chaque spec
    vérifiée contre le TF réel (cassures Durand-Kerkner, classe, K d'ancrage).
  - **Générateur aléatoire à graine** (`mulberry32`) : 50 % variante d'archétype (échelle ±0,4 déc
    + K « propres »), 50 % structure synthétique (cassures espacées ≥ 0,5 déc, HF descendante,
    ω arrondis à 2 chiffres significatifs). Graine affichée + rechargée ⟹ exercice reproductible.
  - **Diagramme mystère** : segments asymptotiques EXACTS (L = 20logK − 20α·logω + Σ ±20·mult,
    ancrage BF |G| = K/ω^α), phase exacte par briques (−90α + Σ ±90·arctan) et paliers
    (−90°·α, ±90° par cassure, ×2 si double).
  - **Comparateur d'examen** : K à ±1 dB, α exact, chaque cassure (genre + multiplicité exacts,
    ω à ±0,05 décade), appariement glouton, score pondéré 30/30/40, verdict détaillé item par item.
- **Page `/identification`** (nav « Identification » + carte Accueil) :
  - Bode asymptotique du gain + phase avec paliers pointillés ; la réponse de l'étudiant se
    **superpose en violet en direct** (auto-contrôle visuel, comme au DS on trace par-dessus).
  - Saisie : K, α (0/1/2), cassures dynamiques {ω, pôle −20/zéro +20, ×1/×2} ; tolérances affichées.
  - Modes : **« Exercice aléatoire »** (graine) et **« Cible DS 2026 »** (10(1+4p)/[p(1+5p)(1+p)²]) ;
    validation ⟹ score, verdicts ✓/✗, révélation (courbe exacte + FTBO factorisée + tableau des
    cassures ω/τ/multiplicité + paliers), **chrono « objectif 3 min »** et série de scores persistée.
- **Acceptation vérifiée** : la cible 2026 se reproduit en aveugle depuis l'UI (score 100/100,
    badge « dans le temps imparti » à 00:13) ; `scripts/identification-tests.ts` (36 checks : banque
    ↔ TF, cible 2026 pentes/paliers/fenêtre/forme, formules briques ≡ TF.evalJw, déterminisme et
    validité du générateur, comparateur ± tolérances) ⟹ suite totale **413 PASS / 0 FAIL**.

## PHASE 4 — Mode Annales & fiche « à mémoriser » ✅ FAITE (2026-12-09)

*La banque de sujets devient navigable : chaque question est reliée à son preset
« prêt à charger », son corrigé masqué et sa citation de pages.*

- **Page `/annales`** (nav « Annales » + carte Accueil) :
  - **Les 16 événements 2009-2026** (14 sujets distincts + duplicatas attestés : mai 2018 ≈
    mai 2019, 2016 = contrôle 2019) : date, session, barème, pages du recueil, documents
    (AUTORISÉS uniquement en 2014), résumé et questions. Filtres par sujet (Bode, Marges,
    Routh, Identification Bode…), recherche libre, cartes repliables (2026 ouverte par défaut).
  - **Chaque question** : citation de pages du recueil (p. N), tags de sujets, bouton
    **« Voir le corrigé »** (résultats clés masqués — soit corrigé officiel/manuscrit, soit
    valeur moteur) et bouton **« Charger dans le Studio → »** (lien profond
    `/studio?preset=…&tab=…`) ou lien système/atelier.
  - **Plan de bataille DS 2026 (1h30)** : 0′→70′ capsuleuse V.A→V.I (avec les valeurs à
    écrire : gain 100, ωn 1 690, ζ 2,96, ωc 286, mφ 44°, Kv 400, εv 2,5 mrad), 70′→85′
    identification drone (cible 10(1+4p)/[p(1+5p)(1+p)²]), 85′→90′ relecture (pièges
    « Soignez votre écriture », G(p) vs F(p), échelles imposées).
  - **Fiche « à mémoriser »** : kit du 2ᵉ ordre (D%, t₁, Tp, tr5%, ωr, Q = 1/(2m√(1−m²)) —
    les 3 valeurs repères 4,6/9,5/20 %), les 4 résultats canoniques (Kv = K/2 ⟹ K ≥ 20 ;
    0 < K < 30 ; k > 6 ; α = 658 V/rad, j = 0,02, εT = 0,04), les 2 identités
    (j = jm + Ja/r² ; Je = Jm + n²Jc) et les 7 pièges du recueil.
- **Presets Studio** : `id` stables + lien profond `/studio?preset=<id>&tab=<onglet>`
    (lu côté client, export statique) + preset n°9 « H = 50/(50+15p+p²) » (2009/2013).
- **`scripts/annales-tests.ts`** (63 vérifications) : intégrité des 16 événements
    (citations de pages, corrigés, presets, duplicatas, 1 seul phare/2014-docs), plan de
    bataille (70+15+5 = 90), formules de la fiche re-calculées par le moteur, et chaque
    valeur numérique des corrigés (marges 6,7/9,5/30 ; avance aT = 0,5, T = 0,05, a = 10,
    ωc = 4,25 ; k > 6 par bissection ; 3ᵉ ordre k = ab/4 = 1 ; H50 ω₂ = 17,8, C ≈ 7,6 ;
    Nyquist |G| = 0,8, mφ 6,6° → 36° avec Gr = 0,4 ; capsuleuse T₁ = 3,4 ms, T₂ = 0,10 ms,
    Kv = 400 ; nacelle D% = 9,5 %) ⟹ suite totale **476 PASS / 0 FAIL**.
- **Correction au passage** : l'aide-mémoire Bode du Studio donnait |H(jωr)| = K/2m —
    remplacé par la formule exacte K/(2m·√(1−m²)), confirmée par le moteur.

## PHASE 5 — Revue qualité : F1-F5, boucle fermée exacte, 2D, 8 systèmes ✅ FAITE (2026-12-10 → 12-13)

*Revue de l'ensemble du site après les 4 phases d'alignement examens. 5 correctifs moteur
(F1-F5) + 3 demandes utilisateur : 8 systèmes, animation 2D par système, saisie libre.*

- **F1 — Bode asymptotique : UNE cassure par paire complexe** : une brique quadratique
  (pôles conjugués z, m < 1) compte pour UNE cassure à ωn à ±40 dB/déc (le conjugué
  décrit la même brique) ; les racines réelles répétées gardent un événement chacune.
  **Correctif d'ancrage au passage** : pour α ≥ 1 la droite |H| = K_eff/ω^α était ancrée
  sur (w₀ref ; K_eff) au lieu de (ω = 1 ; K_eff) — elle partait 20α·log10(1/w₀ref) dB
  trop bas (classe 1, cassure à 2 : −14 dB). Vérifié par le bloc F1 des engine-tests
  (9 checks : comptage de cassures, pentes ±40, ancrages α = 0/1/2).
- **F2 — Résonance exacte K·Q** : le pic de |T| vaut K/(2m√(1−m²)) = K·Q à
  ω_r = ω₀√(1−2m²) — pill Bode du Studio et aide-mémoire alignés sur la formule exacte
  (m ≥ 1/√2 ⟹ pas de résonance). Bloc F2 : 7 checks dont K = 5·Q et la frontière m = 1/√2.
- **F3 — Retard simulé en temporel** : `simulateStep` trace le plateau de transport
  [0, Tr] puis la dynamique (l'impulsionnelle = sa dérivée retardée, la rampe = son
  intégrale). Bloc F3 : 8 checks (plateau exact, identité y(t) = y₀(t−Tr), pic K/τ,
  rampe décalée de K·Tr, grille grossière sans NaN).
- **F4 — Preset « chargé suivi » + titre** : le Studio devient **« Studio FTBO — analyse
  complète d'une boucle ouverte »** (plus aucun « Studio 2D » nulle part, étude comprise) ;
  le preset de l'annale se charge au démarrage via son lien profond.
- **F5 — Boucle fermée EXACTE avec retard (le cœur de la revue)** : nouveau
  `src/lib/engine/loopsim.ts` — le retard est **dans la boucle** (DDE : comparateur
  retardé m(t) = E − z(t−Tr), RK4 + historique), plus le faux « ratio polynomial +
  retard de sortie ». `closedLoopStepAuto(G)` : horizon automatique + stabilité sur
  les données (les pôles polynomiaux ignorent le retard !). Branché partout : onglet
  Temporel du Studio (impulsion = dérivée, rampe = intégrale), sim 3D, onglet 2D,
  onglet Correcteur (métriques avant/après) et étude complète (pill « simulé en
  temporel DANS la boucle », verdicts de stabilité, section VI avant/après).
  **La soufflerie du DS 2018 retrouve sa physique** : k_crit = √(1+25ω_π²) ≈ **8,50**
  (ω_π ≈ 1,69 rad/s, frontière de Nyquist vérifiée par bissection dans les tests) —
  k = 8 stable, k = 9 instable, **k = 10 000 diverge visiblement** (l'ancien modèle
  restait désespérément plat). Bloc F5 : 12 checks.
- **8 systèmes fil rouge** : la soufflerie (retard de transport) et la capsuleuse
  (3ᵉ ordre sur-corrigé) sont deux systèmes distincts — 8 pages, 8 chaînes, 8 presets.
- **Onglet « 2D ▶ » sur les 8 systèmes** : bibliothèque `src/lib/twod/` — 8 scènes
  Canvas (veine de soufflerie animée par la DDE, capsuleuse, panneau solaire,
  antenne, radar, MCC, navire, avion) pilotées par la même FTBF exacte que la 3D
  (`scripts/scene2d-tests.ts`, 50 checks).
- **Saisie libre des paramètres** : chaque glissière accepte une saisie directe même
  hors plage (ex. k = 10 000) avec badge « hors plage du curseur — saisie directe ».
- **Tests** : suite totale **566 PASS / 0 FAIL** (moteur 64 → 100 avec les blocs F1/F2/F3/F5 ;
  étude complète 70 → 74 — nouvelle pill DDE, plateau Tr, convergence k/(1+k), k = 10 000
  instable ; + 50 scènes 2D). Construction statique vérifiée (`next build` + `tsc --noEmit`).

## Suivi

| Phase | État | Tests | Date |
|---|---|---|---|
| 1 — Données d'annales | ✅ terminée | 343 PASS / 0 FAIL (dont 28 annales) | 2026-12-09 |
| 2 — Solveur K + avance guidée | ✅ terminée | 377 PASS / 0 FAIL (dont 32 annales) | 2026-12-09 |
| 3 — Atelier identification Bode | ✅ terminée | 413 PASS / 0 FAIL (dont 36 identification) | 2026-12-09 |
| 4 — Mode annales + fiche | ✅ terminée | 476 PASS / 0 FAIL (dont 63 annales) | 2026-12-09 |
| 5 — Revue qualité F1-F5, 2D, 8 systèmes | ✅ terminée | 566 PASS / 0 FAIL (dont 50 scènes 2D, moteur 100) | 2026-12-13 |
