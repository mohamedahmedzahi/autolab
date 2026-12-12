/**
 * AutoLab — Générateur d’« étude complète » (ÉTAPE 6)
 * 1 clic → l'étude structurée du système, façon DS corrigé :
 * modélisation (FTBO/FTBF/pôles), réponse indicielle et performances,
 * précision statique, stabilité (Routh + K critique), analyse harmonique
 * (Bode + marges, Nyquist, Black), correcteur (avant/après) et synthèse.
 *
 * Sortie = données PURES (testables sans navigateur) ; le rendu « papier »
 * est dans src/app/systemes/etude.tsx. Tout est recalculé par le moteur
 * (mêmes formules que le cours de Pr. Chatti) — aucune valeur figée.
 */
import { TF } from './engine/tf';
import { freqResponse, bodeAsymptotic, margins, unwrapDeg, solveKFor } from './engine/freq';
import type { FreqPoint, Margins } from './engine/freq';
import { routhTable, closedLoopDen, criticalK } from './engine/routh';
import { simulateStep, metrics2nd } from './engine/time';
import { closedLoopStepAuto } from './engine/loopsim';
import type { Point } from './engine/time';
import { erreurTable } from './engine/errors';
import { blackAbaque } from './engine/black';
import { correcteurLabel, correcteurFormule } from './engine/correcteur';
import type { CorrecteurState } from './engine/correcteur';
import type { SysModule } from './systems/types';
import { fmtS } from './systems/types';
import { autoRange, numericPerf } from './studio';
import type { NumPerf } from './studio';
import { fmtC } from './engine/complex';

/* ============================== Types ============================== */

export type EtudeTone = 'good' | 'bad' | 'warn' | 'muted' | 'accent';

export interface EtudePill {
  tone: EtudeTone;
  text: string;
}

export interface EtudeKV {
  k: string;
  v: string;
}

/** Spécification de tracé — mappée telle quelle sur le composant <Plot>. */
export interface EtudeSerie {
  pts: { x: number; y: number }[];
  color: string;
  width?: number;
  dash?: string;
  opacity?: number;
}
export interface EtudeRefLine {
  axis: 'x' | 'y';
  at: number;
  color?: string;
  dash?: string;
  label?: string;
}
export interface EtudeMarker {
  x: number;
  y: number;
  color: string;
  label?: string;
  r?: number;
  shape?: 'dot' | 'cross';
  dx?: number;
  dy?: number;
}
export interface EtudePlotSpec {
  caption: string;
  legend?: { color: string; text: string }[];
  width?: number;
  height?: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLog?: boolean;
  keepAspect?: boolean;
  xLabel?: string;
  yLabel?: string;
  series: EtudeSerie[];
  refLines?: EtudeRefLine[];
  markers?: EtudeMarker[];
  xTicksValues?: number[];
}

export interface EtudeRouthData {
  rows: { label: string; coeffs: number[] }[];
  message: string;
  stable: boolean;
  special: string | null;
  signChanges: number;
}

export type EtudeBlock =
  | { kind: 'p'; text: string }
  | { kind: 'formula'; text: string }
  | { kind: 'kv'; caption?: string; rows: EtudeKV[] }
  | { kind: 'table'; head: string[]; rows: string[][]; hiRow?: number }
  | { kind: 'pill'; tone: EtudeTone; text: string }
  | { kind: 'pills'; pills: EtudePill[] }
  | { kind: 'routh'; data: EtudeRouthData }
  | { kind: 'list'; items: string[] }
  | { kind: 'plot'; plot: EtudePlotSpec };

export interface EtudeSection {
  num: string;
  title: string;
  blocks: EtudeBlock[];
}

export interface Etude {
  title: string;
  subtitle: string;
  source: string;
  date: string;
  badges: EtudePill[];
  donnees: EtudeKV[];
  sections: EtudeSection[];
}

export interface EtudeOptions {
  /** Système physique (paramètres réels) — absent en mode Studio. */
  sys?: SysModule;
  /** Valeurs courantes des paramètres (panneau de gauche). */
  values?: Record<string, number>;
  /** FTBO courante (correcteur appliqué s'il est actif). */
  G: TF;
  /** FTBO sans correcteur (pour l'avant/après) — défaut : G. */
  G0?: TF;
  /** Boucle pour Routh : D(p) = 1 + K·Grouth(p) — défaut : G avec K = 1. */
  Grouth?: TF;
  /** Gain de boucle courant (ex. A de l'antenne) — défaut : 1. */
  K?: number;
  /** Correcteur actif (structure ≠ 'aucun'). */
  corr?: CorrecteurState;
  /** Date affichée (pour les tests). */
  date?: string;
}

/* ======================= Palette « papier » ======================= */

/** Couleurs des tracés sur fond papier clair (contraste sur blanc). */
export const EP = {
  accent: '#0e7490', // cyan foncé — courbe principale
  amber: '#b45309', // ambre foncé — asymptotes / entrée
  violet: '#6d28d9', // violet — miroir Nyquist, iso-phases
  good: '#047857', // vert foncé — marges, verdicts
  bad: '#dc2626', // rouge — point critique, instable
  gray: '#64748b', // gris — courbe « avant »
  isoM: 'rgba(4,120,87,0.5)', // iso-modules de l'abaque de Black
  isoP: 'rgba(109,40,217,0.45)', // iso-phases
  unit: 'rgba(100,116,139,0.5)', // cercle unité
  axis: '#b6c3d6', // axes d'un plan de pôles
} as const;

/* ============================ Helpers ============================ */

const n = fmtS;
const deg = (x: number | null, d = 1) => (x === null ? '—' : `${n(x, d)}°`);
const db = (x: number | null, d = 1) => (x === null ? '—' : `${n(x, d)} dB`);
const pct = (x: number | null, d = 1) => (x === null ? '—' : `${n(x, d)} %`);

/** Point de données le plus proche d'une pulsation (comme l'onglet Bode). */
function nearest(freq: FreqPoint[], w: number): FreqPoint {
  let best = freq[0];
  let bd = Infinity;
  const lw = Math.log10(Math.max(w, 1e-12));
  for (const p of freq) {
    const d = Math.abs(Math.log10(Math.max(p.w, 1e-12)) - lw);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Phase dépliée à la pulsation w. */
function unwrapAt(freq: FreqPoint[], w: number): number {
  const ph = unwrapDeg(freq.map((p) => p.phaseDeg));
  for (let i = 0; i < freq.length; i++) {
    if (Math.abs(Math.log10(Math.max(freq[i].w, 1e-12)) - Math.log10(Math.max(w, 1e-12))) < 1e-9) return ph[i];
  }
  return ph[0] ?? nearest(freq, w).phaseDeg;
}

/** Gain statique de boucle selon la classe (Kp, Kv ou Ka). */
function gainStatique(g: TF): number {
  const a = g.classe;
  if (a === 0) return g.dcGain;
  const strip = g.den.slice(a);
  if (!strip.length) return NaN;
  return g.num[0] / strip[0];
}

/** εp d'une FTBO (retour unitaire) : 1/(1+Kp) si classe 0, 0 sinon (∞ si Kp ∞). */
function epOf(g: TF): string {
  const a = g.classe;
  const K = gainStatique(g);
  const e = erreurTable(a, isFinite(K) ? K : 1).ep;
  return e === null ? '∞' : n(e, 4);
}

/**
 * Performances numériques de la boucle fermée — EXACTES retard compris (F5).
 * G.delay > 0 ⟹ simulation DDE (le retard est DANS la boucle, cf. loopsim.ts :
 * plate pendant Tr, puis dynamique réelle — oscillations et divergence au-delà
 * du gain critique deviennent visibles) ; sinon chemin polynomial historique
 * inchangé (T = G.feedback(), RK4).
 */
function perfOfBoucle(Gbo: TF): { pts: Point[]; perf: NumPerf; tMax: number; stable: boolean } {
  if (Gbo.delay > 0) {
    const sim = closedLoopStepAuto(Gbo, 1, 1200);
    return { pts: sim.pts, perf: numericPerf(sim.pts), tMax: sim.tMax, stable: sim.stable };
  }
  const T = Gbo.feedback();
  const poles = T.poles;
  const stable = poles.every((p) => p.re < 1e-9);
  const maxRe = Math.max(...poles.map((p) => p.re), 0);
  const taus = poles.filter((p) => p.re < -1e-9).map((p) => 1 / Math.abs(p.re));
  const tauDom = taus.length ? Math.max(...taus) : 1;
  const tMax = stable
    ? Math.min(Math.max(5 * tauDom, 2), 80)
    : Math.min(Math.max(3 / maxRe, 1), 20);
  const pts = simulateStep(T, tMax, 1200);
  return { pts, perf: numericPerf(pts), tMax, stable };
}

/** Symbole d'appréciation (✓ / ⚠ / ✗) façon copie corrigée. */
function verdictSym(ok: boolean | null): string {
  return ok === null ? '—' : ok ? '✓' : '✗';
}

/* ========================= Générateur ========================= */

export function genererEtude(o: EtudeOptions): Etude {
  const { sys, values, G } = o;
  const corrActif = o.corr !== undefined && o.corr.structure !== 'aucun';
  const G0 = o.G0 ?? G;
  const K = o.K ?? 1;
  const Grouth = o.Grouth ?? G;
  const modeSysteme = sys !== undefined;

  /* ---------- calculs communs ---------- */
  const T = G.feedback();
  const T0 = corrActif ? G0.feedback() : T;
  const poles = T.poles;
  // F5 : avec retard, les pôles polynomiaux de T = G/(1+G) ne voient PAS la
  // boucle réelle — la stabilité se juge sur la simulation DDE exacte.
  const stableBF = G.delay > 0 ? closedLoopStepAuto(G, 1, 1200).stable : poles.every((p) => p.re < 1e-9);
  const alpha = G.classe;
  const Kstat = gainStatique(G);

  const [wMin, wMax] = autoRange(G);
  const freq = freqResponse(G, wMin, wMax, 600);
  const marg = margins(G, wMin / 1.5, wMax * 1.5, 8000);
  const asym = bodeAsymptotic(G, wMin, wMax);
  const c2G = G.canonical2();

  /* ---------- en-tête ---------- */
  const badges: EtudePill[] = [];
  if (modeSysteme) {
    badges.push(
      sys.real === true
        ? { tone: 'good', text: `Paramètres attestés — ${sys.source}` }
        : { tone: 'warn', text: `Scénario pédagogique — ${sys.source}` },
    );
  } else {
    badges.push({ tone: 'muted', text: 'FTBO composée dans le Studio FTBO' });
  }
  badges.push({ tone: 'accent', text: `Classe ${alpha}` });
  if (G.delay > 0) badges.push({ tone: 'warn', text: `Retard Tr = ${n(G.delay, 2)} s` });
  if (corrActif) badges.push({ tone: 'accent', text: `Correcteur ${correcteurLabel(o.corr!)} actif` });
  badges.push(
    stableBF
      ? { tone: 'good', text: 'Boucle fermée stable' }
      : { tone: 'bad', text: 'Boucle fermée instable' },
  );

  const donnees: EtudeKV[] = [];
  if (modeSysteme && values) {
    for (const p of sys.params) {
      const v = values[p.key] ?? sys.defaults[p.key];
      donnees.push({ k: `${p.label}${p.isGain ? ' ★' : ''}`, v: `${n(v, 4)} ${p.unit}` });
    }
    if (corrActif) donnees.push({ k: 'Correcteur C(p)', v: correcteurLabel(o.corr!) });
  } else {
    donnees.push({ k: 'FTBO G(p)', v: G.toString() });
    donnees.push({ k: 'Classe', v: String(alpha) });
    if (corrActif) donnees.push({ k: 'Correcteur', v: correcteurLabel(o.corr!) });
  }

  const sections: EtudeSection[] = [];

  /* ================= I. Modélisation ================= */
  {
    const blocks: EtudeBlock[] = [];
    blocks.push({
      kind: 'p',
      text: modeSysteme
        ? sys.description[0]
        : "La FTBO étudiée est celle composée dans le Studio FTBO avec les briques du cours (gain, 1/p, 1/(1+τp), 1+τp, 2ᵉ ordre, retard). L'étude ci-dessous s'applique à la boucle fermée à retour unitaire T = G/(1+G).",
    });
    if (modeSysteme && sys.equations.length) {
      blocks.push({ kind: 'kv', caption: 'Équations du système', rows: sys.equations.map((e) => ({ k: e.label, v: e.eq })) });
      if (sys.description[1]) blocks.push({ kind: 'p', text: sys.description[1] });
    }
    blocks.push({ kind: 'formula', text: `FTBO :  G(p) = ${G.toString()}` });

    const c1G = G.canonical1();
    const zerosG = G.zeros.filter((z) => Math.abs(z.im) > 1e-9 || Math.abs(z.re) > 1e-9);
    const kLabel = alpha === 0 ? 'Kp = G(0)' : alpha === 1 ? 'Kv = lim p·G(p)' : 'Ka = lim p²·G(p)';
    const rowsI: EtudeKV[] = [
      { k: 'Classe', v: `${alpha} (${alpha === 0 ? 'aucune intégration' : alpha === 1 ? 'une intégration' : 'deux intégrations'})` },
      { k: 'Ordre du dénominateur', v: String(G.order) },
      {
        k: 'Forme canonique',
        v: c2G
          ? `2ᵉ ordre : K = ${n(c2G.K, 3)}, m = ${n(c2G.m, 3)}, ω₀ = ${n(c2G.w0, 3)} rad/s`
          : c1G
            ? `1ᵉʳ ordre : K = ${n(c1G.K, 3)}, τ = ${n(c1G.tau, 3)} s`
            : 'générale (produit de briques)',
      },
      { k: kLabel, v: isFinite(Kstat) ? n(Kstat, 4) : '∞' },
      { k: 'Pôles de G', v: G.poles.map((p) => fmtC(p, 3)).join('  ;  ') },
    ];
    if (zerosG.length) rowsI.push({ k: 'Zéros de G', v: zerosG.map((z) => fmtC(z, 3)).join('  ;  ') });
    if (G.delay > 0) rowsI.push({ k: 'Retard de transport', v: `Tr = ${n(G.delay, 2)} s` });
    blocks.push({ kind: 'kv', rows: rowsI });

    blocks.push({ kind: 'formula', text: `FTBF :  T(p) = G/(1+G) = ${T.toString()}` });

    // carte des pôles de la FTBF
    {
      const res = poles.map((p) => p.re);
      const ims = poles.map((p) => Math.abs(p.im));
      const xLo = Math.min(-1, ...res);
      const xHi = Math.max(0.5, ...res);
      const pad = 0.12 * Math.max(xHi - xLo, 1);
      const yA = Math.max(1, ...ims) * 1.3;
      blocks.push({
        kind: 'plot',
        plot: {
          caption: `Carte des pôles de la FTBF — ${poles.length} pôle(s), tous à demi-plan gauche ⇔ stable`,
          width: 470,
          height: 380,
          keepAspect: true,
          xMin: xLo - pad,
          xMax: xHi + pad,
          yMin: -yA,
          yMax: yA,
          xLabel: 'Re(p)',
          yLabel: 'Im(p)',
          series: [],
          refLines: [
            { axis: 'y', at: 0, color: EP.axis },
            { axis: 'x', at: 0, color: EP.axis },
          ],
          markers: poles.map((p) => ({
            x: p.re,
            y: p.im,
            color: p.re < 1e-9 ? EP.good : EP.bad,
            label: fmtC(p, 2),
            r: 4.5,
            dx: 7,
            dy: -7,
          })),
        },
      });
    }
    blocks.push({
      kind: 'pill',
      tone: stableBF ? 'good' : 'bad',
      text: stableBF
        ? G.delay > 0
          ? `FTBF stable : boucle réelle simulée avec le retard Tr = ${n(G.delay, 2)} s DANS la boucle (DDE — le revers le confirme)`
          : `FTBF stable : tous les pôles sont à partie réelle négative`
        : G.delay > 0
          ? `FTBF instable : le retard DANS la boucle fait croître l'oscillation (les pôles polynomiaux ignorent le retard — critère de Nyquist)`
          : `FTBF instable : ${poles.filter((p) => p.re >= 1e-9).length} pôle(s) à partie réelle positive ou nulle`,
    });
    sections.push({ num: 'I', title: 'Modélisation — FTBO, FTBF et pôles', blocks });
  }

  /* ================= II. Réponse indicielle ================= */
  {
    const blocks: EtudeBlock[] = [];
    const { pts, perf, tMax } = perfOfBoucle(G);
    const c2 = T.canonical2();
    const met = c2 && stableBF ? metrics2nd(c2.K, c2.m, c2.w0) : null;
    const regimeTxt = met
      ? met.regime === 'pseudo'
        ? `Pseudo-périodique (m = ${n(c2!.m, 3)} < 1)`
        : met.regime === 'critique'
          ? `Critique (m = ${n(c2!.m, 3)} = 1)`
          : `Apériodique (m = ${n(c2!.m, 3)} > 1)`
      : G.delay > 0
        ? `Retard DANS la boucle — lecture numérique (DDE exacte, retard compris)`
        : 'Système d’ordre > 2 — lecture numérique (RK4)';

    if (G.delay > 0) {
      blocks.push({
        kind: 'pill',
        tone: 'good',
        text: `Retard e^(−Tr·p) simulé en temporel DANS la boucle (DDE exacte) : la courbe est plate pendant Tr = ${n(G.delay, 2)} s puis montre la dynamique réelle — l'instabilité au-delà du gain critique devient visible`,
      });
    }

    const yVals = pts.map((p) => p.y).concat([1]);
    let yMin = Math.min(0, ...yVals);
    let yMax = Math.max(...yVals, 0.1);
    const padY = 0.1 * (yMax - yMin) || 0.1;
    yMin -= padY;
    yMax += padY;
    const yFin = isFinite(T.dcGain) ? T.dcGain : perf.yFinal;
    const markers: EtudeMarker[] = [];
    const refLines: EtudeRefLine[] = [
      { axis: 'y', at: 1, color: EP.amber, dash: '6 4', label: 'entrée' },
    ];
    if (met && met.regime === 'pseudo' && met.Dpct !== null && met.t1 !== null) {
      markers.push({ x: met.t1, y: yFin * (1 + met.Dpct / 100), color: EP.accent, label: 't₁ — premier dépassement', dx: 8, dy: -6 });
    }
    if (perf.tr5 !== null && stableBF) {
      refLines.push({ axis: 'x', at: perf.tr5, color: EP.good, dash: '4 4', label: 't_r 5 %' });
    }
    blocks.push({
      kind: 'plot',
      plot: {
        caption: `Réponse indicielle s(t) — échelon unitaire, t ∈ [0 ; ${n(tMax, 2)}] s (${G.delay > 0 ? 'DDE, retard dans la boucle' : 'RK4'}, moteur AutoLab)`,
        width: 720,
        height: 290,
        xMin: 0,
        xMax: tMax,
        yMin,
        yMax,
        xLabel: 't (s)',
        yLabel: 's(t)',
        series: [{ pts: pts.map((p) => ({ x: p.t, y: p.y })), color: EP.accent, width: 2.2 }],
        refLines,
        markers: stableBF ? markers : [],
        legend: [
          { color: EP.accent, text: 'sortie s(t)' },
          { color: EP.amber, text: 'consigne (échelon)' },
          { color: EP.good, text: 't_r 5 %' },
        ],
      },
    });

    const rowsII: EtudeKV[] = [{ k: 'Régime', v: regimeTxt }];
    if (met && met.regime === 'pseudo') {
      rowsII.push({ k: 'Dépassement D%', v: `D% = 100·e^(−πm/√(1−m²)) = ${pct(met.Dpct, 1)}` });
      rowsII.push({ k: 'Premier dépassement t₁', v: `t₁ = π/(ω₀√(1−m²)) = ${n(met.t1 ?? 0, 3)} s` });
      rowsII.push({ k: 'Pseudo-période Tp', v: `Tp = 2·t₁ = ${n(met.Tp ?? 0, 3)} s` });
    } else if (perf.Dpct !== null) {
      rowsII.push({ k: 'Dépassement D% (mesuré)', v: pct(perf.Dpct, 1) });
      if (perf.tPeak !== null && stableBF) {
        rowsII.push({ k: 'Premier dépassement t₁ (mesuré)', v: `${n(perf.tPeak, 3)} s (t₁/Tp du cours : formules du 2ᵉ ordre canonique uniquement)` });
      }
    }
    rowsII.push({
      k: 'Temps de réponse t_r (5 %)',
      v: `${perf.tr5 === null ? '—' : `${n(perf.tr5, 3)} s`}${met && met.tr5Approx !== null ? `  (≈ 3/(m·ω₀) = ${n(met.tr5Approx, 3)} s)` : ''}`,
    });
    rowsII.push({
      k: 'Valeur finale s(∞)',
      v: `${n(perf.yFinal, 4)}${isFinite(T.dcGain) ? `  (gain statique de T : ${n(T.dcGain, 4)})` : ''}`,
    });
    if (stableBF && Math.abs((isFinite(T.dcGain) ? T.dcGain : perf.yFinal) - 1) > 0.02) {
      rowsII.push({
        k: 'Erreur statique εp = 1 − s(∞)',
        v: n(1 - (isFinite(T.dcGain) ? T.dcGain : perf.yFinal), 4),
      });
    }
    blocks.push({ kind: 'kv', caption: 'Performances', rows: rowsII });

    const pills: EtudePill[] = [];
    if (!stableBF) {
      pills.push({ tone: 'bad', text: 'Réponse divergente : la boucle fermée est instable — voir Routh (IV)' });
    } else {
      const D = met?.Dpct ?? perf.Dpct;
      pills.push(
        D === null || D <= 15
          ? { tone: 'good', text: `Dépassement ${D === null ? 'nul' : `${n(D, 1)} %`} : amortissement correct` }
          : D <= 35
            ? { tone: 'warn', text: `Dépassement ${n(D, 1)} % : amortissement à surveiller` }
            : { tone: 'bad', text: `Dépassement ${n(D, 1)} % très important : m ≪ 1` },
      );
    }
    blocks.push({ kind: 'pills', pills });
    sections.push({ num: 'II', title: 'Réponse indicielle et performances', blocks });
  }

  /* ================= III. Précision ================= */
  {
    const blocks: EtudeBlock[] = [];
    const kLabel = alpha === 0 ? 'Kp = G(0)' : alpha === 1 ? 'Kv = lim p·G(p)' : 'Ka = lim p²·G(p)';
    const err = erreurTable(alpha, isFinite(Kstat) ? Kstat : 1);
    const f = (v: number | null) => (v === null ? '∞' : n(v, 4));
    const sym = [
      ['1/(1+Kp)', '∞', '∞'],
      ['0', '1/Kv', '∞'],
      ['0', '0', '1/Ka'],
    ];
    blocks.push({
      kind: 'p',
      text: `La classe α = ${alpha} de la FTBO (nombre d'intégrations en chaîne directe) fixe le tableau des erreurs statiques de la boucle fermée. Ici ${kLabel} = ${isFinite(Kstat) ? n(Kstat, 4) : '∞'}, d'où la ligne ${alpha} calculée ci-dessous.`,
    });
    blocks.push({
      kind: 'table',
      head: ['Classe', 'εp — échelon (position)', 'εv — rampe (vitesse)', 'εa — accélération'],
      rows: ([0, 1, 2] as const).map((cl) => {
        const cur = cl === alpha;
        const r = erreurTable(cl, isFinite(Kstat) ? Kstat : 1);
        return [
          `${cl}${cur ? '  ← courant' : ''}`,
          cur ? f(r.ep) : sym[cl][0],
          cur ? f(r.ev) : sym[cl][1],
          cur ? f(r.ea) : sym[cl][2],
        ];
      }),
      hiRow: alpha,
    });
    const pills: EtudePill[] = [];
    if (alpha === 0) {
      pills.push({ tone: 'warn', text: `Classe 0 : εp = ${f(err.ep)} ≠ 0 et εv = ∞ — une intégration (PI/PID) annulerait εp` });
    } else if (alpha === 1) {
      pills.push({ tone: 'good', text: `Classe 1 : εp = 0, mais εv = ${f(err.ev)} à la rampe — une 2ᵉ intégration l'annulerait` });
    } else {
      pills.push({ tone: 'good', text: 'Classe 2 : εp = εv = 0 — seule l’erreur en accélération subsiste' });
    }
    blocks.push({ kind: 'pills', pills });
    sections.push({ num: 'III', title: 'Précision — erreurs statiques', blocks });
  }

  /* ================= IV. Stabilité — Routh ================= */
  {
    const blocks: EtudeBlock[] = [];
    if (G.delay > 0) {
      blocks.push({
        kind: 'p',
        text: `G(p) contient un retard e^(−Tr·p) : D(p) = 1 + K·G(p) n'est plus un polynôme, le critère de Routh est inapplicable. L'étude de stabilité passe par le lieu de Nyquist (section V) : le retard fait chuter la phase de −Tr·ω sans limite.`,
      });
      const reversOK = (marg.mPhiDeg === null || marg.mPhiDeg > 0) && (marg.mGDdB === null || marg.mGDdB > 0);
      blocks.push({
        kind: 'pill',
        tone: reversOK ? 'good' : 'bad',
        text: reversOK
          ? `Critère du revers respecté (mφ = ${deg(marg.mPhiDeg)}, mG = ${db(marg.mGDdB)}) → BF stable malgré le retard`
          : 'Critère du revers violé → BF instable',
      });
    } else {
      const den = closedLoopDen(Grouth, K);
      const lc = den[den.length - 1];
      const D = den.map((c) => c / lc);
      const rt = routhTable(D);
      const kcrit = criticalK(Grouth);
      const modeK = o.K !== undefined;
      blocks.push({
        kind: 'formula',
        text: `Polynôme caractéristique :  D(p) = 1${modeK ? ` + ${n(K, 3)}·G₀(p)` : ' + G(p)'} = ${polyDesc(D)}`,
      });
      blocks.push({ kind: 'routh', data: { rows: rt.rows, message: rt.message, stable: rt.stable, special: rt.special ?? null, signChanges: rt.signChanges } });
      const rowsIV: EtudeKV[] = [];
      if (modeK) rowsIV.push({ k: 'Gain de boucle courant', v: `K = ${n(K, 3)}` });
      if (kcrit === null) {
        rowsIV.push({ k: 'K critique', v: 'aucun K > 0 stable trouvé' });
      } else if (isFinite(kcrit)) {
        rowsIV.push({ k: 'K critique', v: n(kcrit, 2) });
        if (modeK && K > 0) {
          rowsIV.push({ k: 'Marge sur le gain', v: `${n(((kcrit - K) / K) * 100, 1)} % avant l'instabilité` });
        }
      } else {
        rowsIV.push({ k: 'K critique', v: '∞ — stable pour tout K > 0' });
      }
      blocks.push({ kind: 'kv', rows: rowsIV });
      blocks.push({
        kind: 'pill',
        tone: rt.stable ? 'good' : rt.special === 'zero-row' && rt.signChanges === 0 ? 'warn' : 'bad',
        text: rt.stable
          ? `1ʳᵉ colonne sans changement de signe → BF stable (K = ${n(K, 3)})`
          : rt.special === 'zero-row' && rt.signChanges === 0
            ? 'Limite de stabilité — racines imaginaires pures ±jω (oscillateur)'
            : `${rt.signChanges} changement(s) de signe dans la 1ʳᵉ colonne → BF instable`,
      });
    }
    sections.push({ num: 'IV', title: 'Stabilité — critère de Routh', blocks });
  }

  /* ================= V. Analyse harmonique ================= */
  {
    const blocks: EtudeBlock[] = [];
    const phases = unwrapDeg(freq.map((p) => p.phaseDeg));
    const asymPts: { x: number; y: number }[] = [];
    for (const seg of asym.segments) {
      if (seg.wEnd <= seg.wStart || seg.wStart <= 0) continue;
      const cnt = Math.max(1, Math.ceil(Math.log10(seg.wEnd / seg.wStart) * 6));
      for (let i = 0; i < cnt; i++) {
        const w = seg.wStart * Math.pow(seg.wEnd / seg.wStart, i / cnt);
        asymPts.push({ x: w, y: seg.dBStart + seg.slope * Math.log10(w / seg.wStart) });
      }
    }
    const dbs = freq.map((p) => p.modDB);
    let gMin = Math.floor((Math.min(...dbs) - 6) / 20) * 20;
    let gMax = Math.ceil((Math.max(...dbs) + 6) / 20) * 20;
    if (gMax - gMin < 40) gMax = gMin + 40;
    let pMin = Math.floor((Math.min(...phases, -180) - 12) / 45) * 45;
    let pMax = Math.ceil((Math.max(...phases, 0) + 12) / 45) * 45;
    if (pMax - pMin < 90) pMax = pMin + 90;

    const atGain = marg.wGain !== null ? nearest(freq, marg.wGain) : null;
    const atPhase = marg.wPhase !== null ? nearest(freq, marg.wPhase) : null;
    const res = c2G && c2G.m < Math.SQRT1_2 - 1e-9
      ? { wr: c2G.w0 * Math.sqrt(Math.max(0, 1 - 2 * c2G.m * c2G.m)), mod: c2G.K / (2 * c2G.m) }
      : null;

    const gainMarkers: EtudeMarker[] = [];
    if (atGain && marg.mPhiDeg !== null)
      gainMarkers.push({ x: atGain.w, y: 0, color: EP.good, label: `mφ = ${n(marg.mPhiDeg, 1)}°`, dy: -10 });
    if (atPhase && marg.mGDdB !== null)
      gainMarkers.push({ x: atPhase.w, y: atPhase.modDB, color: EP.good, label: `mG = ${n(marg.mGDdB, 1)} dB`, dy: -10 });
    if (res) gainMarkers.push({ x: res.wr, y: 20 * Math.log10(res.mod), color: EP.violet, label: 'résonance', dy: 12 });

    blocks.push({
      kind: 'plot',
      plot: {
        caption: 'Diagramme de Bode — gain (dB) : courbe exacte et asymptotes (briques du cours)',
        width: 720,
        height: 225,
        xLog: true,
        xMin: wMin,
        xMax: wMax,
        yMin: gMin,
        yMax: gMax,
        xLabel: 'ω (rad/s)',
        yLabel: '|G| (dB)',
        series: [
          { pts: freq.map((p) => ({ x: p.w, y: p.modDB })), color: EP.accent, width: 2.2 },
          { pts: asymPts, color: EP.amber, width: 1.7, dash: '7 5' },
        ],
        refLines: [
          { axis: 'y', at: 0, color: EP.gray, dash: '3 4', label: '0 dB' },
          ...asym.corners.slice(0, 6).map((w) => ({ axis: 'x' as const, at: w, color: 'rgba(180,83,9,0.35)', dash: '2 5' })),
        ],
        markers: gainMarkers,
        legend: [
          { color: EP.accent, text: '|G(jω)| exacte' },
          { color: EP.amber, text: 'asymptotes (pentes)' },
          { color: EP.good, text: 'marges' },
        ],
      },
    });
    blocks.push({
      kind: 'plot',
      plot: {
        caption: 'Diagramme de Bode — phase (°), dépliée',
        width: 720,
        height: 225,
        xLog: true,
        xMin: wMin,
        xMax: wMax,
        yMin: pMin,
        yMax: pMax,
        xLabel: 'ω (rad/s)',
        yLabel: 'φ (°)',
        series: [{ pts: freq.map((p, i) => ({ x: p.w, y: phases[i] })), color: EP.accent, width: 2.2 }],
        refLines: [
          { axis: 'y', at: -180, color: EP.amber, dash: '5 4', label: '−180°' },
          ...(marg.wGain !== null ? [{ axis: 'x' as const, at: marg.wGain, color: 'rgba(4,120,87,0.4)', dash: '4 4' }] : []),
        ],
        markers:
          atGain && marg.mPhiDeg !== null
            ? [{ x: atGain.w, y: unwrapAt(freq, atGain.w), color: EP.good, label: `mφ = ${n(marg.mPhiDeg, 1)}°`, dy: -10 }]
            : [],
      },
    });

    const rowsV: EtudeKV[] = [
      { k: 'Marge de phase mφ = 180° + φ(ω_0dB)', v: deg(marg.mPhiDeg, 1) },
      { k: 'Pulsation de croisement (|G| = 0 dB)', v: marg.wGain === null ? '—' : `${n(marg.wGain, 3)} rad/s` },
      { k: 'Marge de gain mG = −20·log|G(jω_−180°)|', v: db(marg.mGDdB, 1) },
      { k: 'Pulsation de passage à −180°', v: marg.wPhase === null ? '—' : `${n(marg.wPhase, 3)} rad/s` },
    ];
    // Recette n°3 des annales : K à rebours (mφ = 45°, mG = 10 dB) — la question
    // récurrente « déterminer K pour … » (2018/2020/2023) résolue par le moteur.
    const k45 = solveKFor(G, 'mphi', 45, { iters: 22, nGrid: 1000 });
    const kMg10 = solveKFor(G, 'mg', 10, { iters: 22, nGrid: 1000 });
    rowsV.push({
      k: 'K(mφ = 45°) — cahier des charges (recette n°3)',
      v: k45 === null ? 'inatteignable' : `× ${n(k45, 2)} (multiplicateur du gain de boucle)`,
    });
    rowsV.push({
      k: 'K(mG = 10 dB) — cahier des charges',
      v: kMg10 === null ? 'inatteignable' : `× ${n(kMg10, 2)} (multiplicateur du gain de boucle)`,
    });
    if (res) {
      rowsV.push({ k: 'Résonance (m < 0,707)', v: `ω_r = ${n(res.wr, 2)} rad/s · |G(jω_r)| = K/2m = ${n(res.mod, 2)}` });
    } else {
      rowsV.push({ k: 'Résonance', v: 'aucune (m ≥ 0,707 ou ordre ≤ 1)' });
    }
    blocks.push({ kind: 'kv', caption: 'Marges de stabilité', rows: rowsV });

    // Nyquist
    {
      const pos = freq.map((p) => ({ x: p.re, y: p.im }));
      const mods = freq.map((p) => Math.hypot(p.re, p.im));
      const R = Math.min(Math.max(...mods) * 1.05, 8);
      const vis = pos.filter((p) => Math.hypot(p.x, p.y) <= R);
      let xMin = Math.min(-1.35, ...vis.map((p) => p.x));
      let xMax = Math.max(0.55, ...vis.map((p) => p.x));
      const yA = Math.min(Math.max(1.25, ...vis.map((p) => Math.abs(p.y))) * 1.12, 4.6);
      const padx = 0.08 * (xMax - xMin);
      xMin -= padx;
      xMax += padx;
      const circle: { x: number; y: number }[] = [];
      for (let i = 0; i <= 90; i++) {
        const t = (2 * Math.PI * i) / 90;
        circle.push({ x: Math.cos(t), y: Math.sin(t) });
      }
      const nqMarkers: EtudeMarker[] = [{ x: -1, y: 0, color: EP.bad, shape: 'cross', r: 5, label: '−1', dx: 8, dy: 14 }];
      if (atGain) nqMarkers.push({ x: atGain.re, y: atGain.im, color: EP.amber, label: '|G| = 1', dx: 8, dy: -8 });
      if (atPhase && marg.mGDdB !== null)
        nqMarkers.push({ x: atPhase.re, y: atPhase.im, color: EP.good, label: `mG = ${n(marg.mGDdB, 1)} dB`, dx: 8, dy: 16 });
      blocks.push({
        kind: 'plot',
        plot: {
          caption: 'Lieu de Nyquist — G(jω), ω croissant (le miroir ω < 0 est symétrique)',
          width: 500,
          height: 440,
          keepAspect: true,
          xMin,
          xMax,
          yMin: -yA,
          yMax: yA,
          xLabel: 'Re(G)',
          yLabel: 'Im(G)',
          series: [
            { pts: circle, color: EP.unit, width: 1, dash: '4 5' },
            { pts: pos.map((p) => ({ x: p.x, y: -p.y })), color: EP.violet, width: 1.3, dash: '6 5', opacity: 0.7 },
            { pts: pos, color: EP.accent, width: 2.3 },
          ],
          markers: nqMarkers,
          legend: [
            { color: EP.accent, text: 'ω > 0' },
            { color: EP.violet, text: 'miroir ω < 0' },
            { color: EP.bad, text: 'point critique −1' },
          ],
        },
      });
    }

    // Black
    {
      const phBlack = phases.map((v) => (v > 0 ? v - 360 : v));
      const curve = freq.map((p, i) => ({ x: phBlack[i], y: p.modDB })).filter((p) => p.x >= -360 && p.x <= 0);
      const dbsB = curve.map((p) => p.y);
      const gMinB = Math.max(-100, Math.floor((Math.min(...dbsB) - 10) / 10) * 10);
      const gMaxB = Math.min(80, Math.ceil((Math.max(...dbsB) + 10) / 10) * 10);
      const gMaxB2 = gMaxB - gMinB < 60 ? gMinB + 60 : gMaxB;
      const aba = blackAbaque({ gainMin: gMinB, gainMax: gMaxB2 });
      const series: EtudeSerie[] = [];
      const blMarkers: EtudeMarker[] = [];
      const labelPoint = (piece: { phaseDeg: number; gainDB: number }[]) => {
        let best = piece[0];
        let bd = -1;
        for (const p of piece) {
          const d = Math.max(Math.abs(p.phaseDeg + 180) / 180, Math.abs(p.gainDB) / 12);
          if (d > bd) {
            bd = d;
            best = p;
          }
        }
        return best;
      };
      for (const c of aba.isoModule) {
        for (const piece of c.pieces) {
          series.push({ pts: piece.map((p) => ({ x: p.phaseDeg, y: p.gainDB })), color: EP.isoM, width: 1 });
          if (piece.length > 5) {
            const q = labelPoint(piece);
            blMarkers.push({ x: q.phaseDeg, y: q.gainDB, color: EP.good, label: c.label, r: 1.2, dx: 4, dy: -3 });
          }
        }
      }
      for (const c of aba.isoPhase) {
        for (const piece of c.pieces) {
          series.push({ pts: piece.map((p) => ({ x: p.phaseDeg, y: p.gainDB })), color: EP.isoP, width: 1 });
          if (piece.length > 5) {
            const q = labelPoint(piece);
            blMarkers.push({ x: q.phaseDeg, y: q.gainDB, color: EP.violet, label: c.label, r: 1.2, dx: 4, dy: -3 });
          }
        }
      }
      series.push({ pts: curve, color: EP.accent, width: 2.3 });
      blMarkers.push({ x: -180, y: 0, color: EP.bad, shape: 'cross', r: 5, label: '−180° / 0 dB', dx: 8, dy: 12 });
      if (atGain && marg.mPhiDeg !== null)
        blMarkers.push({ x: unwrapAt(freq, atGain.w), y: atGain.modDB, color: EP.good, label: `mφ = ${n(marg.mPhiDeg, 1)}°`, dx: 7, dy: -8 });
      const xTicks: number[] = [];
      for (let v = -360; v <= 0; v += 45) xTicks.push(v);
      blocks.push({
        kind: 'plot',
        plot: {
          caption: 'Lieu de Black dans l’abaque de Black-Nichols — la FTBF T = G/(1+G) se lit directement',
          width: 720,
          height: 440,
          xMin: -360,
          xMax: 0,
          yMin: gMinB,
          yMax: gMaxB2,
          xLabel: 'φ(G) (°)',
          yLabel: '|G| (dB)',
          series,
          markers: blMarkers,
          xTicksValues: xTicks,
          legend: [
            { color: EP.accent, text: 'G(jω)' },
            { color: EP.good, text: 'iso-modules |T| (dB)' },
            { color: EP.violet, text: 'iso-phases arg T (°)' },
            { color: EP.bad, text: 'point critique' },
          ],
        },
      });
    }

    const mphiOK = marg.mPhiDeg === null || marg.mPhiDeg > 0;
    const mgOK = marg.mGDdB === null || marg.mGDdB > 0;
    blocks.push({
      kind: 'pill',
      tone: marg.mPhiDeg === null && marg.mGDdB === null ? 'muted' : !mphiOK || !mgOK ? 'bad' : 'good',
      text:
        marg.mPhiDeg === null && marg.mGDdB === null
          ? 'Pas de croisement 0 dB ni −180° : le revers ne se lit pas directement'
          : !mphiOK || !mgOK
            ? 'Critère du revers violé → BF instable'
            : `Critère du revers respecté (mφ = ${deg(marg.mPhiDeg)}, mG = ${db(marg.mGDdB)}) → BF stable`,
    });
    sections.push({ num: 'V', title: 'Analyse harmonique — Bode, Nyquist, Black', blocks });
  }

  /* ================= VI. Correction ================= */
  {
    const blocks: EtudeBlock[] = [];
    if (corrActif) {
      const alpha0 = G0.classe;
      const per0 = perfOfBoucle(G0);
      const per1 = perfOfBoucle(G);
      const [wMin0, wMax0] = autoRange(G0);
      const marg0: Margins = margins(G0, wMin0 / 1.5, wMax0 * 1.5, 8000);
      const c2T0 = T0.canonical2();
      const met0 = c2T0 && per0.perf.yFinal > 0 ? metrics2nd(c2T0.K, c2T0.m, c2T0.w0) : null;
      const D0 = met0?.Dpct ?? per0.perf.Dpct;
      const D1 = (() => {
        const c2T = T.canonical2();
        return c2T ? metrics2nd(c2T.K, c2T.m, c2T.w0).Dpct : per1.perf.Dpct;
      })();
      blocks.push({ kind: 'formula', text: `Correcteur :  C(p) = ${correcteurFormule(o.corr!)}   (${correcteurLabel(o.corr!)})` });
      blocks.push({ kind: 'formula', text: `FTBO corrigée :  C(p)·G(p) = ${G.toString()}` });
      blocks.push({
        kind: 'p',
        text: `Le correcteur est appliqué en cascade après le comparateur : tous les résultats des sections I à V et la simulation 3D utilisent la FTBO corrigée. La classe passe de ${alpha0} à ${alpha}.`,
      });

      const tMaxAA = Math.max(per0.tMax, per1.tMax);
      const yAA = per0.pts.map((p) => p.y).concat(per1.pts.map((p) => p.y)).concat([1]);
      let yMinAA = Math.min(0, ...yAA);
      let yMaxAA = Math.max(...yAA, 0.1);
      const padAA = 0.1 * (yMaxAA - yMinAA) || 0.1;
      yMinAA -= padAA;
      yMaxAA += padAA;
      blocks.push({
        kind: 'plot',
        plot: {
          caption: 'Avant / après — réponses indicielles de la boucle fermée, avec et sans C(p)',
          width: 720,
          height: 290,
          xMin: 0,
          xMax: tMaxAA,
          yMin: yMinAA,
          yMax: yMaxAA,
          xLabel: 't (s)',
          yLabel: 's(t)',
          series: [
            { pts: [{ x: 0, y: 1 }, { x: tMaxAA, y: 1 }], color: EP.amber, width: 1.5, dash: '6 4' },
            { pts: per0.pts.map((p) => ({ x: p.t, y: p.y })), color: EP.gray, width: 2, dash: '5 4' },
            { pts: per1.pts.map((p) => ({ x: p.t, y: p.y })), color: EP.accent, width: 2.2 },
          ],
          legend: [
            { color: EP.gray, text: 'sans correcteur' },
            { color: EP.accent, text: `avec ${correcteurLabel(o.corr!)}` },
            { color: EP.amber, text: 'consigne' },
          ],
        },
      });

      const fD = (x: number | null) => (x === null ? '—' : `${n(x, 1)} %`);
      blocks.push({
        kind: 'table',
        head: ['Critère', 'Avant C(p)', 'Après C(p)'],
        rows: [
          ['Classe', String(alpha0), String(alpha)],
          ['Erreur de position εp', epOf(G0), epOf(G)],
          ['Dépassement D%', fD(D0), fD(D1)],
          ['Temps de réponse t_r 5 %', per0.perf.tr5 === null ? '—' : `${n(per0.perf.tr5, 3)} s`, per1.perf.tr5 === null ? '—' : `${n(per1.perf.tr5, 3)} s`],
          ['Marge de phase mφ', deg(marg0.mPhiDeg), deg(marg.mPhiDeg)],
          ['Marge de gain mG', db(marg0.mGDdB), db(marg.mGDdB)],
        ],
      });

      const pillsVI: EtudePill[] = [];
      if (alpha > alpha0) {
        pillsVI.push({ tone: 'good', text: `Classe ${alpha0} → ${alpha} : l'intégration annule l'erreur de position (εp = 0)` });
      }
      if (D0 !== null && D1 !== null) {
        pillsVI.push(
          D1 < D0 - 0.5
            ? { tone: 'good', text: `Dépassement réduit : ${n(D0, 1)} % → ${n(D1, 1)} %` }
            : D1 > D0 + 0.5
              ? { tone: 'warn', text: `Dépassement aggravé : ${n(D0, 1)} % → ${n(D1, 1)} % — l'intégrale retarde la phase` }
              : { tone: 'muted', text: `Dépassement conservé (≈ ${n(D1, 1)} %)` },
        );
      }
      if (marg0.mPhiDeg !== null && marg.mPhiDeg !== null) {
        pillsVI.push(
          marg.mPhiDeg < marg0.mPhiDeg - 1
            ? { tone: 'warn', text: `mφ : ${n(marg0.mPhiDeg, 1)}° → ${n(marg.mPhiDeg, 1)}° — l'action intégrale consomme de la marge de phase` }
            : { tone: 'muted', text: `mφ : ${n(marg0.mPhiDeg, 1)}° → ${n(marg.mPhiDeg, 1)}°` },
        );
      }
      if (!per1.perf.yFinal || !isFinite(per1.perf.yFinal)) {
        pillsVI.push({ tone: 'bad', text: 'Boucle fermée corrigée instable — réduire Gr ou retirer l’action I' });
      }
      blocks.push({ kind: 'pills', pills: pillsVI });
    } else {
      blocks.push({
        kind: 'p',
        text: "Aucun correcteur n'est actif : les résultats ci-dessus sont ceux du système nu (FTBO = chaîne directe, retour unitaire). Le tableau ci-dessous rappelle la panoplie du cours — quel remède pour quel symptôme.",
      });
      blocks.push({
        kind: 'table',
        head: ['Symptôme constaté', 'Remède du cours'],
        rows: [
          ['Erreur de position εp ≠ 0 (classe 0)', 'Action I — correcteur PI ou PID (la classe monte)'],
          ['Erreur de vitesse εv ≠ 0 à la rampe', '2ᵉ intégration (PID sur une classe 1)'],
          ['Dépassement D% trop important', 'Action D (PD/PID) ou gain Gr ↓'],
          ['mφ faible, tendance à l’oscillation', 'Correcteur à avance de phase'],
          ['Réponse trop lente (t_r long)', 'Gain Gr ↑ (si les marges le permettent)'],
          ['mG trop faible (retard, transporte pur)', 'Correcteur à retard de phase (précision) ou Gr ↓'],
        ],
      });
      blocks.push({ kind: 'pill', tone: 'accent', text: 'Régler un correcteur dans l’onglet « Correcteur » — il s’appliquera à toute l’étude' });
    }
    sections.push({ num: 'VI', title: 'Correction', blocks });
  }

  /* ================= VII. Synthèse ================= */
  {
    const blocks: EtudeBlock[] = [];
    const perf7 = perfOfBoucle(G);
    const Dnum = perf7.perf.Dpct;
    const routhData = (() => {
      if (G.delay > 0) return null;
      const den = closedLoopDen(Grouth, K);
      const lc = den[den.length - 1];
      return routhTable(den.map((c) => c / lc));
    })();
    const err = erreurTable(alpha, isFinite(Kstat) ? Kstat : 1);

    const okMphi = marg.mPhiDeg === null ? null : marg.mPhiDeg >= 45;
    const okMg = marg.mGDdB === null ? null : marg.mGDdB >= 6;
    const mphiPos = marg.mPhiDeg === null ? true : marg.mPhiDeg > 0;
    const mgPos = marg.mGDdB === null ? true : marg.mGDdB > 0;

    blocks.push({
      kind: 'table',
      head: ['Propriété', 'Valeur', 'Appréciation'],
      rows: [
        ['Classe / εp', `${alpha} · ${err.ep === null ? '∞' : n(err.ep, 4)}`, err.ep === 0 ? '✓ εp nulle' : err.ep !== null && err.ep < 0.1 ? `⚠ εp = ${n(err.ep, 3)}` : err.ep === null ? '✗ εp infinie' : '✗ εp importante'],
        ['Stabilité (Routh / pôles)', routhData ? (routhData.stable ? 'stable' : 'instable') : stableBF ? 'stable (revers)' : 'instable', routhData ? verdictSym(routhData.stable) : verdictSym(stableBF)],
        ['Dépassement D%', Dnum === null ? '—' : n(Dnum, 1) + ' %', stableBF ? verdictSym(Dnum === null ? null : Dnum <= 15) : '✗'],
        ['Temps de réponse t_r 5 %', perf7.perf.tr5 === null ? '—' : `${n(perf7.perf.tr5, 3)} s`, '—'],
        ['Marge de phase mφ', deg(marg.mPhiDeg), marg.mPhiDeg === null ? '—' : `${verdictSym(mphiPos && okMphi)}${okMphi ? '' : mphiPos ? ' (faible)' : ''}`],
        ['Marge de gain mG', db(marg.mGDdB), marg.mGDdB === null ? '—' : `${verdictSym(mgPos && okMg)}${okMg ? '' : mgPos ? ' (faible)' : ''}`],
        ['Résonance', c2G && c2G.m < Math.SQRT1_2 - 1e-9 ? `ω_r = ${n(c2G.w0 * Math.sqrt(Math.max(0, 1 - 2 * c2G.m * c2G.m)), 2)} rad/s` : 'aucune', c2G && c2G.m < Math.SQRT1_2 - 1e-9 ? '⚠ résonance (m < 0,707)' : '✓'],
      ],
    });

    const retenir: string[] = [];
    if (!stableBF) retenir.push('La boucle fermée est instable : réduire le gain de boucle (voir K critique en IV) avant toute autre correction.');
    if (alpha === 0 && err.ep !== null && err.ep > 0) retenir.push(`Erreur de position εp = ${n(err.ep, 4)} ≠ 0 : un correcteur PI l'annulerait (la classe monterait à 1).`);
    if (alpha >= 1) retenir.push(`Classe ${alpha} : l'erreur de position est nulle — le système suit un échelon sans écart en régime établi.`);
    if (stableBF && Dnum !== null && Dnum > 30) retenir.push(`Dépassement de ${n(Dnum, 1)} % : l'amortissement est faible (m ≪ 0,7) — augmenter m (gain ↓) ou ajouter l'action D.`);
    if (okMphi === false && mphiPos) retenir.push(`mφ = ${n(marg.mPhiDeg!, 1)}° < 45° : marge de phase juste — un correcteur à avance de phase la reconforterait.`);
    if (okMphi === true) retenir.push(`mφ = ${n(marg.mPhiDeg!, 1)}° ≥ 45° et mG = ${db(marg.mGDdB)} : marges confortables.`);
    if (G.delay > 0) retenir.push(`Le retard Tr = ${n(G.delay, 2)} s fait chuter la phase de −Tr·ω : c'est lui qui limite la bande passante de la boucle.`);
    if (retenir.length === 0) retenir.push('Système bien amorti et précis : les trois régimes du cahier des charges sont respectés.');
    blocks.push({ kind: 'list', items: retenir.slice(0, 5) });

    blocks.push({
      kind: 'p',
      text: modeSysteme
        ? `Source des paramètres : ${sys.source}. Toutes les valeurs de cette étude sont recalculées par le moteur AutoLab (mêmes formules que le cours) à partir des réglages courants.`
        : 'Toutes les valeurs de cette étude sont recalculées par le moteur AutoLab (mêmes formules que le cours) à partir de la FTBO courante du Studio.',
    });
    sections.push({ num: 'VII', title: 'Synthèse et conclusion', blocks });
  }

  return {
    title: modeSysteme ? `Étude complète — ${sys.name}` : 'Étude complète — FTBO du Studio',
    subtitle: modeSysteme ? sys.tagline : 'FTBO composée avec les briques du cours',
    source: modeSysteme ? sys.source : 'Studio FTBO — briques du cours',
    date: o.date ?? new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
    badges,
    donnees,
    sections,
  };
}

/** Représentation d'un polynôme (coefficients croissants) pour D(p). */
function polyDesc(a: number[]): string {
  const n_ = a.length - 1;
  const parts: string[] = [];
  for (let i = n_; i >= 0; i--) {
    const c = a[i];
    if (Math.abs(c) < 1e-12) continue;
    const cs = Math.abs(c) >= 1e4 ? Math.abs(c).toExponential(1) : n(Math.abs(c), 3);
    const sign = c < 0 ? '− ' : parts.length ? '+ ' : '';
    const pow = i === 0 ? '' : i === 1 ? 'p' : `p^${i}`;
    parts.push(`${sign}${cs}${pow ? (Math.abs(Math.abs(c) - 1) < 1e-12 ? pow : '·' + pow) : ''}`);
  }
  return parts.join(' ') || '0';
}
