/**
 * AutoLab — Boucle fermée EXACTE avec retard de transport (ÉTAPE F5).
 *
 * Problème : pour une FTBO G(p) = G₀(p)·e^{−Tr·p}, la « FTBF » T(p) =
 * G/(1+G) n'est pas une fraction rationnelle — le retard est DANS la
 * boucle. La représenter comme un ratio polynomial + retard de sortie
 * (l'ancienne approche) donne une physique fausse dès que le gain pousse :
 * pas d'oscillation, et une instabilité totalement invisible (soufflerie
 * à k = 10 000 : on ne voyait RIEN — juste 1 s de plat).
 *
 * Solution : simuler la VRAIE boucle — équation différentielle à retard
 * (DDE), intégrée en RK4 avec un historique de la sortie :
 *   m(t) = E·1(t) − z(t − Tr)     (comparateur — la mesure arrive retardée)
 *   z = [G₀ · m]                  (partie rationnelle, forme compagne)
 *   y(t) = z(t − Tr)              (sortie mesurée = capteur en bout de veine)
 * On voit alors exactement : le plat pendant Tr, la montée, les
 * oscillations, et la divergence quand k dépasse k_crit (soufflerie du DS
 * 2018 : k_crit = 10^(mG/20) ≈ 8,5 par Nyquist, ω_π ≈ 1,69 rad/s — cf.
 * engine-tests, bloc F5) — tout ce qu'une soufflerie réelle fait.
 *
 * Sans retard (Tr = 0), tout retombe sur le chemin polynomial habituel
 * (T = G.feedback(), RK4 direct) — comportement inchangé pour les 7 autres
 * systèmes.
 */
import { TF } from './tf';
import { simulateStep } from './time';
import type { Point } from './time';
import { pRoots } from './poly';

/** Forme compagne d'une FT rationnelle (sans retard) : x' = A x + B u, y = C x + D u. */
function companion(tf: TF) {
  const d = [...tf.den];
  const dn = d[d.length - 1];
  const den = d.map((c) => c / dn); // monique
  const num = [...tf.num].map((c) => c / dn);
  const N = den.length - 1; // ordre
  const a = den.slice(0, N); // [d0..d_{N-1}] (signes −)
  const bFull = [...num, ...new Array(Math.max(0, N + 1 - num.length)).fill(0)];
  const D0 = bFull[N] ?? 0;
  const Cm = bFull.slice(0, N).map((bi, i) => bi - D0 * (a[i] ?? 0));
  return { N, a, Cm, D0 };
}

/** Pôle le plus rapide (|Re|) d'une FT rationnelle — pour borner le pas RK4. */
function fastestPole(tf: TF): number {
  const d = [...tf.den];
  const dn = d[d.length - 1];
  const den = d.map((c) => c / dn);
  let pmax = 0;
  try {
    for (const r of pRoots(den)) pmax = Math.max(pmax, Math.abs(r.re));
  } catch {
    pmax = 0;
  }
  return pmax;
}

/**
 * Réponse indicielle de la boucle fermée à retour unitaire T = G/(1+G),
 * EXACTE retard compris : DDE (le retard est dans la boucle), sortie
 * mesurée y(t) = z(t − Tr) — plate pendant Tr, puis dynamique réelle de
 * la boucle (oscillations, instabilité à fort k : tout y est).
 * Tr = 0 → simulateStep(G.feedback()) (chemin polynomial inchangé).
 */
export function simulateClosedLoopStep(G: TF, tMax: number, n = 1600, E = 1): Point[] {
  const Tr = Math.max(0, G.delay);
  if (Tr <= 0) return simulateStep(G.feedback(), tMax, n, E);
  if (!(tMax > 0) || !(n > 0)) return [{ t: 0, y: 0 }];

  // G₀ = G sans le retard (partie rationnelle de la chaîne directe)
  const G0 = new TF([...G.num], [...G.den]);
  const { N, a, Cm, D0 } = companion(G0);

  if (N === 0) {
    // gain pur + retard : y(t) = K·(E − y(t−Tr)) — boucle algébrique retardée.
    // On la résout par petits pas (le gain de boucle ≤ petit ; cas limite
    // académique, aucun système du cours n'est dans ce cas).
    const K = (G0.num[0] ?? 0) / (G0.den[0] ?? 1);
    const total = Math.max(n, 2000);
    const h = tMax / total;
    const hist = new Float64Array(total + 1);
    for (let i = 1; i <= total; i++) {
      const t = i * h;
      const tau = t - Tr;
      const zPrev = tau <= 0 ? 0 : hist[Math.min(total, Math.round(tau / h))];
      hist[i] = K * (E - zPrev);
    }
    const pts: Point[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (tMax * i) / n;
      const tau = t - Tr;
      pts.push({
        t,
        y: tau <= 0 ? 0 : tau >= tMax ? hist[total] : hist[Math.round(tau / h)],
      });
    }
    return pts;
  }

  // Pas RK4 : raideur + résolution du retard (≥ 24 échantillons par Tr,
  // pour l'interpolation de l'historique z(t−Tr)).
  const pmax = fastestPole(G0);
  const hStiff = pmax > 1e-12 ? 0.2 / pmax : Infinity;
  const hTr = Tr / 24;
  const hWanted = Math.min(hStiff, hTr, tMax / Math.max(n, 1));
  const total = Math.min(Math.max(Math.ceil(tMax / hWanted), n), 400_000);
  const h = tMax / total;
  const stride = Math.max(1, Math.ceil(total / n));

  // Historique de z (= sortie de G₀) échantillonné à h ; z(t−Tr) par
  // interpolation linéaire. NB : h ≤ Tr/24 ⟹ t+h−Tr < t ⟹ seules des
  // valeurs DÉJÀ calculées sont lues — la boucle est causale et explicite.
  const zHist = new Float64Array(total + 2);
  let zCount = 1; // zHist[0] = z(0) = 0 (état nul)

  const zAt = (tau: number): number => {
    if (tau <= 0) return 0;
    const idx = tau / h;
    const i0 = Math.floor(idx);
    if (i0 + 1 > zCount) return zHist[zCount - 1]; // au-delà de l'historique (marge)
    const f = idx - i0;
    return zHist[i0] * (1 - f) + zHist[Math.min(i0 + 1, total)] * f;
  };

  const x = new Array<number>(N).fill(0);
  // z(t) = Cm·x(t) + D0·m(t) — la mesure retardée z(t−Tr) découple la boucle
  // algébrique du terme direct D0 (d'où l'explicitation possible).
  const yOf = (xv: number[], tSub: number) =>
    Cm.reduce((s, ci, i) => s + ci * xv[i], D0 * (E - zAt(tSub - Tr)));
  const f = (xv: number[], tSub: number) => {
    const dx = new Array<number>(N);
    for (let i = 0; i < N - 1; i++) dx[i] = xv[i + 1];
    // comparateur : la mesure ARRIVE RETARDÉE — m(t) = E − z(t − Tr)
    let last = E - zAt(tSub - Tr);
    for (let i = 0; i < N; i++) last -= a[i] * xv[i];
    dx[N - 1] = last;
    return dx;
  };

  const pts: Point[] = [{ t: 0, y: 0 }]; // y(0) = z(−Tr) = 0
  for (let i = 1; i <= total; i++) {
    const t = (i - 1) * h;
    // RK4 : m(t) = E − z(t−Tr) ; aux semi-pas on interpole l'historique
    const k1 = f(x, t);
    const x2 = x.map((v, j) => v + (h / 2) * k1[j]);
    const k2 = f(x2, t + h / 2);
    const x3 = x.map((v, j) => v + (h / 2) * k2[j]);
    const k3 = f(x3, t + h / 2);
    const x4 = x.map((v, j) => v + h * k3[j]);
    const k4 = f(x4, t + h);
    for (let j = 0; j < N; j++) x[j] += (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]);
    zHist[i] = yOf(x, i * h); // z(t_i) alimente l'historique
    zCount = i + 1;
    if (i % stride === 0 || i === total) {
      const ti = i * h;
      pts.push({ t: ti, y: zAt(ti - Tr) }); // sortie MESURÉE (retardée)
    }
  }
  return pts;
}

export interface ClosedLoopSim {
  pts: Point[];
  tMax: number;
  stable: boolean;
  /** Vrai si la divergence a été détectée sur les données (retard dans la boucle). */
  diverged: boolean;
}

/**
 * Simulation FTBF « prête à animer » : horizon automatique + stabilité.
 * Sans retard : pôles polynomiaux (comportement inchangé).
 * Avec retard : détection SUR LES DONNÉES (les pôles polynomiaux ne voient
 * pas le retard !) — on cherche la divergence |y| > 2,5·|E| (on coupe
 * proprement l'horizon juste après, avec de la divergence VISIBLE), sinon on
 * étend l'horizon jusqu'à établissement ; oscillations toujours non établies
 * au bout de 6 essais (jusqu'à 300 s) ⟹ instable (cas marginal).
 */
export function closedLoopStepAuto(G: TF, E = 1, n = 1600): ClosedLoopSim {
  const Tr = Math.max(0, G.delay);

  if (Tr <= 0) {
    // chemin polynomial historique — strictement inchangé
    const T = G.feedback();
    const poles = T.poles;
    const stable = poles.every((p) => p.re < 1e-9);
    const maxRe = Math.max(...poles.map((p) => p.re), 0);
    const taus = poles.filter((p) => p.re < -1e-9).map((p) => 1 / Math.abs(p.re));
    const tauDom = taus.length ? Math.max(...taus) : 1;
    const tMax = !stable
      ? Math.min(Math.max(3 / Math.max(maxRe, 1e-3), 0.6), 15)
      : Math.min(Math.max(5 * tauDom, 1), 300);
    const pts = simulateStep(T, tMax, n, E);
    return { pts, tMax, stable, diverged: false };
  }

  // horizon de base : dynamique polynomiale + transport (visible en entier)
  const Tpoly = G.feedback();
  const poles = Tpoly.poles;
  const taus = poles.filter((p) => p.re < -1e-9).map((p) => 1 / Math.abs(p.re));
  const tauDom = taus.length ? Math.max(...taus) : 1;
  const span = Math.max(Math.abs(E), 1e-6);
  let H = Math.min(Math.max(5 * tauDom + 3 * Tr + 2, Tr + 2), 60);

  for (let essai = 0; essai < 6; essai++) {
    const pts = simulateClosedLoopStep(G, H, n, E);
    // divergence ? (premier franchissement de 2,5·span)
    let iDiv = -1;
    for (let i = 0; i < pts.length; i++) {
      if (Math.abs(pts[i].y) > 2.5 * span) {
        iDiv = i;
        break;
      }
    }
    if (iDiv >= 0) {
      // on garde de la divergence VISIBLE : ≈ 30 % de temps de plus, au
      // minimum 0,6·Tr + 0,75 s après le franchissement (soufflerie à k
      // énorme : l'explosion est quasi instantanée — on montre sa suite)
      const tDiv = pts[iDiv].t;
      const tCut = Math.min(H, tDiv + Math.max(0.3 * tDiv, 0.6 * Tr + 0.75));
      const cut = simulateClosedLoopStep(G, tCut, n, E);
      return { pts: cut, tMax: tCut, stable: false, diverged: true };
    }
    // établi ? (queue calme : ±3 % de span sur les derniers 20 %)
    const tailStart = Math.floor(pts.length * 0.8);
    const yEnd = pts[pts.length - 1].y;
    let amp = 0;
    for (let i = tailStart; i < pts.length; i++) amp = Math.max(amp, Math.abs(pts[i].y - yEnd));
    if (amp <= 0.03 * span) return { pts, tMax: H, stable: true, diverged: false };
    // pas fini : on double l'horizon (marginal : croissance lente)
    if (H >= 300) {
      // toujours des oscillations croissantes à 300 s ⟹ instable (marginal)
      return { pts, tMax: H, stable: false, diverged: false };
    }
    H = Math.min(H * 2, 300);
  }
  // (boucle défensive : jamais atteinte — le return à H ≥ 300 capture tout)
  return { pts: simulateClosedLoopStep(G, H, n, E), tMax: H, stable: false, diverged: false };
}
