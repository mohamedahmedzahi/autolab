/**
 * AutoLab — Tests de vérification du moteur mathématique
 * Chaque test confronte le moteur aux valeurs du cours de Pr. Chatti
 * (ou à un recalcul indépendant). Exécuter : npx tsx scripts/engine-tests.ts
 */
import { TF } from '../src/lib/engine/tf';
import { pRoots, pFromRoots } from '../src/lib/engine/poly';
import { cx, cAbs } from '../src/lib/engine/complex';
import {
  step1st,
  step2nd,
  metrics2nd,
  simulateStep,
  simulateRamp,
  regimeOf,
  impulse2nd,
  impulseResponse,
  ramp1st,
} from '../src/lib/engine/time';
import { freqResponse, margins, bodeAsymptotic, solveKFor } from '../src/lib/engine/freq';
import { closedLoopStepAuto } from '../src/lib/engine/loopsim';
import { routhTable, criticalK, isStableWithK } from '../src/lib/engine/routh';
import { erreurTable } from '../src/lib/engine/errors';
import { blackAbaque, toBlack } from '../src/lib/engine/black';

let pass = 0;
let fail = 0;

function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}  ${detail}`);
  }
}

function approx(a: number, b: number, tol = 1e-6): boolean {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

console.log('— Racines (Durand-Kerner) —');
{
  const r = pRoots([6, 5, 1]); // p² + 5p + 6
  check('p²+5p+6 → racines {−2, −3}', r.some((z) => approx(z.re, -2)) && r.some((z) => approx(z.re, -3)));
  const r2 = pRoots([2, 0, 1]); // p² + 2 → ±j·√2
  check(
    'p²+2 → racines ±j√2',
    r2.some((z) => approx(z.im, Math.SQRT2)) && r2.some((z) => approx(z.im, -Math.SQRT2)),
  );
  const rebuilt = pFromRoots([cx(-2), cx(-3)], 1);
  check('reconstruction (p+2)(p+3)', rebuilt.length === 3 && approx(rebuilt[0], 6) && approx(rebuilt[1], 5));
}

console.log('— 1ᵉʳ ordre —');
{
  const s = step1st(2, 3, 30, 600);
  const at = (t: number) => {
    const i = Math.round((t / 30) * 600);
    return s[i].y;
  };
  check('s(τ) = 63,2 % de K', approx(at(3), 2 * (1 - Math.exp(-1)), 1e-3));
  check('s(3τ) ≈ 95 % de K', approx(at(9), 2 * (1 - Math.exp(-3)), 1e-3));
}

console.log('— 2ᵉ ordre : les 3 régimes (formules du cours) —');
{
  // m = 0,7 → D% ≈ 4,6 % (le compromis du cours)
  const M = metrics2nd(1, 0.7, 1);
  check('m=0,7 → D% ≈ 4,6 %', approx(M.Dpct!, 4.6, 0.02), `obtenu ${M.Dpct}`);
  check('m=0,7 → t₁ = π/(ω₀√(1−m²))', approx(M.t1!, Math.PI / Math.sqrt(1 - 0.49), 1e-9));
  check('Tp = 2·t₁', approx(M.Tp!, 2 * M.t1!, 1e-12));

  // m = 0,2 : D% = 100·e^(−π·0,2/√(0,96))
  const M2 = metrics2nd(1, 0.2, 2);
  const Dtheo = 100 * Math.exp((-Math.PI * 0.2) / Math.sqrt(0.96));
  check('m=0,2 → D% formule exacte', approx(M2.Dpct!, Dtheo, 1e-9));

  // régimes
  check('régimes : 0,2/1/2', regimeOf(0.2) === 'pseudo' && regimeOf(1) === 'critique' && regimeOf(2) === 'aperiodique');

  // s(0) = 0 et s(∞) = K dans les 3 régimes
  for (const m of [0.3, 1, 1.5]) {
    const s = step2nd(2, m, 1.5, 60, 6000);
    check(
      `m=${m} : s(0)=0 et s(∞)=K`,
      Math.abs(s[0].y) < 1e-9 && approx(s[s.length - 1].y, 2, 1e-6),
    );
  }

  // m=1 formule critique : s(t) = 1 − (1+ω₀t)e^{−ω₀t}
  const sc = step2nd(1, 1, 2, 5, 500);
  const t = sc[123].t; // point de grille exact
  const theo = 1 - (1 + 2 * t) * Math.exp(-2 * t);
  check('m=1 : formule (1+ω₀t)e^{−ω₀t}', approx(sc[123].y, theo, 1e-12));
}

console.log('— RK4 vs formules exactes —');
{
  const K = 1.4, m = 0.45, w0 = 2.2;
  const exact = step2nd(K, m, w0, 12, 2400);
  const num = simulateStep(TF.secondOrder(K, m, w0), 12, 2400);
  let maxErr = 0;
  for (let i = 0; i < exact.length; i++)
    maxErr = Math.max(maxErr, Math.abs(exact[i].y - num[i].y));
  check('RK4 = exact (2ᵉ ordre, max err < 1e-3)', maxErr < 1e-3, `err ${maxErr}`);

  const exact1 = step1st(1.3, 0.8, 8, 800);
  const num1 = simulateStep(TF.firstOrder(1.3, 0.8), 8, 800);
  let maxErr1 = 0;
  for (let i = 0; i < exact1.length; i++)
    maxErr1 = Math.max(maxErr1, Math.abs(exact1[i].y - num1[i].y));
  check('RK4 = exact (1ᵉʳ ordre)', maxErr1 < 1e-3, `err ${maxErr1}`);
}

console.log('— Fonctions de transfert —');
{
  const H = TF.secondOrder(2, 0.5, 3);
  const c2 = H.canonical2();
  check('détection canonique 2ᵉ ordre', !!c2 && approx(c2.K, 2) && approx(c2.m, 0.5) && approx(c2.w0, 3));
  check('pôles sur le cercle |p| = ω₀', H.poles.every((z) => approx(cAbs(z), 3, 1e-9)));

  // formule de Black : T = G/(1+G), gain statique K/(1+K)
  const G = TF.secondOrder(2, 0.5, 3);
  const T = G.feedback();
  check('Black : gain statique K/(1+K)', approx(T.dcGain, 2 / 3, 1e-12));

  // série : G·K
  const S = G.series(TF.K(4));
  check('série : gain ×4', approx(S.dcGain, 8, 1e-12));

  // retard : e^{−jω}
  const D = TF.delayTF(1);
  const h = D.evalJw(0.7);
  check('retard e^{−jω}', approx(h.re, Math.cos(0.7), 1e-12) && approx(h.im, -Math.sin(0.7), 1e-12));

  // classe
  check('classe : intégrateur = 1', TF.integrator().classe === 1);
  check(
    'classe : 1/(p(1+τp)) = 1',
    TF.integrator().series(TF.firstOrder(1, 0.5)).classe === 1,
  );
}

console.log('— Fréquentiel —');
{
  // 2ᵉ ordre en ω = ω₀ : |H| = K/(2m)
  const H = TF.secondOrder(5, 0.25, 2);
  const pts = freqResponse(H, 1.999, 2.001, 2);
  check('|H(jω₀)| = K/(2m)', approx(pts[1].modDB, 20 * Math.log10(5 / 0.5), 1e-6));

  // phase 2ᵉ ordre : 0° à basse fréquence → −180° à haute
  const ph = freqResponse(H, 1e-3, 1e3, 1000);
  check(
    'phase : 0° → −180°',
    Math.abs(ph[0].phaseDeg) < 0.05 && Math.abs(ph[ph.length - 1].phaseDeg + 180) < 0.2,
  );

  // marges : G = 10/((1+p)(1+0,5p)(1+0,2p))
  const G = TF.K(10).series(TF.firstOrder(1, 1)).series(TF.firstOrder(1, 0.5)).series(TF.firstOrder(1, 0.2));
  const mg = margins(G, 1e-2, 1e2, 8000);
  check(
    'marges définies et positives',
    mg.mPhiDeg !== null && mg.mGDdB !== null && mg.mPhiDeg > 0 && mg.mGDdB > 0,
    `mφ=${mg.mPhiDeg} mG=${mg.mGDdB}`,
  );
  if (mg.wGain !== null) {
    const atCross = cAbs(G.evalJw(mg.wGain));
    check('au point de mesure : |H| = 1', approx(atCross, 1, 1e-3));
  }

  // asymptotes : intégrateur → −20 dB/déc
  const asym = bodeAsymptotic(TF.K(5).series(TF.integrator()));
  check(
    'asymptote intégrateur : pente −20 dB/déc',
    asym.alpha === 1 && Math.abs(asym.segments[asym.segments.length - 1].slope) === 20,
  );
}

console.log('— Routh —');
{
  // D = p³+6p²+11p+6 (racines −1,−2,−3) : stable
  const ok = routhTable([6, 11, 6, 1]);
  check('p³+6p²+11p+6 stable', ok.stable);

  // D = p³ + p + 1 : instable (pas de terme p²)
  const bad = routhTable([1, 1, 0, 1]);
  check('p³+p+1 instable (Condition 1)', !bad.stable);

  // cas piégé : D = (p²+1)(p+1)(p+2) = p⁴+3p³+3p²+3p+2 → ligne nulle, ±j
  const aux = routhTable([2, 3, 3, 3, 1]);
  check('ligne nulle détectée', aux.special === 'zero-row');
  check('racines ±j·1 détectées', aux.jwRoots.some((w) => approx(w, 1, 1e-9)), `obtenu ${aux.jwRoots}`);

  // gain critique : G = 1/((1+p)(1+0,5p)(1+0,2p)) → Kc = 12,6 (calcul indépendant)
  const G = TF.K(1).series(TF.firstOrder(1, 1)).series(TF.firstOrder(1, 0.5)).series(TF.firstOrder(1, 0.2));
  const kc = criticalK(G);
  check('K critique = 12,6', kc !== null && approx(kc, 12.6, 1e-4), `obtenu ${kc}`);
  check('stable à K = 12, instable à K = 13', isStableWithK(G, 12) && !isStableWithK(G, 13));
}

console.log('— Erreurs statiques —');
{
  const c0 = erreurTable(0, 9);
  check('classe 0 : εp = 1/(1+K)', approx(c0.ep!, 0.1, 1e-12) && c0.ev === null);
  const c1 = erreurTable(1, 9);
  check('classe 1 : εp = 0, εv = 1/K', c1.ep === 0 && approx(c1.ev!, 1 / 9, 1e-12));
  const c2 = erreurTable(2, 9);
  check('classe 2 : εv = 0, εa = 1/K', c2.ev === 0 && approx(c2.ea!, 1 / 9, 1e-12));
}

console.log('— Bode : cassures 1/τ —');
{
  // 1ᵉʳ ordre τ = 0,5 → cassure ω = 1/τ = 2 rad/s
  const a1 = bodeAsymptotic(TF.firstOrder(1, 0.5), 1e-2, 1e2);
  check('pôle 1ᵉʳ ordre : cassure à 1/τ = 2', a1.corners.some((w) => approx(w, 2, 1e-9)), `obtenu ${a1.corners}`);
  // zéro 1+τp
  const az = bodeAsymptotic(new TF([1, 0.5], [1]), 1e-2, 1e2);
  check('zéro 1+τp : cassure à 1/τ = 2', az.corners.some((w) => approx(w, 2, 1e-9)), `obtenu ${az.corners}`);
  // 2ᵉ ordre : cassure à ω₀
  const a2 = bodeAsymptotic(TF.secondOrder(1, 0.7, 3), 1e-2, 1e2);
  check('pôle 2ᵉ ordre : cassure à ω₀ = 3', a2.corners.some((w) => approx(w, 3, 1e-6)), `obtenu ${a2.corners}`);
}

console.log('— Black : abaque (cercles M et N) —');
{
  const b1 = toBlack(cx(0.5));
  check('toBlack : G = 0,5 → (0° ; −6,02 dB)', approx(b1.phaseDeg, 0, 1e-9) && approx(b1.gainDB, -6.0206, 1e-3));
  const b2 = toBlack(cx(-0.5));
  check('toBlack : G = −0,5 → (−180° ; −6,02 dB)', approx(b2.phaseDeg, -180, 1e-9) && approx(b2.gainDB, -6.0206, 1e-3));

  const aba = blackAbaque({ gainMin: -60, gainMax: 40 });
  const at = (label: string, phase: number): { phaseDeg: number; gainDB: number } | null => {
    for (const grp of [aba.isoModule, aba.isoPhase])
      for (const c of grp)
        if (c.label === label)
          for (const piece of c.pieces) {
            let best = piece[0];
            let bd = Infinity;
            for (const p of piece) {
              const d = Math.abs(p.phaseDeg - phase);
              if (d < bd) { bd = d; best = p; }
            }
            if (bd < 1) return best;
          }
    return null;
  };
  // iso-module +6 dB (M = 2) : cercle centre −4/3, rayon 2/3 → coupe −180° à |G| = 2/3
  const m6 = at('+6 dB', -180);
  check('iso-module +6 dB coupe −180° à −3,52 dB', m6 !== null && approx(m6.gainDB, 20 * Math.log10(2 / 3), 0.05), `${m6 ? m6.gainDB.toFixed(3) : 'absent'}`);
  // iso-module 0 dB (M = 1) : droite Re = −1/2 → coupe −180° à −6,02 dB
  const m0 = at('0 dB', -180);
  check('iso-module 0 dB coupe −180° à −6,02 dB', m0 !== null && approx(m0.gainDB, -6.0206, 0.05), `${m0 ? m0.gainDB.toFixed(3) : 'absent'}`);
  // iso-phase −30° : contient G = −1,5 − 0,866j → (−150° ; +4,77 dB)
  const p30 = at('-30°', -150);
  check('iso-phase −30° passe par (−150° ; +4,77 dB)', p30 !== null && approx(p30.gainDB, 20 * Math.log10(Math.sqrt(3)), 0.05), `${p30 ? p30.gainDB.toFixed(3) : 'absent'}`);
  // iso-phase ±90° : cercle centre (−1/2, 0), rayon 1/2 → contient (−135° ; −3,01 dB)
  const p90 = at('-90°', -135);
  check('iso-phase ±90° passe par (−135° ; −3,01 dB)', p90 !== null && approx(p90.gainDB, -3.0103, 0.05), `${p90 ? p90.gainDB.toFixed(3) : 'absent'}`);
}

console.log('— Réponse impulsionnelle & rampe —');
{
  // exact 2ᵉ ordre : aire = K
  const h = impulse2nd(2, 0.4, 5, 6, 4000);
  let area = 0;
  for (let i = 1; i < h.length; i++) area += ((h[i].y + h[i - 1].y) / 2) * (h[i].t - h[i - 1].t);
  check('impulsionnelle 2ᵉ ordre : aire = K = 2', approx(area, 2, 1e-3), `obtenu ${area.toFixed(4)}`);
  // numérique vs exact (même FT, même grille temporelle : t = 6·i/1200)
  const hn = impulseResponse(TF.secondOrder(2, 0.4, 5), 6, 2400);
  const hx = impulse2nd(2, 0.4, 5, 6, 1200);
  let dmax = 0;
  for (let i = 0; i <= 1200; i++) dmax = Math.max(dmax, Math.abs(hn[2 * i].y - hx[i].y));
  check('impulsionnelle RK4 vs formule exacte : écart < 1 % du pic', dmax < 0.07, `écart max ${dmax.toFixed(4)}`);
  // rampe générale vs formule 1ᵉʳ ordre
  const rg = simulateRamp(TF.firstOrder(2, 0.5), 4, 2000);
  const re = ramp1st(2, 0.5, 4, 2000);
  let dmax2 = 0;
  for (let i = 0; i < rg.length; i++) dmax2 = Math.max(dmax2, Math.abs(rg[i].y - re[i].y));
  check('rampe RK4 vs formule 1ᵉʳ ordre', dmax2 < 0.01, `écart max ${dmax2.toFixed(5)}`);
}

console.log('— K critique (classe 1 : intégrateur) —');
{
  // G = 1/[p(1+p)] : D = p²+p+K, stable pour tout K > 0 → Kc = ∞
  const g1 = TF.integrator().series(TF.firstOrder(1, 1));
  check('1/[p(1+p)] : K critique = ∞', criticalK(g1) === Infinity);
  // G = 1/[p(1+p)(1+0,5p)] : D = 0,5p³+1,5p²+p+K → condition 3·1 > 0,5·… → Kc = 3
  const g2 = g1.series(TF.firstOrder(1, 0.5));
  const kc = criticalK(g2);
  check('1/[p(1+p)(1+0,5p)] : K critique = 3', kc !== null && isFinite(kc) && approx(kc, 3, 1e-4), `obtenu ${kc}`);
  check('stable à K = 2,9, instable à K = 3,1', isStableWithK(g2, 2.9) && !isStableWithK(g2, 3.1));
}

console.log('— Systèmes raides (capsuleuse : pôles ≈ −9 706 / −153 rad/s) —');
{
  // FTBO capsuleuse (9 juillet 2020) : Ka·Rr·G/p, G = Kc/(LJp²+(RJ+Lf)p+(Rf+KeKc))
  const R = 1, L = 0.1e-3, Kc = 4, J = 1.4e-4, f = 3.15e-5, Ke = 0.01, Ka = 20, Rr = 0.2;
  const G = new TF([Ka * Rr * Kc], [R * f + Ke * Kc, R * J + L * f, L * J]).series(
    TF.integrator(),
  );
  const T = G.feedback();
  // avant le correctif RK4 (h trop grand) : NaN ; après : converge vers 1 (εp = 0)
  const y1 = simulateStep(T, 1, 1600, 1);
  const fin = y1[y1.length - 1].y;
  const finite = y1.every((p) => isFinite(p.y));
  check('simulateStep raide : aucune valeur NaN', finite);
  check('capsuleuse FTBF : valeur finale = 1 (εp = 0)', approx(fin, 1, 5e-3), `final ${fin.toFixed(4)}`);
  const yd = simulateStep(T, 1, 1600, 12); // consigne θc = 12 rad
  check('capsuleuse FTBF : échelon 12 rad → 12 rad', approx(yd[yd.length - 1].y, 12, 0.06), `final ${yd[yd.length - 1].y.toFixed(3)}`);
}


console.log('— Solveur K à rebours (recette n°3 des annales — Phase 2a) —');
{
  // Les trois FTBO des annales
  const Gm = TF.K(1).series(TF.integrator()).series(TF.firstOrder(1, 0.1)).series(TF.firstOrder(1, 0.05)); // 1/[p(1+0,1p)(1+0,05p)]
  const G3 = TF.K(1).series(new TF([1], [2, 2, 1])).series(TF.integrator()); // 1/[p(p²+2p+2)]
  const Gd = TF.K(1).series(TF.integrator()).series(TF.firstOrder(1, 0.5)); // 1/[p(1+0,5p)]

  const k45 = solveKFor(Gm, 'mphi', 45);
  check('Marges : K(mφ = 45°) ≈ 6,7 (corrigé 2018/2020/2023)', k45 !== null && approx(k45, 6.7, 0.02), `obtenu ${k45}`);
  const k10 = solveKFor(Gm, 'mg', 10);
  check('Marges : K(mG = 10 dB) ≈ 9,49 (corrigé)', k10 !== null && approx(k10, 9.49, 0.02), `obtenu ${k10}`);
  if (k45 !== null) {
    const m = margins(TF.K(k45).series(Gm), 1e-3, 1e5, 8000);
    check('auto-vérification : mφ(K45) = 45,0°', m.mPhiDeg !== null && approx(m.mPhiDeg, 45, 5e-3), `obtenu ${m.mPhiDeg}`);
  }
  const k12 = solveKFor(G3, 'mg', 12);
  check('3ᵉ ordre : k(mG = 12 dB) ≈ 1 = ab/4 (corrigé 2016/2017/2019)', k12 !== null && approx(k12, 1, 0.02), `obtenu ${k12}`);
  // D% : BF de K·Gd = K/(0,5p²+p+K) ⟹ m = 1/√(2K) ; D% 20 ⟹ m = 0,456 ⟹ K = 2,40
  const kd = solveKFor(Gd, 'd', 20);
  check('1/[p(1+0,5p)] : K(D% = 20 %) ≈ 2,41 (m = 0,456)', kd !== null && approx(kd, 2.405, 0.02), `obtenu ${kd}`);
  const kd95 = solveKFor(Gd, 'd', 9.5);
  check('1/[p(1+0,5p)] : K(D% = 9,5 %) ≈ 1,39 (m = 0,60)', kd95 !== null && approx(kd95, 1.389, 0.02), `obtenu ${kd95}`);
  // cahiers inatteignables
  check('1ᵉʳ ordre : mφ = 45° inatteignable → null', solveKFor(TF.firstOrder(2, 0.5), 'mphi', 45) === null);
  check('2 pôles réels : mG = 10 dB inatteignable (phase ≠ −180°) → null', solveKFor(TF.firstOrder(1, 1).series(TF.firstOrder(1, 2)), 'mg', 10) === null);
  check('goal invalide → null', solveKFor(Gm, 'mphi', 0) === null && solveKFor(Gm, 'd', 150) === null);
}

console.log('— F1 : asymptotes Bode — UNE cassure par paire complexe (Phase 5) —');
{
  // pôles complexes m = 0,5, ω₀ = 3 : UNE seule cassure à 3, −40 dB/déc ensuite
  const ap = bodeAsymptotic(TF.secondOrder(5, 0.5, 3), 0.01, 100);
  check(
    'F1 : pôles complexes → exactement UNE cassure (à ω₀ = 3)',
    ap.corners.length === 1 && approx(ap.corners[0], 3, 1e-6),
    `obtenu ${ap.corners}`,
  );
  check(
    'F1 : pente −40 dB/déc après la cassure (brique quadratique)',
    ap.segments.some((s) => approx(s.wStart, 3, 1e-6) && s.slope === -40),
    `obtenu ${ap.segments.map((s) => `${s.slope}@${s.wStart.toPrecision(4)}`).join(' ')}`,
  );
  // très amorti : toujours UNE cassure à ω₀ (pas à ω_d)
  const a99 = bodeAsymptotic(TF.secondOrder(1, 0.99, 2), 0.01, 100);
  check('F1 : m = 0,99 → toujours UNE cassure à ω₀ = 2', a99.corners.length === 1 && approx(a99.corners[0], 2, 1e-6), `obtenu ${a99.corners}`);
  // zéros complexes : UNE cassure à ω_n, +40 dB/déc
  const az = bodeAsymptotic(new TF([5, 2, 1], [1]), 0.01, 100); // 1+2p+p²/… : zéros −1±2j
  check(
    'F1 : zéros complexes (−1±2j) → UNE cassure à ωn = √5, pente +40',
    az.corners.length === 1 && approx(az.corners[0], Math.sqrt(5), 1e-4) && az.segments.some((s) => approx(s.wStart, Math.sqrt(5), 1e-4) && s.slope === 40),
    `obtenu ${az.corners}`,
  );
  // deux paires complexes distinctes : deux cassures
  const a2p = bodeAsymptotic(TF.secondOrder(1, 0.4, 3).series(TF.secondOrder(1, 0.6, 5)), 0.01, 100);
  check('F1 : deux paires complexes distinctes → 2 cassures (ω₀ 3 et 5)', a2p.corners.length === 2 && approx(a2p.corners[0], 3, 1e-5) && approx(a2p.corners[1], 5, 1e-5), `obtenu ${a2p.corners}`);
  // racines réelles doubles : DEUX événements (chacune sa cassure)
  const ad = bodeAsymptotic(new TF([1], [1, 4, 4]), 0.01, 100); // 1/(1+2p)²
  check('F1 : racine réelle double (1+2p)² → DEUX cassures à 0,5', ad.corners.length === 2 && ad.corners.every((w) => approx(w, 0.5, 1e-4)), `obtenu ${ad.corners}`);
  // ancrage α = 0 : l'asymptote part du gain statique
  const a0 = bodeAsymptotic(TF.secondOrder(7, 0.3, 4), 0.01, 100);
  check('F1 : ancrage α = 0 — l\'asymptote part de 20·log10(K) (±0,15 dB)', Math.abs(a0.segments[0].dBStart - 20 * Math.log10(7)) <= 0.15, `obtenu ${a0.segments[0].dBStart.toFixed(2)}`);
  // ancrage α = 1 (correctif Phase 5) : la droite |H| = K_eff/ω doit passer par le vrai |H| à basse fréquence
  const a1 = bodeAsymptotic(TF.K(2).series(TF.integrator()).series(TF.firstOrder(1, 0.5)), 0.01, 100);
  check('F1 : ancrage α = 1 — asymptote = K/ω à ω = 0,01 (46 dB, ±0,2)', Math.abs(a1.segments[0].dBStart - 20 * Math.log10(2 / 0.01)) <= 0.2, `obtenu ${a1.segments[0].dBStart.toFixed(2)}`);
  // α = 2 : pente initiale −40 dB/déc, ancrage K/ω²
  const a2i = bodeAsymptotic(TF.K(6).series(TF.integrator()).series(TF.integrator()), 0.01, 100);
  check(
    'F1 : α = 2 — pente −40 dB/déc et ancrage K/ω² (95,6 dB à ω = 0,01)',
    a2i.alpha === 2 && a2i.segments[0].slope === -40 && Math.abs(a2i.segments[0].dBStart - (20 * Math.log10(6) + 80)) <= 0.05,
    `obtenu ${a2i.segments[0].dBStart.toFixed(2)}`,
  );
}

console.log('— F2 : résonance EXACTE — |H(jω_r)| = K·Q = K/(2m√(1−m²)) (Phase 5) —');
{
  const argmax = (fr: { w: number; modDB: number }[]) => {
    let i = 0;
    for (let k = 1; k < fr.length; k++) if (fr[k].modDB > fr[i].modDB) i = k;
    return i;
  };
  // K = 5, m = 0,5, ω₀ = 3 : ω_r = 3·√0,5 ≈ 2,121 ; Q = 1/(2·0,5·√0,75) ≈ 1,1547
  const fr5 = freqResponse(TF.secondOrder(5, 0.5, 3), 0.1, 30, 20000);
  const i5 = argmax(fr5);
  check('F2 : le pic est à ω_r = ω₀√(1−2m²) = 2,12 rad/s (±1 %)', approx(fr5[i5].w, 3 * Math.sqrt(0.5), 0.01), `obtenu ${fr5[i5].w}`);
  check('F2 : |H(jω_r)| = K·Q (K = 5, m = 0,5 → 5,77, ±1 %)', approx(fr5[i5].modDB, 20 * Math.log10(5 / (2 * 0.5 * Math.sqrt(0.75))), 0.01), `obtenu ${fr5[i5].modDB}`);
  // m = 0,1 : Q ≈ 5,03 — le pic domine de 14 dB
  const fr01 = freqResponse(TF.secondOrder(1, 0.1, 2), 0.1, 30, 20000);
  const i01 = argmax(fr01);
  check('F2 : m = 0,1 → Q ≈ 5,03 : pic à +14,0 dB (K·Q, ±1 %)', approx(fr01[i01].modDB, 20 * Math.log10(1 / (0.2 * Math.sqrt(0.99))), 0.01), `obtenu ${fr01[i01].modDB}`);
  // m ≥ 1/√2 : pas de résonance — |H| décroît dès ω = 0
  const frm = freqResponse(TF.secondOrder(1, Math.SQRT1_2, 2), 0.01, 10, 4000);
  check('F2 : m = 1/√2 → pas de pic : |H| max à ω = 0', frm.every((p) => p.modDB <= frm[0].modDB + 0.01));
  const fr9 = freqResponse(TF.secondOrder(1, 0.9, 2), 0.01, 10, 4000);
  check('F2 : m = 0,9 → pas de résonance : |H| décroît dès ω = 0', fr9.every((p) => p.modDB <= fr9[0].modDB + 0.005));
  // K = 2, m = 0,3, ω₀ = 4 : l'identité K·Q passe par le moteur
  const fr23 = freqResponse(TF.secondOrder(2, 0.3, 4), 0.1, 60, 20000);
  const i23 = argmax(fr23);
  check('F2 : K = 2, m = 0,3 → |H(jω_r)| = K·Q = 3,49 (±0,5 %)', approx(Math.pow(10, fr23[i23].modDB / 20), 2 / (0.6 * Math.sqrt(0.91)), 0.005), `obtenu ${fr23[i23].modDB}`);
  check('F2 : ω_r = ω₀√(1−2m²) = 3,62 rad/s (m = 0,3, ±1 %)', approx(fr23[i23].w, 4 * Math.sqrt(1 - 0.18), 0.01), `obtenu ${fr23[i23].w}`);
}

console.log('— F3 : retard simulé en temporel (plate pendant Tr, puis dynamique) —');
{
  const H = new TF([3], [1, 2], 1); // 3·e^{−p}/(1+2p) : K = 3, τ = 2, Tr = 1
  const short = simulateStep(H, 0.5, 40);
  check('F3 : Tr ≥ tMax → sortie nulle partout (le front n\'arrive pas)', short.every((p) => Math.abs(p.y) < 1e-12), `max ${Math.max(...short.map((p) => Math.abs(p.y)))}`);
  const s = simulateStep(H, 8, 400);
  check('F3 : plateau exact sur [0, Tr[ — sortie plate à zéro', s.filter((p) => p.t < 0.99).every((p) => Math.abs(p.y) < 1e-12));
  const theo = (t: number) => 3 * (1 - Math.exp(-(t - 1) / 2));
  const err3 = Math.max(...s.filter((p) => p.t >= 1.5).map((p) => Math.abs(p.y - theo(p.t))));
  check('F3 : après Tr, y(t) = K(1−e^{−(t−Tr)/τ}) (identité de transport)', err3 < 0.01, `écart max ${err3}`);
  check('F3 : le retard ne change ni le gain ni la dynamique — y(8) = K(1−e^{−(8−Tr)/τ})', Math.abs(s[s.length - 1].y - theo(8)) < 0.02, `obtenu ${s[s.length - 1].y}`);
  const imp = impulseResponse(H, 8, 800, 1);
  const peak = Math.max(...imp.map((p) => Math.abs(p.y)));
  check('F3 : impulsionnelle retardée — nulle avant Tr, pic K/τ = 1,5 juste après', imp.filter((p) => p.t < 0.95).every((p) => Math.abs(p.y) < 1e-9) && Math.abs(peak - 1.5) < 0.05, `pic ${peak}`);
  const ram = simulateRamp(H, 12, 1200, 1);
  const y12 = ram[ram.length - 1].y;
  check('F3 : rampe retardée — y(12) = K(t−Tr−τ) = 27 (le retard décale de K·Tr)', Math.abs(y12 - 27) < 0.5, `obtenu ${y12}`);
  const coarse = simulateStep(H, 8, 50);
  check('F3 : grille grossière traversant Tr — aucune valeur NaN', coarse.every((p) => isFinite(p.y)));
  const sp = simulateStep(new TF([3], [1, 2], 0.53), 6, 60);
  check(
    'F3 : retard non multiple du pas (Tr = 0,53 s) — plateau puis K = 3',
    sp.filter((p) => p.t <= 0.45).every((p) => Math.abs(p.y) < 1e-12) && approx(sp[sp.length - 1].y, 3 * (1 - Math.exp(-(6 - 0.53) / 2)), 1e-3),
    `fin ${sp[sp.length - 1].y}`,
  );
}

console.log('— F5 : boucle fermée EXACTE avec retard (DDE — Phase 5) —');
{
  // sans retard : repli polynomial — la stabilité suit les pôles
  const Gok = TF.secondOrder(20, 0.4, 2);
  const Gbad = TF.K(12).series(TF.integrator()).series(TF.firstOrder(1, 1)).series(TF.firstOrder(1, 0.5));
  const polyStable = (G: TF) => G.feedback().poles.every((p) => p.re < 1e-9);
  check(
    'F5 : sans retard, la stabilité suit les pôles polynomiaux (cas stable ET instable)',
    closedLoopStepAuto(Gok).stable === polyStable(Gok) && closedLoopStepAuto(Gbad).stable === polyStable(Gbad) && polyStable(Gok) && !polyStable(Gbad),
  );
  // la soufflerie du DS 2018 : G = k·e^{−p}/(1+5p), k_crit = √(1+25ω_π²) ≈ 8,50
  const souf = (k: number) => new TF([k], [1, 5], 1);
  const s1 = closedLoopStepAuto(souf(1));
  const tail1 = s1.pts.slice(Math.floor(s1.pts.length * 0.9)).reduce((a, p) => a + p.y, 0) / Math.max(1, s1.pts.length - Math.floor(s1.pts.length * 0.9));
  check('F5 : soufflerie k = 1 — stable, s(∞) = k/(1+k) = 0,5 (±0,01)', s1.stable && Math.abs(tail1 - 0.5) < 0.01, `fin ${tail1}`);
  check('F5 : soufflerie — sortie MESURÉE plate pendant Tr = 1 s (capteur en bout de veine)', s1.pts.filter((p) => p.t < 0.99).every((p) => Math.abs(p.y) < 1e-12));
  check('F5 : soufflerie k = 8 < k_crit ≈ 8,50 : la vraie boucle est stable', closedLoopStepAuto(souf(8)).stable);
  check('F5 : soufflerie k = 9 > k_crit : la vraie boucle diverge (instable)', !closedLoopStepAuto(souf(9)).stable);
  // k_crit analytique : ω_π résout ω + atan(5ω) = π (phase −180° du retard + du 1ᵉʳ ordre)
  let loW = 0.1;
  let hiW = 5;
  for (let i = 0; i < 200; i++) {
    const mid = (loW + hiW) / 2;
    if (mid + Math.atan(5 * mid) < Math.PI) loW = mid;
    else hiW = mid;
  }
  const wPi = (loW + hiW) / 2;
  const kCrit = Math.sqrt(1 + 25 * wPi * wPi);
  check(
    'F5 : k_crit = √(1+25ω_π²) ≈ 8,50 — |k_crit·G(jω_π)| = 1 (frontière de Nyquist)',
    approx(kCrit, 8.5, 0.01) && approx(cAbs(new TF([kCrit], [1, 5]).evalJw(wPi)), 1, 1e-9),
    `ω_π = ${wPi.toFixed(4)} rad/s, k_crit = ${kCrit.toFixed(3)}`,
  );
  const s10k = closedLoopStepAuto(souf(10000));
  check('F5 : k = 10 000 — divergence détectée et coupée pour rester visible', !s10k.stable && s10k.diverged, `stable ${s10k.stable}, diverged ${s10k.diverged}`);
  const max10k = Math.max(...s10k.pts.map((p) => Math.abs(p.y)));
  check("F5 : k = 10 000 — l'explosion est VISIBLE (|y| > 2,5) et sans NaN", max10k > 2.5 && s10k.pts.every((p) => isFinite(p.y)), `max ${max10k}`);
  const s8 = closedLoopStepAuto(souf(8));
  const max8 = Math.max(...s8.pts.map((p) => p.y));
  const poly8 = simulateStep(souf(8).feedback(), s8.tMax, 400);
  const maxPoly8 = Math.max(...poly8.map((p) => p.y));
  check(
    'F5 : k = 8 — le retard DANS la boucle crée un dépassement que le ratio polynomial ignore',
    max8 > 1.05 && maxPoly8 <= 1.001,
    `DDE ${max8.toFixed(3)} vs poly ${maxPoly8.toFixed(3)}`,
  );
  const s4a = closedLoopStepAuto(souf(4), 1);
  const s4b = closedLoopStepAuto(souf(4), 2);
  const finOf = (x: typeof s4a) => x.pts[x.pts.length - 1].y;
  check('F5 : linéarité — E = 2 double la réponse (k = 4 : s(∞) = k/(1+k) = 0,8 puis 1,6)', approx(finOf(s4b), 2 * finOf(s4a), 0.02) && Math.abs(finOf(s4a) - 0.8) < 0.02, `${finOf(s4a)} / ${finOf(s4b)}`);
  const Gp = TF.secondOrder(10, 0.3, 2);
  const sp1 = closedLoopStepAuto(Gp, 1, 1600);
  const sp2 = simulateStep(Gp.feedback(), sp1.tMax, 1600, 1);
  let dmax = 0;
  for (let i = 0; i < Math.min(sp1.pts.length, sp2.length); i++) dmax = Math.max(dmax, Math.abs(sp1.pts[i].y - sp2[i].y));
  check('F5 : sans retard, closedLoopStepAuto = simulateStep(G.feedback()) (identique)', dmax < 1e-9, `écart ${dmax}`);
  const s0 = closedLoopStepAuto(new TF([2], [1, 5], 0));
  const fin0 = s0.pts[s0.pts.length - 1].y;
  check('F5 : Tr = 0 (transport supprimé) — repli propre, s(∞) = 2/3', s0.stable && Math.abs(fin0 - 2 / 3) < 0.01, `fin ${fin0}`);
}

console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
if (fail > 0) process.exit(1);
