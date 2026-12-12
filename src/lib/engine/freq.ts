/**
 * AutoLab — Analyse fréquentielle
 * F(jω), diagrammes de Bode (exact + asymptotes à la M. Chatti),
 * Nyquist, Black, marges de gain et de phase, critère du revers.
 * Automatique Continue — cours de Pr. Chatti (INSAT)
 */
import { TF } from './tf';
import { C, cx, cAbs, cArg } from './complex';
import { simulateStep } from './time';

export interface FreqPoint {
  w: number;
  modDB: number;
  phaseDeg: number;
  re: number;
  im: number;
}

/** Échantillonne H(jω) sur une grille logarithmique. */
export function freqResponse(tf: TF, wMin = 1e-2, wMax = 1e2, n = 400): FreqPoint[] {
  const pts: FreqPoint[] = [];
  const lwMin = Math.log10(wMin);
  const lwMax = Math.log10(wMax);
  for (let i = 0; i <= n; i++) {
    const w = Math.pow(10, lwMin + ((lwMax - lwMin) * i) / n);
    const h = tf.evalJw(w);
    pts.push({
      w,
      modDB: 20 * Math.log10(Math.max(cAbs(h), 1e-12)),
      phaseDeg: (cArg(h) * 180) / Math.PI,
      re: h.re,
      im: h.im,
    });
  }
  return pts;
}

// ---------- Tracé asymptotique de Bode (gain) — les briques du cours ----------

export interface AsymSegment {
  /** Début du segment (rad/s). */
  wStart: number;
  /** Fin du segment (rad/s). */
  wEnd: number;
  /** Pente en dB/décade (0, ±20, ±40…). */
  slope: number;
  /** Niveau (dB) au début du segment. */
  dBStart: number;
}

export interface BodeAsymptotic {
  segments: AsymSegment[];
  /** Pulsations de coupure (cassures) : ωc = 1/τ de chaque brique. */
  corners: number[];
  /** Classe α (nombre d'intégrations). */
  alpha: number;
}

/**
 * Asymptotes du gain : décomposition en briques k, 1/p^α, (1+τp), 1/(1+τp),
 * paires complexes (±40 dB/déc après la cassure).
 */
export function bodeAsymptotic(tf: TF, wMin = 1e-3, wMax = 1e4): BodeAsymptotic {
  const alpha = [...tf.den].filter((c, i) => i < tf.den.length && Math.abs(c) < 1e-12).length > 0
    ? (() => {
        let a = 0;
        for (const c of tf.den) {
          if (Math.abs(c) < 1e-12) a++;
          else break;
        }
        return a;
      })()
    : 0;

  // Pôles et zéros non nuls → cassures.
  // NB : une brique quadratique (paires complexes conjuguées) compte POUR UNE
  // seule cassure ±40 dB/déc — on ne garde que la racine de partie imaginaire
  // positive (le conjugué décrit la même brique). Les racines réelles
  // répétées (ex. (1+τp)²) gardent un événement CHACUNE (±20 par racine).
  // Seuil RELATIF : Durand-Kerner laisse sur une racine réelle double un
  // résidu imaginaire ~10⁻⁸·|p| ; une vraie paire complexe du cours a
  // |im|/|p| ≥ √(1−m²) ≫ 10⁻⁶.
  const isComplexRoot = (r: { re: number; im: number }): boolean =>
    Math.abs(r.im) > 1e-6 * Math.max(Math.abs(r.re), Math.abs(r.im));
  const corners: number[] = [];
  const events: { w: number; dslope: number }[] = [];
  for (const z of tf.zeros) {
    if (Math.abs(z.re) > 1e-9 && !isComplexRoot(z)) {
      // zéro réel en −1/τ → cassure ω = |z| = 1/τ
      const w = Math.abs(z.re);
      corners.push(w);
      events.push({ w, dslope: 20 });
    } else if (isComplexRoot(z) && z.im > 0) {
      // paire complexe conjuguée (zéro du 2ᵉ ordre) → UNE cassure à ωn, +40 dB/déc
      const w = Math.hypot(z.re, z.im);
      corners.push(w);
      events.push({ w, dslope: 40 });
    }
  }
  for (const p of tf.poles) {
    if (Math.abs(p.re) > 1e-9 && !isComplexRoot(p)) {
      // pôle réel en −1/τ → cassure ω = |p| = 1/τ
      const w = Math.abs(p.re);
      corners.push(w);
      events.push({ w, dslope: -20 });
    } else if (isComplexRoot(p) && p.im > 0) {
      // paire complexe conjuguée (pôle du 2ᵉ ordre) → UNE cassure à ωn, −40 dB/déc
      const w = Math.hypot(p.re, p.im);
      corners.push(w);
      events.push({ w, dslope: -40 });
    }
  }
  events.sort((a, b) => a.w - b.w);

  // Gain d'ancrage : en dessous de la 1ʳᵉ cassure, |H| ≈ K_eff/ω^α
  const w0ref = events.length ? events[0].w / 10 : 1;
  const href = cAbs(tf.evalJw(w0ref));
  const kEff = href * Math.pow(w0ref, alpha); // |H| = K_eff/ω^α
  const dB = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

  const segments: AsymSegment[] = [];
  let slope = -20 * alpha;
  let startW = wMin;
  // La droite |H| ≈ K_eff/ω^α passe par (ω = 1 ; K_eff) :
  // dB(ω) = dB(K_eff) + slope·log10(ω). (α = 0 ⟹ slope = 0 : ancrage direct
  // sur le gain statique — comportement inchangé.) Auparavant la droite était
  // ancrée sur (w0ref ; K_eff) au lieu de (w0ref ; |H(jw0ref)|) : pour α ≥ 1
  // elle partait 20α·log10(1/w0ref) dB trop bas (ex. classe 1, cassure à 2 :
  // −14 dB) — corrigé (Phase 5, bloc F1 des engine-tests).
  let startDB = dB(kEff) + slope * Math.log10(wMin);

  for (const ev of events) {
    if (ev.w <= wMin) {
      slope += ev.dslope;
      continue;
    }
    // deux événements à la même pulsation (racines confondues) → un seul
    // segment (pas de segment de largeur nulle), on cumule juste la pente.
    if (ev.w > startW * (1 + 1e-9)) {
      const endDB = startDB + slope * Math.log10(ev.w / startW);
      segments.push({ wStart: startW, wEnd: ev.w, slope, dBStart: startDB });
      startW = ev.w;
      startDB = endDB;
    }
    slope += ev.dslope;
  }
  segments.push({ wStart: startW, wEnd: wMax, slope, dBStart: startDB });
  return { segments, corners: corners.sort((a, b) => a - b), alpha };
}

// ---------- Marges de stabilité ----------

export interface Margins {
  /** Marge de phase (°) — au point où |H| = 1 (0 dB). */
  mPhiDeg: number | null;
  /** Marge de gain (dB) — au point où φ = −180°. */
  mGDdB: number | null;
  /** Pulsation de gain (|H| = 1). */
  wGain: number | null;
  /** Pulsation de phase (φ = −180°). */
  wPhase: number | null;
}

/** Déplie une série de phases (°) pour supprimer les sauts ±360° de atan2. */
export function unwrapDeg(phases: number[]): number[] {
  const out = [...phases];
  for (let i = 1; i < out.length; i++) {
    let d = out[i] - out[i - 1];
    while (d > 180) {
      out[i] -= 360;
      d = out[i] - out[i - 1];
    }
    while (d < -180) {
      out[i] += 360;
      d = out[i] - out[i - 1];
    }
  }
  return out;
}

/**
 * Marges mφ et mG par balayage + interpolation.
 * mφ = 180° + arg H(jω_gain) ; mG = −20·log|H(jω_phase)|.
 * Retourne la pire (plus petite) marge si plusieurs croisements.
 */
export function margins(tf: TF, wMin = 1e-3, wMax = 1e4, n = 6000): Margins {
  const pts = freqResponse(tf, wMin, wMax, n);
  // déplier la phase : sinon le passage de −180° à +180° masque les croisements
  const phases = unwrapDeg(pts.map((p) => p.phaseDeg));
  let mPhiDeg: number | null = null;
  let wGain: number | null = null;
  let mGDdB: number | null = null;
  let wPhase: number | null = null;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const phiA = phases[i - 1];
    const phiB = phases[i];

    // croisement 0 dB du module
    if ((a.modDB - 0) * (b.modDB - 0) <= 0 && Math.abs(a.modDB) < 80) {
      const r = a.modDB / (a.modDB - b.modDB);
      const w = Math.exp(
        Math.log(a.w) + r * (Math.log(b.w) - Math.log(a.w)),
      );
      const ph = phiA + r * (phiB - phiA);
      const mphi = 180 + ph;
      if (mPhiDeg === null || mphi < mPhiDeg) {
        mPhiDeg = mphi;
        wGain = w;
      }
    }

    // croisement de −180° (et −540° pour les systèmes à grand retard)
    // NB : <= 0 et non < 0 — un échantillon peut tomber EXACTEMENT sur −180°
    // (antenne à ω = 78 rad/s : φ = −180,0000000°) et le produit s'annule.
    for (const target of [-180, -540]) {
      const dA = phiA - target;
      const dB = phiB - target;
      if (dA * dB <= 0 && (dA !== 0 || dB !== 0)) {
        const r0 = dA / (dA - dB);
        const r = Number.isFinite(r0) ? r0 : 0.5;
        const w = Math.exp(Math.log(a.w) + r * (Math.log(b.w) - Math.log(a.w)));
        const mod = a.modDB + r * (b.modDB - a.modDB);
        const mg = -mod;
        if (mGDdB === null || mg < mGDdB) {
          mGDdB = mg;
          wPhase = w;
        }
      }
    }
  }
  return { mPhiDeg, mGDdB, wGain, wPhase };
}

// ---------- Solveur « K à rebours » (recette n°3 des annales) ----------

/** Cible du cahier des charges pour le solveur de gain. */
export type KSolveTarget = 'mphi' | 'mg' | 'd';

/** D% mesuré sur la FTBF (échelon unitaire) — 1e6 si la boucle est instable.
 *  (même mesure que correcteur.ts / overshootPct — dupliquée ici car freq.ts
 *  ne peut pas importer correcteur.ts sans cycle : correcteur → freq). */
function overshootOf(T: TF): number {
  const poles = T.poles;
  if (poles.some((p) => p.re >= -1e-9)) return 1e6; // instable ⟹ dépassement « infini »
  const taus = poles.filter((p) => p.re < -1e-9).map((p) => 1 / Math.abs(p.re));
  const tauDom = taus.length ? Math.max(...taus) : 1;
  // premier dépassement des pôles complexes : t_peak = π/ω_d (hors de 5·τ si m faible)
  // + 4/|Re| pour laisser l'enveloppe retomber (yFinal fidèle)
  const oscs = poles.filter((p) => Math.abs(p.im) > 1e-9 && p.re < -1e-9);
  const tMaxOsc = oscs.length
    ? Math.max(...oscs.map((p) => Math.PI / Math.abs(p.im) + 4 / Math.abs(p.re)))
    : 0;
  const tMax = Math.min(Math.max(5 * tauDom, tMaxOsc, 0.5), 400);
  const pts = simulateStep(T, tMax, 900, 1);
  const yFinal = pts[pts.length - 1].y;
  let yMax = -Infinity;
  for (const p of pts) if (p.y > yMax) yMax = p.y;
  if (Math.abs(yFinal) < 1e-9) return yMax > 1e-6 ? 1e6 : 0;
  return yMax > yFinal ? ((yMax - yFinal) / Math.abs(yFinal)) * 100 : 0;
}

export interface KSolveOptions {
  /** Itérations de bissection géométrique (défaut 30 ⟹ précision ≪ 0,1 %). */
  iters?: number;
  /** Résolution de la grille de marges (défaut 1400 points). */
  nGrid?: number;
}

/**
 * Recette n°3 des annales (2018/2020/2023 : « déterminer K pour mφ = 45° »,
 * « MG = 10 dB » ; 2016/2017/2019 : « k = ab/4 ») — résoudre le gain à rebours.
 *
 * Cherche le MULTIPLICATEUR x > 0 tel que la FTBO x·G(p) réponde au cahier :
 *   - 'mphi' : mφ(x·G) = goal (degrés)   — ex. 45°
 *   - 'mg'   : mG(x·G)  = goal (dB)      — ex. 10 dB
 *   - 'd'    : D%(FTBF de x·G) = goal (%) — ex. 9,5 %
 * La FTBO corrigée vaut donc x·G(p) : régler la brique gain ×x (Studio) ou
 * le correcteur P Gr = x. Références des corrigés (vérifiées dans
 * repro-annales.ts) : K(mφ 45°) = 6,7 et K(mG 10 dB) = 9,5 sur
 * 1/[p(1+0,1p)(1+0,05p)] ; k(mG 12 dB) = 1 sur 1/[p(p²+2p+2)].
 *
 * Méthode : bissection géométrique (le gain balaye des décades) — valable
 * pour les systèmes à minimum de phase, dont les marges décroissent quand K
 * croît. Retourne null si le cahier est inatteignable.
 */
export function solveKFor(
  G: TF,
  target: KSolveTarget,
  goal: number,
  opts: KSolveOptions = {},
): number | null {
  if (!isFinite(goal) || goal <= 0) return null;
  if (target === 'd' && goal >= 100) return null; // D% ≤ 100 % à la limite de stabilité
  const iters = Math.min(Math.max(opts.iters ?? 30, 12), 60);
  const nGrid = Math.min(Math.max(opts.nGrid ?? 1400, 300), 12000);
  const BIG = goal + 1000; // marge « disparue » (aucun croisement) = marge infinie
  // fenêtre d'étude large : couvre les présets des annales (cassures 0,05 → 1 690 rad/s)
  const W_LO = 1e-4;
  const W_HI = 1e7;

  const val = (x: number): number => {
    const L = TF.K(x).series(G);
    if (target === 'd') return overshootOf(L.feedback());
    const m = margins(L, W_LO, W_HI, nGrid);
    const v = target === 'mphi' ? m.mPhiDeg : m.mGDdB;
    return v === null ? BIG : v;
  };

  // encadrement [lo, hi] : D% croît avec le gain, les marges décroissent —
  // élargir du côté qui rapproche du cahier tant qu'il n'est pas encadré.
  let lo = 1e-4;
  let hi = 1e4;
  let vLo = val(lo);
  let vHi = val(hi);
  const increasing = target === 'd';
  for (let i = 0; i < 8 && (vLo - goal) * (vHi - goal) > 0; i++) {
    if (increasing ? vHi < goal : vLo > goal) {
      hi *= 100;
      vHi = val(hi);
    } else {
      lo /= 100;
      vLo = val(lo);
    }
  }
  if ((vLo - goal) * (vHi - goal) > 0) return null; // inatteignable dans [1e-20, 1e20]

  // bissection géométrique : K vit en décades, le milieu est √(lo·hi) ;
  // lo reste du côté de vLo (la valeur évolue du vLo vers le vHi)
  const belowAtLo = vLo < goal;
  for (let i = 0; i < iters; i++) {
    const mid = Math.sqrt(lo * hi);
    const v = val(mid);
    if (belowAtLo ? v < goal : v > goal) lo = mid;
    else hi = mid;
  }
  const K = Math.sqrt(lo * hi);
  return isFinite(K) && K > 0 ? K : null;
}
