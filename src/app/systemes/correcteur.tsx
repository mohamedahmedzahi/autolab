'use client';

/**
 * AutoLab — Onglet « Correcteur » (ÉTAPE 5)
 * Les structures du cours de Pr. Chatti (P, I, PI, PD, PID parallèle/série/mixte,
 * avance/retard de phase), les synthèses (mφ imposée, D% imposée, compensation
 * Ti = τ, placement de pôles du cahier) et la comparaison avant/après.
 * Le correcteur choisi s'applique à TOUS les onglets : la page travaille sur
 * la FTBO corrigée C(p)·G(p).
 */
import { useMemo, useState } from 'react';
import { TF } from '@/lib/engine/tf';
import { simulateStep } from '@/lib/engine/time';
import { closedLoopStepAuto } from '@/lib/engine/loopsim';
import { freqResponse, margins, solveKFor } from '@/lib/engine/freq';
import type { KSolveTarget } from '@/lib/engine/freq';
import { autoRange, numericPerf } from '@/lib/studio';
import Plot from '@/lib/components/Plot';
import type { Pt, PlotSeries } from '@/lib/components/Plot';
import {
  buildCorrecteur,
  eligiblePI,
  eligiblePD,
  correcteurFormule,
  correcteurLabel,
  dominantPoleTau,
  syntheseMphi,
  syntheseAvance,
  mFromDpct,
  gainPourAmortissement,
  placementPI,
  placementPD,
  avancePhimax,
  avanceWmax,
} from '@/lib/engine/correcteur';
import type { CorrecteurState, CorrStructure, PidForm } from '@/lib/engine/correcteur';

const ACCENT = '#38bdf8';
const AMBER = '#fbbf24';
const GREEN = '#34d399';

const STRUCTURES: { id: CorrStructure; label: string }[] = [
  { id: 'aucun', label: 'Aucun' },
  { id: 'P', label: 'P' },
  { id: 'I', label: 'I' },
  { id: 'PI', label: 'PI' },
  { id: 'PD', label: 'PD' },
  { id: 'PID', label: 'PID' },
  { id: 'avance', label: 'Avance φ' },
  { id: 'retard', label: 'Retard φ' },
];

const PID_FORMS: { id: PidForm; label: string; formule: string }[] = [
  { id: 'mixte', label: 'mixte', formule: 'Gr·(1 + 1/(Ti·p) + Td·p)' },
  { id: 'serie', label: 'série', formule: 'Gr·(1 + 1/(Ti·p))·(1 + Td·p)' },
  { id: 'parallele', label: 'parallèle', formule: 'Gr + 1/(Ti·p) + Td·p' },
];

function fmtFr(x: number, d = 2): string {
  if (!isFinite(x)) return '∞';
  if (Object.is(x, -0)) x = 0;
  const s = Math.abs(x) >= 1000 || (Math.abs(x) < 0.001 && x !== 0)
    ? x.toExponential(2)
    : x.toFixed(d);
  return s.replace('.', ',').replace(/0+$/, '').replace(/,$/, '').replace(/e([+-])(\d)/, '·10^$1$2');
}

/* ---------- petits contrôles ---------- */

function LogSlider(props: {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  const { label, unit, value, min, max, onChange, hint } = props;
  const v = Math.min(Math.max(value, min), max);
  const toPos = (x: number) => Math.log(x / min) / Math.log(max / min);
  const toVal = (pos: number) => min * Math.pow(max / min, pos);
  return (
    <div className="slider-group" style={{ marginTop: 10 }}>
      <div className="slider-head">
        <span className="slider-label">{label}</span>
        <span className="slider-value">
          {fmtFr(v, 3)} {unit ?? ''}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={toPos(v)}
        onChange={(e) => onChange(toVal(+e.target.value))}
      />
      {hint && (
        <p className="muted" style={{ margin: '3px 0 0', fontSize: 11.5 }}>
          {hint}
        </p>
      )}
    </div>
  );
}

function LinSlider(props: {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  const { label, unit, value, min, max, step, onChange, hint } = props;
  return (
    <div className="slider-group" style={{ marginTop: 10 }}>
      <div className="slider-head">
        <span className="slider-label">{label}</span>
        <span className="slider-value">
          {fmtFr(value, 3)} {unit ?? ''}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(Math.max(value, min), max)}
        onChange={(e) => onChange(+e.target.value)}
      />
      {hint && (
        <p className="muted" style={{ margin: '3px 0 0', fontSize: 11.5 }}>
          {hint}
        </p>
      )}
    </div>
  );
}

function NumInput(props: { value: number; onChange: (v: number) => void; step?: number; width?: number }) {
  return (
    <input
      type="number"
      value={String(props.value).replace('.', ',')}
      step={props.step ?? 0.05}
      style={{
        width: props.width ?? 64,
        background: 'rgba(148,163,184,0.08)',
        border: '1px solid rgba(148,163,184,0.3)',
        borderRadius: 6,
        color: 'inherit',
        fontFamily: 'var(--font-mono, monospace)',
        fontSize: 12.5,
        padding: '3px 6px',
      }}
      onChange={(e) => {
        const v = parseFloat(e.target.value.replace(',', '.'));
        if (isFinite(v)) props.onChange(v);
      }}
    />
  );
}

/* ---------- métriques d'une FTBF — EXACTES retard compris (F5) ---------- */

interface StepMetrics {
  stable: boolean;
  yFinal: number;
  Dpct: number | null;
  tr5: number | null;
}

function stepMetricsBoucle(Gbo: TF): { m: StepMetrics; pts: { t: number; y: number }[]; tMax: number } {
  if (Gbo.delay > 0) {
    // F5 : le retard est DANS la boucle — T = G/(1+G) n'est pas rationnelle.
    // On simule la vraie boucle (DDE) au lieu du ratio polynomial + retard de
    // sortie : les oscillations et l'instabilité au-delà du gain critique
    // deviennent visibles (soufflerie : k_crit ≈ 8,5).
    const sim = closedLoopStepAuto(Gbo, 1, 1400);
    const perf = numericPerf(sim.pts);
    return {
      m: { stable: sim.stable, yFinal: perf.yFinal, Dpct: perf.Dpct, tr5: perf.tr5 },
      pts: sim.pts,
      tMax: sim.tMax,
    };
  }
  const T = Gbo.feedback();
  const poles = T.poles;
  const stable = poles.every((p) => p.re < 1e-9);
  const taus = poles.filter((p) => p.re < -1e-9).map((p) => 1 / Math.abs(p.re));
  const tauDom = taus.length ? Math.max(...taus) : 1;
  const tMax = !stable
    ? Math.min(Math.max(3 / Math.max(Math.max(...poles.map((p) => p.re)), 1e-3), 0.6), 15)
    : Math.min(Math.max(5 * tauDom, 1), 300);
  const pts = simulateStep(T, tMax, 1400, 1);
  const perf = numericPerf(pts);
  return {
    m: { stable, yFinal: perf.yFinal, Dpct: perf.Dpct, tr5: perf.tr5 },
    pts,
    tMax,
  };
}

function epsPasEchelon(T: TF, stable: boolean): string {
  if (!stable) return '— (diverge)';
  if (T.classe >= 1) return '0 (classe ≥ 1)';
  const dcg = T.dcGain;
  if (!isFinite(dcg)) return '—';
  return fmtFr(Math.abs(1 - dcg), 3); // εₚ = 1 − T(0) = 1/(1+K) pour un retour unitaire
}

/* ================================ Onglet ================================ */

export function CorrecteurTab({
  G,
  corr,
  setCorr,
  onApplyGain,
  onLoadDsAvance,
}: {
  G: TF;
  corr: CorrecteurState;
  setCorr: (c: CorrecteurState) => void;
  /** Studio : applique un multiplicateur de gain à la brique gain (recette n°3).
   *  keepStructure : la recette de l'avance construit la boucle gain PUIS C(p). */
  onApplyGain?: (x: number, keepStructure?: boolean) => void;
  /** Studio : charge l'exercice d'avance de phase du DS 2010/2016/2019. */
  onLoadDsAvance?: () => void;
}) {
  const [mphiCible, setMphiCible] = useState(45);
  const [dpctCible, setDpctCible] = useState(20);
  const [mCible, setMCible] = useState(0.7);
  const [w0Cible, setW0Cible] = useState(5);
  const [synthMsg, setSynthMsg] = useState<string | null>(null);
  // Solveur K à rebours (recette n°3 — Phase 2a)
  const [mphiGoal, setMphiGoal] = useState(45);
  const [mgGoal, setMgGoal] = useState(10);
  const [dGoal, setDGoal] = useState(20);
  const [kSols, setKSols] = useState<Record<KSolveTarget, string>>({ mphi: '', mg: '', d: '' });
  const [kVals, setKVals] = useState<Record<KSolveTarget, number | null>>({ mphi: null, mg: null, d: null });
  // Recette du DS — avance de phase (recette n°7 — Phase 2b)
  const [evRec, setEvRec] = useState(0.1);
  const [mRec, setMRec] = useState(Math.SQRT1_2);
  const [mphiRec, setMphiRec] = useState(45);
  const [recMsg, setRecMsg] = useState<string | null>(null);

  const C = useMemo(() => buildCorrecteur(corr), [corr]);
  const Gc = useMemo(() => (C ? C.series(G) : G), [C, G]);

  const dom = useMemo(() => dominantPoleTau(G), [G]);
  const structPI = useMemo(() => eligiblePI(G), [G]);
  const structPD = useMemo(() => eligiblePD(G), [G]);

  // avant / après — la FTBO (et non la FTBF) alimente les métriques : c'est
  // elle qui porte le retard (F5)
  const av = useMemo(() => stepMetricsBoucle(G), [G]);
  const ap = useMemo(() => (C ? stepMetricsBoucle(Gc) : av), [C, Gc, av]);
  const mAv = useMemo(() => {
    const [a, b] = autoRange(G);
    return margins(G, a / 1.5, b * 1.5, 6000);
  }, [G]);
  const mAp = useMemo(() => {
    if (!C) return mAv;
    const [a, b] = autoRange(Gc);
    return margins(Gc, a / 1.5, b * 1.5, 6000);
  }, [C, Gc, mAv]);

  const tMaxPlot = Math.max(av.tMax, ap.tMax);
  const series: PlotSeries[] = [
    { pts: av.pts.map((p): Pt => ({ x: p.t, y: Math.max(-2.5, Math.min(2.5, p.y)) })), color: AMBER, width: 1.8, dash: '7 5' },
    ...(C
      ? [{ pts: ap.pts.map((p): Pt => ({ x: p.t, y: Math.max(-2.5, Math.min(2.5, p.y)) })), color: ACCENT, width: 2.4 }]
      : []),
    { pts: [{ x: 0, y: 1 }, { x: tMaxPlot, y: 1 }], color: 'rgba(148,163,184,0.55)', width: 1.2, dash: '3 4' },
  ];
  const ys = series.flatMap((s) => s.pts.map((p) => p.y)).concat([1, 0]);
  const pad = 0.14 * (Math.max(...ys) - Math.min(...ys) || 1);

  const T = G.feedback();
  const Tc = Gc.feedback();

  const setStruct = (s: CorrStructure) => setCorr({ ...corr, structure: s });

  /* ---------- synthèses ---------- */

  const faireMphiP = () => {
    const r = syntheseMphi(G, mphiCible);
    if (!r) {
      setSynthMsg(`mφ = ${fmtFr(mphiCible, 1)}° inatteignable sur ce système (la phase de G ne descend jamais à −180° + mφ).`);
      return;
    }
    setCorr({ ...corr, structure: 'P', gr: r.k });
    setSynthMsg(
      `Correcteur P — mφ imposée (TD n°4) : arg G(jω₀) = −180° + ${fmtFr(mphiCible, 1)}° = ${fmtFr(-180 + mphiCible, 1)}° ⟹ ω₀ = ${fmtFr(r.w0, 2)} rad/s ; |k·G(jω₀)| = 1 ⟹ k = 1/|G(jω₀)| = ${fmtFr(r.k, 3)}.`,
    );
  };

  const faireDpct = () => {
    const m = mFromDpct(dpctCible);
    const r = gainPourAmortissement(G, m);
    if (!r) {
      setSynthMsg(`D% = ${fmtFr(dpctCible, 1)} % non atteignable : même à la limite de stabilité, le dépassement reste inférieur.`);
      return;
    }
    setCorr({ ...corr, structure: 'P', gr: r.kp });
    setSynthMsg(
      `Correcteur P — D% imposée (TD n°4 Ex1) : D% = ${fmtFr(dpctCible, 1)} % ⟹ m = ln(100/D%)/√(π² + ln²) = ${fmtFr(m, 3)} ; ` +
        (r.methode === 'identification'
          ? `identification de D(p) à p² + 2mω₀·p + ω₀² (FTBF d'ordre 2) ⟹ k = ${fmtFr(r.kp, 3)}.`
          : `mesure numérique du dépassement de la FTBF ⟹ k = ${fmtFr(r.kp, 3)}.`),
    );
  };

  const faireCompensation = () => {
    if (!dom) return;
    setCorr({ ...corr, structure: 'PI', ti: dom.tau });
    setSynthMsg(
      `Compensation du pôle dominant (TD n°4 Ex2) : pôle le plus lent de G en −1/τ = ${fmtFr(-1 / dom.tau, 2)} rad/s ⟹ Ti = τ = ${fmtFr(dom.tau, 3)} s : le zéro du PI (−1/Ti) annule ce pôle. Ensuite, régler kp (bouton « mφ imposée » ci-dessous).`,
    );
  };

  const faireMphiPI = () => {
    if (!dom) return;
    const L = TF.PI(dom.tau).series(G);
    const r = syntheseMphi(L, mphiCible);
    if (!r) {
      setSynthMsg(`mφ = ${fmtFr(mphiCible, 1)}° inatteignable même après compensation.`);
      return;
    }
    setCorr({ ...corr, structure: 'PI', ti: dom.tau, gr: r.k });
    setSynthMsg(
      `PI compensé — mφ imposée (TD n°4 Ex2) : Ti = τ = ${fmtFr(dom.tau, 3)} s (compensation) ; G₁ = K·(1+Ti·p)/(Ti·p)·G — arg G₁(jω₀′) = ${fmtFr(-180 + mphiCible, 1)}° ⟹ ω₀′ = ${fmtFr(r.w0, 2)} rad/s ; K₂ = ${fmtFr(r.k, 3)}.`,
    );
  };

  const fairePlacementPI = () => {
    const r = placementPI(G, mCible, w0Cible);
    if (!r) {
      setSynthMsg(
        `Placement PI impossible ici : la méthode du cahier s'applique à une FTBO du type b₀/(a₀ + a₁·p) (ordre 1, numérateur constant, sans retard). Utiliser plutôt la compensation + mφ imposée.`,
      );
      return;
    }
    setCorr({ ...corr, structure: 'PI', gr: r.kp, ti: r.ti! });
    setSynthMsg(
      `Placement de pôles PI (cahier — moteur asservi en vitesse) : D(p) = Ti·p·(a₀+a₁p) + kp(1+Ti·p)·b₀, monique : p² + ${fmtFr(r.d1, 3)}·p + ${fmtFr(r.d0, 3)} ≡ p² + 2mω₀·p + ω₀² ⟹ 2·${fmtFr(mCible, 2)}·${fmtFr(w0Cible, 1)} = ${fmtFr(2 * mCible * w0Cible, 2)} et ω₀² = ${fmtFr(w0Cible * w0Cible, 2)} ⟹ kp = ${fmtFr(r.kp, 3)} , Ti = kp·b₀/(a₁·ω₀²) = ${fmtFr(r.ti!, 4)}.`,
    );
  };

  const fairePlacementPD = () => {
    const r = placementPD(G, mCible, w0Cible);
    if (!r) {
      setSynthMsg(
        `Placement PD impossible ici : la méthode s'applique à une FTBO d'ordre 2 à numérateur constant (D(p) = A(p) + kp(1+Td·p)·b₀).`,
      );
      return;
    }
    setCorr({ ...corr, structure: 'PD', gr: r.kp, td: r.td! });
    setSynthMsg(
      `Placement de pôles PD (même identification) : D(p) = A + kp(1+Td·p)·b₀, monique : p² + ${fmtFr(r.d1, 3)}·p + ${fmtFr(r.d0, 3)} ≡ p² + 2mω₀·p + ω₀² ⟹ kp = (ω₀²·a₂ − a₀)/b₀ = ${fmtFr(r.kp, 3)} ; Td = (2mω₀·a₂ − a₁)/(kp·b₀) = ${fmtFr(r.td!, 4)}.`,
    );
  };

  const phiAv = corr.aPh > 1 ? avancePhimax(corr.aPh) : avancePhimax(corr.aPh);

  /* ---------- solveur K à rebours (recette n°3 des annales) ---------- */

  const appliquerK = (k: number) => {
    if (onApplyGain) onApplyGain(k); // Studio : la brique gain devient K_brique × k
    else setCorr({ ...corr, structure: 'P', gr: k }); // ailleurs : correcteur P
  };

  const resoudreK = (target: KSolveTarget, goal: number) => {
    const k = solveKFor(G, target, goal);
    setKVals((s) => ({ ...s, [target]: k }));
    if (k === null || !isFinite(k)) {
      setKSols((s) => ({
        ...s,
        [target]:
          target === 'd'
            ? `D% = ${fmtFr(goal, 1)} % inatteignable : même à la limite de stabilité, le dépassement mesuré reste inférieur.`
            : `${target === 'mphi' ? 'mφ' : 'mG'} = ${fmtFr(goal, 1)}${target === 'mphi' ? '°' : ' dB'} inatteignable sur cette FTBO (les marges ne traversent jamais cette valeur quand K croît — ex. 1ᵉʳ ordre).`,
      }));
      return;
    }
    let verif = '';
    const L = TF.K(k).series(G);
    if (target === 'd') {
      const dm = stepMetricsBoucle(L).m;
      verif = `D% mesuré = ${dm.Dpct === null ? '—' : `${fmtFr(dm.Dpct, 1)} %`}`;
    } else {
      const [a2, b2] = autoRange(G);
      const m = margins(L, Math.min(a2 / 1.5, 1e-2), Math.max(b2 * 1.5, 1e3), 8000);
      verif =
        target === 'mphi'
          ? `mφ = ${m.mPhiDeg === null ? '—' : `${fmtFr(m.mPhiDeg, 1)}°`} vérifié`
          : `mG = ${m.mGDdB === null ? '—' : `${fmtFr(m.mGDdB, 1)} dB`} vérifié`;
    }
    setKSols((s) => ({
      ...s,
      [target]: `K = ${fmtFr(k, 3)} ⟹ la FTBO devient ${fmtFr(k, 3)}·G(p) (${verif}). ${
        onApplyGain ? 'Appliquer règle la brique gain ×K (Studio).' : 'Appliquer passe par le correcteur P.'
      }`,
    }));
  };

  /* ---------- recette du DS — avance de phase (recette n°7) ---------- */

  const rec = useMemo(
    () => syntheseAvance(G, { evCible: evRec, mCible: mRec, mphiCible: mphiRec }),
    [G, evRec, mRec, mphiRec],
  );

  const appliquerRecette = () => {
    if (!rec) return;
    const a = rec.a ?? rec.aFormule;
    const t = rec.t ?? (a !== null && rec.aT !== null ? rec.aT / a : null);
    if (a === null || t === null || t <= 0) return;
    setCorr({ ...corr, structure: 'avance', aPh: a, tPh: t });
    setRecMsg(
      `C(p) = (1 + ${fmtFr(rec.aT!, 3)}·p)/(1 + ${fmtFr(t, 3)}·p) appliqué — a = ${fmtFr(a, 2)}, T = ${fmtFr(t, 3)} s. ${
        rec.mphiApres !== null ? `mφ : ${rec.mphiAvant === null ? '—' : fmtFr(rec.mphiAvant, 1)}° → ${fmtFr(rec.mphiApres, 1)}°.` : ''
      }`,
    );
  };

  /* ---------- rendu ---------- */

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="card">
        <h3>Correcteur — structures du cours</h3>
        <p className="muted" style={{ margin: '6px 0 10px', fontSize: 12.5 }}>
          Le correcteur C(p) s'insère en cascade après le comparateur : la FTBO devient C(p)·G(p) et
          alimente <b>tous les onglets</b> (Bode, Nyquist, Black, Routh, Temporel, Précision, 3D).
        </p>
        <div className="preset-row">
          {STRUCTURES.map((s) => (
            <button
              key={s.id}
              className={`btn small ${corr.structure === s.id ? '' : 'ghost'}`}
              onClick={() => setStruct(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>

        {corr.structure === 'PID' && (
          <div style={{ marginTop: 10 }}>
            <p className="muted" style={{ margin: '0 0 6px', fontSize: 12 }}>
              Structure interne du régulateur (polycopié « Correcteurs », p. 13-14) :
            </p>
            <div className="preset-row">
              {PID_FORMS.map((f) => (
                <button
                  key={f.id}
                  className={`btn small ${corr.pidForm === f.id ? '' : 'ghost'}`}
                  title={f.formule}
                  onClick={() => setCorr({ ...corr, pidForm: f.id })}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <p className="muted" style={{ margin: '6px 0 0', fontSize: 11.5, fontFamily: 'var(--font-mono, monospace)' }}>
              {PID_FORMS.find((f) => f.id === corr.pidForm)?.formule}
              {corr.pidForm === 'serie' && ` — coefficient d'interaction α = (Ti+Td)/Ti = ${fmtFr((corr.ti + corr.td) / corr.ti, 3)}`}
            </p>
          </div>
        )}

        {/* --- réglages --- */}
        <div style={{ marginTop: 12 }}>
          {(corr.structure === 'P' || corr.structure === 'PI' || corr.structure === 'PD' || corr.structure === 'PID') && (
            <LogSlider label="Gr — gain (kp)" value={corr.gr} min={0.01} max={100} onChange={(v) => setCorr({ ...corr, gr: v })} />
          )}
          {(corr.structure === 'I' || corr.structure === 'PI' || corr.structure === 'PID') && (
            <LogSlider
              label="Ti — action intégrale"
              unit="s"
              value={corr.ti}
              min={0.01}
              max={100}
              onChange={(v) => setCorr({ ...corr, ti: v })}
              hint={
                dom
                  ? `Pôle dominant de G : −1/τ = ${fmtFr(-1 / dom.tau, 2)} rad/s ⟹ compensation : Ti = τ = ${fmtFr(dom.tau, 3)} s`
                  : 'Aucun pôle réel dominant à compenser sur ce système.'
              }
            />
          )}
          {(corr.structure === 'PD' || corr.structure === 'PID') && (
            <LinSlider label="Td — action dérivée" unit="s" value={corr.td} min={0} max={5} step={0.005} onChange={(v) => setCorr({ ...corr, td: v })} />
          )}
          {(corr.structure === 'avance' || corr.structure === 'retard') && (
            <>
              <LogSlider
                label="a"
                value={corr.aPh}
                min={0.05}
                max={20}
                onChange={(v) => setCorr({ ...corr, aPh: v })}
                hint={
                  corr.aPh > 1
                    ? `a > 1 : avance de phase — φmax = arcsin((a−1)/(a+1)) = ${fmtFr(phiAv, 1)}° à ω = 1/(T√a) = ${fmtFr(avanceWmax(corr.aPh, corr.tPh), 2)} rad/s (examen 2019)`
                    : 'a < 1 : retard de phase — la phase recule, le gain statique est conservé'
                }
              />
              <LogSlider label="T" unit="s" value={corr.tPh} min={0.01} max={10} onChange={(v) => setCorr({ ...corr, tPh: v })} />
            </>
          )}
        </div>

        {corr.structure !== 'aucun' && (
          <div className="formula" style={{ marginTop: 12, fontSize: 12.5 }}>
            {correcteurFormule(corr)}
            <br />
            FTBO corrigée : C(p)·G(p) = {Gc.toString()}
          </div>
        )}
      </div>

      {/* ---------- Synthèse ---------- */}
      <div className="card">
        <h3>Synthèse — les méthodes du cours</h3>
        <p className="muted" style={{ margin: '6px 0 10px', fontSize: 12.5 }}>
          Un cahier des charges (mφ, D%, pôles visés) se traduit en paramètres du correcteur — la
          démarche de Pr. Chatti : lire le cahier, choisir la structure, calculer, vérifier.
        </p>

        <div style={{ display: 'grid', gap: 10 }}>
          {/* P : mφ imposée */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">P</span>
              <span style={{ fontSize: 13 }}>mφ imposée :</span>
              <NumInput value={mphiCible} onChange={setMphiCible} step={5} width={58} />
              <span style={{ fontSize: 13 }}>°</span>
              <button className="btn small" onClick={faireMphiP}>
                Synthétiser k
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              arg G(jω₀) = −180° + mφ ⟹ ω₀ ; |k·G(jω₀)| = 1 ⟹ k = 1/|G(jω₀)| (TD n°4 Ex1 : ω₀ = 7,1 rad/s, k = 0,75).
            </p>
          </div>

          {/* P : D% imposée */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">P</span>
              <span style={{ fontSize: 13 }}>D% imposé :</span>
              <NumInput value={dpctCible} onChange={setDpctCible} step={5} width={58} />
              <span style={{ fontSize: 13 }}>%</span>
              <button className="btn small" onClick={faireDpct}>
                Synthétiser k
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              D% → m ; identification de D(p) à p² + 2mω₀·p + ω₀² (TD n°4 Ex1 : D% = 20 % → m = 0,456 → k = 0,44).
            </p>
          </div>

          {/* PI : compensation */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">PI</span>
              <span style={{ fontSize: 13 }}>Compensation du pôle dominant</span>
              <button className="btn small" onClick={faireCompensation} disabled={!dom}>
                Ti = τ
              </button>
              <span style={{ fontSize: 13 }}>puis mφ imposée :</span>
              <NumInput value={mphiCible} onChange={setMphiCible} step={5} width={58} />
              <span style={{ fontSize: 13 }}>°</span>
              <button className="btn small" onClick={faireMphiPI} disabled={!dom}>
                Synthétiser kp
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              Ti = τ du pôle le plus lent : le zéro du PI l'annule — la classe monte, εₚ = 0 (TD n°4 Ex2 : Ti = 1, ω₀′ = 8 rad/s, K₂ = 11,31).
            </p>
          </div>

          {/* PI : placement de pôles */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">PI</span>
              <span style={{ fontSize: 13 }}>Placement de pôles : m =</span>
              <NumInput value={mCible} onChange={setMCible} step={0.05} width={54} />
              <span style={{ fontSize: 13 }}>ω₀ =</span>
              <NumInput value={w0Cible} onChange={setW0Cible} step={1} width={54} />
              <span style={{ fontSize: 13 }}>rad/s</span>
              <button className="btn small" onClick={fairePlacementPI} disabled={!structPI}>
                Synthétiser kp, Ti
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              D(p) corrigé identifié à p² + 2mω₀·p + ω₀² (cahier : pôles doubles à −5 → kp = 8,8, Ti = 0,35 ; m = 0,7, ω₀ = 10 → kp = 12,8, Ti = 0,128).
              {!structPI && ' — FTBO actuelle non éligible (ordre 1 à numérateur constant requis).'}
            </p>
          </div>

          {/* PD : placement */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">PD</span>
              <span style={{ fontSize: 13 }}>Placement de pôles : m =</span>
              <NumInput value={mCible} onChange={setMCible} step={0.05} width={54} />
              <span style={{ fontSize: 13 }}>ω₀ =</span>
              <NumInput value={w0Cible} onChange={setW0Cible} step={1} width={54} />
              <span style={{ fontSize: 13 }}>rad/s</span>
              <button className="btn small" onClick={fairePlacementPD} disabled={!structPD}>
                Synthétiser kp, Td
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              Même identification sur D(p) = A + kp(1+Td·p)·b₀ (FTBO d'ordre 2, B constant).
              {!structPD && ' — FTBO actuelle non éligible (ordre 2 à numérateur constant requis).'}
            </p>
          </div>
          {/* Avance de phase : recette guidée du DS */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">Avance φ</span>
              <span style={{ fontSize: 13 }}>Recette guidée du DS (2010/2016/2019) — εv ⟹ K, compenser le pôle, a et T</span>
              <button className="btn small" onClick={() => setStruct('avance')}>
                Ouvrir la recette
              </button>
            </div>
          </div>
        </div>

        {synthMsg && (
          <div className="formula" style={{ marginTop: 12, fontSize: 12.5, borderColor: 'rgba(52,211,153,0.35)' }}>
            {synthMsg}
          </div>
        )}
      </div>

      {/* ---------- Synthèse du gain — K à rebours (recette n°3) ---------- */}
      <div className="card">
        <h3>Synthèse du gain — K à rebours (recette n°3 des annales)</h3>
        <p className="muted" style={{ margin: '6px 0 10px', fontSize: 12.5 }}>
          « Déterminer K pour mφ = 45° » (2018/2020/2023), « MG = 10 dB ⟹ k = ab/4 » (2016/2017/2019),
          « D% ≤ 9 % » : le moteur résout le gain par bissection au lieu de le balayer à la main.
          K est un <b>multiplicateur du gain de boucle</b> — la FTBO devient K·G(p).
        </p>

        <div style={{ display: 'grid', gap: 10 }}>
          {/* mφ */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">K</span>
              <span style={{ fontSize: 13 }}>mφ imposée :</span>
              <NumInput value={mphiGoal} onChange={setMphiGoal} step={5} width={58} />
              <span style={{ fontSize: 13 }}>°</span>
              <button className="btn small" onClick={() => resoudreK('mphi', mphiGoal)}>
                Résoudre K
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              Référence corrigé : sur le preset « Annales — Marges », K(mφ = 45°) = 6,7.
            </p>
            {kSols.mphi && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <div className="formula" style={{ margin: 0, fontSize: 12, flex: 1 }}>{kSols.mphi}</div>
                {kVals.mphi !== null && (
                  <button className="btn small" onClick={() => appliquerK(kVals.mphi!)}>
                    Appliquer K
                  </button>
                )}
              </div>
            )}
          </div>

          {/* mG */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">K</span>
              <span style={{ fontSize: 13 }}>mG imposée :</span>
              <NumInput value={mgGoal} onChange={setMgGoal} step={1} width={58} />
              <span style={{ fontSize: 13 }}>dB</span>
              <button className="btn small" onClick={() => resoudreK('mg', mgGoal)}>
                Résoudre K
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              Référence corrigé : 3ᵉ ordre K/[p(p²+2p+2)], MG = 12 dB ⟹ k = ab/4 = 1 ; marges ⟹ K(MG = 10 dB) = 9,5.
            </p>
            {kSols.mg && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <div className="formula" style={{ margin: 0, fontSize: 12, flex: 1 }}>{kSols.mg}</div>
                {kVals.mg !== null && (
                  <button className="btn small" onClick={() => appliquerK(kVals.mg!)}>
                    Appliquer K
                  </button>
                )}
              </div>
            )}
          </div>

          {/* D% */}
          <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill">K</span>
              <span style={{ fontSize: 13 }}>D% imposé :</span>
              <NumInput value={dGoal} onChange={setDGoal} step={5} width={58} />
              <span style={{ fontSize: 13 }}>%</span>
              <button className="btn small" onClick={() => resoudreK('d', dGoal)}>
                Résoudre K
              </button>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              D% → m (identification 2ᵉ ordre) ou mesure numérique du dépassement de la FTBF.
            </p>
            {kSols.d && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <div className="formula" style={{ margin: 0, fontSize: 12, flex: 1 }}>{kSols.d}</div>
                {kVals.d !== null && (
                  <button className="btn small" onClick={() => appliquerK(kVals.d!)}>
                    Appliquer K
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ---------- Recette du DS — avance de phase (recette n°7) ---------- */}
      {corr.structure === 'avance' && (
        <div className="card" style={{ borderColor: 'rgba(56,189,248,0.45)' }}>
          <h3>Recette du DS — synthèse guidée de l’avance de phase</h3>
          <p className="muted" style={{ margin: '6px 0 10px', fontSize: 12.5 }}>
            L’exercice récurrent 2010/2016/2019 — εv ≤ 0,1 ⟹ K = 20 ; compenser le pôle à 1/2 (aT = τ) ;
            T = 1/(4m²·Kv) ; a = aT/T ; vérifier mφ. Les 5 étapes se recalculent en direct sur la FTBO courante.
          </p>
          {onLoadDsAvance && (
            <div style={{ marginBottom: 10 }}>
              <button className="btn small" onClick={onLoadDsAvance}>
                Charger l’exercice du DS (G = 20/[p(p+2)])
              </button>
            </div>
          )}

          {rec === null ? (
            <div className="banner warn">Aucun pôle réel à compenser sur cette FTBO (ou retard pur) — la recette ne s’applique pas.</div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {/* Étape 1 — précision */}
              <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="pill">1</span>
                  <span style={{ fontSize: 13 }}>εv cible ≤</span>
                  <NumInput value={evRec} onChange={setEvRec} step={0.05} width={58} />
                  <span style={{ fontSize: 13 }}>⟹ Kv ≥ 1/εv = {fmtFr(rec.kvRequis, 2)}</span>
                  {onApplyGain && rec.kMult > 1.0005 && (
                    <button className="btn small" onClick={() => onApplyGain(rec.kMult, true)}>
                      Régler le gain ×{fmtFr(rec.kMult, 2)}
                    </button>
                  )}
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                  {rec.kv === null
                    ? 'FTBO de classe ≠ 1 : εv = ∞ (classe 0) ou 0 (classe 2) — la contrainte de vitesse ne dicte pas K.'
                    : `Kv(G) = ${fmtFr(rec.kv, 2)} ⟹ εv = ${fmtFr(rec.ev!, 3)} ${
                        rec.kMult > 1.0005
                          ? `— insuffisant : monter le gain ×${fmtFr(rec.kMult, 2)}`
                          : '— précision tenue (×1)'
                      }.`}{' '}
                  (DS : G = K/[p(p+2)] ⟹ Kv = K/2 = 10 ⟹ K = 20.)
                </p>
              </div>

              {/* Étape 2 — compensation */}
              <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="pill">2</span>
                  <span style={{ fontSize: 13 }}>
                    Pôle à compenser : {rec.poleComp === null ? '—' : fmtFr(rec.poleComp, 3)} rad/s (τ = {fmtFr(rec.aT!, 3)} s) ⟹ aT = τ
                  </span>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                  Le zéro (1+aT·p) du correcteur annule le pôle (1+τ·p) le plus lent — « compenser le pôle à 1/2 » du DS.
                </p>
              </div>

              {/* Étape 3 — a */}
              <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="pill">3</span>
                  <span style={{ fontSize: 13 }}>m cible =</span>
                  <NumInput value={mRec} onChange={setMRec} step={0.05} width={58} />
                  {rec.eligibleIdentification && rec.t !== null && rec.a !== null ? (
                    <span style={{ fontSize: 13 }}>
                      ⟹ T = 1/(4m²·Kv) = {fmtFr(rec.t, 4)} s ; a = aT/T = <b>{fmtFr(rec.a, 2)}</b>
                    </span>
                  ) : (
                    <span style={{ fontSize: 13 }}>— identification 2ᵉ ordre non applicable (voir formule ci-dessous)</span>
                  )}
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                  {rec.eligibleIdentification
                    ? `Après compensation la boucle est Kv/[p(1+Tp)] : FTBF ⟹ m = 1/(2√(Kv·T)) ⟹ T = 1/(4m²·Kv) (m = √2/2 ⟹ T = 0,05 ; a = 10).`
                    : 'FTBO non réductible à Kv/[p(1+Tp)] (plusieurs pôles, zéro ou retard) : la formule générale s’applique.'}
                </p>
                <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                  Formule du cours : φmax = mφ* − mφ(K·G) + sécurité = {rec.mphiAvant === null ? '—' : `${fmtFr(rec.mphiAvant, 1)}°`}…{' '}
                  {rec.phiMax !== null && rec.aFormule !== null
                    ? `φmax = ${fmtFr(rec.phiMax, 1)}° ⟹ a = (1+sin φmax)/(1−sin φmax) = ${fmtFr(rec.aFormule, 2)}, T = aT/a.`
                    : 'φmax ≤ 0 : l’avance n’est pas la bonne structure (mφ déjà au-delà de la cible ou impossible).'}
                </p>
              </div>

              {/* Étape 4 — application */}
              <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="pill">4</span>
                  <span style={{ fontSize: 13 }}>
                    C(p) = (1+{fmtFr(rec.aT!, 3)}·p)/(1+{rec.t !== null ? fmtFr(rec.t, 4) : 'T'}·p)
                  </span>
                  <button className="btn small" onClick={appliquerRecette} disabled={rec.a === null && rec.aFormule === null}>
                    Appliquer C(p)
                  </button>
                </div>
              </div>

              {/* Étape 5 — vérification */}
              <div className="brique-row" style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="pill">5</span>
                  <span style={{ fontSize: 13 }}>
                    Vérification : ωc(K) = {rec.wc === null ? '—' : `${fmtFr(rec.wc, 2)} rad/s`} ; mφ :{' '}
                    {rec.mphiAvant === null ? '—' : `${fmtFr(rec.mphiAvant, 1)}°`} →{' '}
                    {rec.mphiApres === null ? '—' : `${fmtFr(rec.mphiApres, 1)}°`}
                  </span>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                  {rec.bfM !== null && rec.bfW0 !== null
                    ? `FTBF dominante 2ᵉ ordre : m = ${fmtFr(rec.bfM, 3)}, ω₀ = ${fmtFr(rec.bfW0, 2)} rad/s (DS : m = √2/2, ω₀ = √200 ≈ 14,1).`
                    : 'FTBF sans paire complexe dominante (aperiodique).'}
                </p>
              </div>
            </div>
          )}

          {recMsg && (
            <div className="formula" style={{ marginTop: 12, fontSize: 12.5, borderColor: 'rgba(52,211,153,0.35)' }}>
              {recMsg}
            </div>
          )}
        </div>
      )}

      {/* ---------- Avant / Après ---------- */}
      <div className="card">
        <h3>Avant / après — réponse indicielle de la FTBF</h3>
        <div className="preset-row" style={{ margin: '8px 0 6px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
            <span className="legend-dot" style={{ background: AMBER }} /> sans correcteur (T = G/(1+G))
          </span>
          {C && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <span className="legend-dot" style={{ background: ACCENT }} /> avec {correcteurLabel(corr)} (T = C·G/(1+C·G))
            </span>
          )}
        </div>
        <Plot
          xMin={0}
          xMax={tMaxPlot}
          yMin={Math.min(...ys) - pad}
          yMax={Math.max(...ys) + pad}
          height={230}
          xLabel="t (s)"
          yLabel="s(t) — échelon unitaire"
          series={series}
        />
        <table className="data" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th></th>
              <th>sans correcteur</th>
              <th style={{ color: C ? ACCENT : undefined }}>avec correcteur</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>Classe</th>
              <td className="num">{G.classe}</td>
              <td className="num" style={{ color: C ? ACCENT : undefined }}>
                {Gc.classe}
              </td>
            </tr>
            <tr>
              <th>εₚ (échelon unitaire)</th>
              <td className="num">{epsPasEchelon(T, av.m.stable)}</td>
              <td className="num" style={{ color: C ? ACCENT : undefined }}>
                {epsPasEchelon(Tc, ap.m.stable)}
              </td>
            </tr>
            <tr>
              <th>D%</th>
              <td className="num">{av.m.Dpct === null ? '—' : `${fmtFr(av.m.Dpct, 1)} %`}</td>
              <td className="num" style={{ color: C ? ACCENT : undefined }}>
                {ap.m.Dpct === null ? '—' : `${fmtFr(ap.m.Dpct, 1)} %`}
              </td>
            </tr>
            <tr>
              <th>t₅% (temps de réponse à 5 %)</th>
              <td className="num">{av.m.tr5 === null ? '—' : `${fmtFr(av.m.tr5, 2)} s`}</td>
              <td className="num" style={{ color: C ? ACCENT : undefined }}>
                {ap.m.tr5 === null ? '—' : `${fmtFr(ap.m.tr5, 2)} s`}
              </td>
            </tr>
            <tr>
              <th>mφ (marge de phase)</th>
              <td className="num">{mAv.mPhiDeg === null ? '—' : `${fmtFr(mAv.mPhiDeg, 1)}°`}</td>
              <td className="num" style={{ color: C ? ACCENT : undefined }}>
                {mAp.mPhiDeg === null ? '—' : `${fmtFr(mAp.mPhiDeg, 1)}°`}
              </td>
            </tr>
            <tr>
              <th>mG (marge de gain)</th>
              <td className="num">{mAv.mGDdB === null ? '—' : `${fmtFr(mAv.mGDdB, 1)} dB`}</td>
              <td className="num" style={{ color: C ? ACCENT : undefined }}>
                {mAp.mGDdB === null ? '—' : `${fmtFr(mAp.mGDdB, 1)} dB`}
              </td>
            </tr>
          </tbody>
        </table>
        {(!av.m.stable || (C && !ap.m.stable)) && (
          <div className="banner warn" style={{ marginTop: 10 }}>
            FTBF instable : réduisez Gr (onglet Routh pour la limite exacte) — la maquette 3D sature.
          </div>
        )}
      </div>

      {/* ---------- Panoplie ---------- */}
      <div className="card">
        <h3>Quel remède pour quel symptôme ? (Séance 19)</h3>
        <table className="data" style={{ marginTop: 8 }}>
          <thead>
            <tr>
              <th>Action</th>
              <th>Précision</th>
              <th>Stabilité / amortissement</th>
              <th>Rapidité</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th>P — Gr</th>
              <td>εₚ diminue si Gr↑</td>
              <td>dégrade (mφ↓) si Gr↑</td>
              <td>augmente</td>
            </tr>
            <tr>
              <th>I — 1/(Ti·p)</th>
              <td>εₚ = 0 (monte la classe)</td>
              <td>déstabilise (retard de phase)</td>
              <td>diminue</td>
            </tr>
            <tr>
              <th>D — Td·p</th>
              <td>aucun effet en statique</td>
              <td>stabilise, amortit</td>
              <td>augmente (anticipe)</td>
            </tr>
            <tr>
              <th>Avance de phase</th>
              <td>—</td>
              <td>mφ↑ (jusqu'à ~60°)</td>
              <td>cassure 1/(T√a)</td>
            </tr>
            <tr>
              <th>Retour tachymétrique</th>
              <td>ne change pas la classe</td>
              <td>amortit (boucle interne)</td>
              <td>—</td>
            </tr>
          </tbody>
        </table>
        <p className="muted" style={{ margin: '10px 0 0', fontSize: 12.5, lineHeight: 1.6 }}>
          <b>Stratégie</b> : εₚ ≠ 0 → monter la classe (I) ; stabilité insuffisante → D, avance de
          phase ou baisser Gr ; trop lent → compensation du pôle dominant (Ti = τ) ; D% imposé →
          m cible → placement de pôles. Le retour tachymétrique (correction parallèle) du suiveur
          solaire : D = 20 % ⟹ k = 4,64 (corrigé officiel) — réglable dans les paramètres du
          panneau PV. Les correcteurs à avance de phase (examen 2019) et le retard pur
          e^(−Tr·p) de la soufflerie complètent la panoplie.
        </p>
      </div>
    </div>
  );
}
