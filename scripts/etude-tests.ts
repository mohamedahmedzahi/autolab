/**
 * AutoLab — Tests du GÉNÉRATEUR D'ÉTUDE COMPLÈTE (ÉTAPE 6)
 * Vérifie : structure (7 sections, aucun NaN, 6 tracés) pour les 8 systèmes,
 * valeurs attestées des annales (K critique antenne 12 166, D% = 9 % à
 * A = 312,5, PV D% ≈ 76 %, soufflerie mG = 18,6 dB + Routh inapplicable,
 * capsuleuse K_crit = 500,4 et G(0) = 99,9 (corrigé officiel), radar εv = 0,02, MCC εp = 5 %),
 * cohérence des verdicts (Routh ⟺ pôles), mode Studio et correcteur.
 * Exécuter : npx tsx scripts/etude-tests.ts
 */
import { TF } from '../src/lib/engine/tf';
import { buildCorrecteur } from '../src/lib/engine/correcteur';
import type { CorrecteurState } from '../src/lib/engine/correcteur';
import { genererEtude } from '../src/lib/etude';
import type { Etude, EtudeBlock, EtudeSection } from '../src/lib/etude';
import { antenne } from '../src/lib/systems/antenne';
import { pv } from '../src/lib/systems/pv';
import { radar } from '../src/lib/systems/radar';
import { mcc } from '../src/lib/systems/mcc';
import { soufflerie } from '../src/lib/systems/soufflerie';
import { capsuleuse } from '../src/lib/systems/capsuleuse';
import { navire } from '../src/lib/systems/navire';
import { airbus } from '../src/lib/systems/airbus';
import type { SysModule } from '../src/lib/systems/types';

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

function approx(a: number, b: number, tol = 1e-3): boolean {
  if (!isFinite(a) || !isFinite(b)) return a === b;
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Reconstitue ce que fait la page /systemes/[id] pour générer l'étude. */
function etudeSys(
  sys: SysModule,
  values: Record<string, number>,
  corr?: CorrecteurState,
): Etude {
  const b = sys.build(values);
  const Cc = corr && corr.structure !== 'aucun' ? buildCorrecteur(corr) : null;
  const G = Cc ? Cc.series(b.G) : b.G;
  const Grouth = Cc ? Cc.series(b.Grouth) : b.Grouth;
  const gainParam = sys.params.find((p) => p.isGain);
  return genererEtude({
    sys,
    values,
    G,
    G0: b.G,
    Grouth: gainParam ? Grouth : undefined,
    K: gainParam ? values[gainParam.key] ?? sys.defaults[gainParam.key] : undefined,
    corr,
    date: 'test',
  });
}

/* ---------------- helpers d'inspection ---------------- */

function sec(e: Etude, num: string): EtudeSection {
  const s = e.sections.find((x) => x.num === num);
  if (!s) throw new Error(`section ${num} absente`);
  return s;
}

function allText(e: Etude): string {
  let out = '';
  for (const s of e.sections) {
    out += s.title + ' ';
    for (const b of s.blocks) {
      if (b.kind === 'p' || b.kind === 'formula' || b.kind === 'pill') out += b.text + ' ';
      if (b.kind === 'kv') out += b.rows.map((r) => r.k + '=' + r.v).join(' ') + ' ';
      if (b.kind === 'table') out += b.head.join(' ') + ' ' + b.rows.map((r) => r.join(' ')).join(' ') + ' ';
      if (b.kind === 'pills') out += b.pills.map((p) => p.text).join(' ') + ' ';
      if (b.kind === 'list') out += b.items.join(' ') + ' ';
      if (b.kind === 'routh') out += b.data.message + ' ';
    }
  }
  out += e.badges.map((b) => b.text).join(' ') + ' ';
  out += e.donnees.map((d) => d.k + '=' + d.v).join(' ');
  return out;
}

function kvRow(e: Etude, num: string, key: string): string {
  for (const b of sec(e, num).blocks) {
    if (b.kind === 'kv') {
      const r = b.rows.find((r) => r.k === key);
      if (r) return r.v;
    }
  }
  throw new Error(`ligne « ${key} » absente en section ${num}`);
}

function pillTone(e: Etude, num: string): string {
  for (const b of sec(e, num).blocks) {
    if (b.kind === 'pill') return b.tone;
  }
  throw new Error(`aucune pill en section ${num}`);
}

function tableRow(e: Etude, num: string, contains: string): string[] {
  for (const b of sec(e, num).blocks) {
    if (b.kind === 'table') {
      const r = b.rows.find((r) => r.some((c) => c.includes(contains)));
      if (r) return r;
    }
  }
  throw new Error(`ligne « ${contains} » absente en section ${num}`);
}

function plotBlocks(e: Etude, num?: string): { caption: string; series: { pts: { x: number; y: number }[] }[]; markers: { x: number; y: number }[] }[] {
  const out: { caption: string; series: { pts: { x: number; y: number }[] }[]; markers: { x: number; y: number }[] }[] = [];
  for (const s of e.sections) {
    if (num && s.num !== num) continue;
    for (const b of s.blocks) {
      if (b.kind === 'plot') out.push({ caption: b.plot.caption, series: b.plot.series, markers: b.plot.markers ?? [] });
    }
  }
  return out;
}

/** Parse le DERNIER nombre d'une chaîne française (« D% = 100·e^(…) = 9 » → 9). */
function frNum(s: string): number {
  const m = s.replace(/\s/g, '').replace(/−/g, '-').match(/-?\d+([.,]\d+)?([eE][-+]?\d+)?/g);
  if (!m || !m.length) return NaN;
  return parseFloat(m[m.length - 1].replace(',', '.'));
}

/* ================== A. Structure — les 8 systèmes ================== */

const LES8: [string, SysModule][] = [
  ['antenne', antenne],
  ['pv', pv],
  ['radar', radar],
  ['mcc', mcc],
  ['soufflerie', soufflerie],
  ['capsuleuse', capsuleuse],
  ['navire', navire],
  ['airbus', airbus],
];

console.log('— STRUCTURE : les 8 systèmes —');
for (const [id, sys] of LES8) {
  const e = etudeSys(sys, { ...sys.defaults });
  const nums = e.sections.map((s) => s.num).join(',');
  check(`${id} : 7 sections I–VII`, nums === 'I,II,III,IV,V,VI,VII', nums);
  const txt = allText(e);
  check(`${id} : aucun NaN / undefined`, !txt.includes('NaN') && !txt.includes('undefined'));
  const plots = plotBlocks(e);
  check(`${id} : 6 tracés (pôles, indicielle, Bode×2, Nyquist, Black)`, plots.length === 6, String(plots.length));
  const okPts = plots.every(
    (p) =>
      p.series.length === 0
        ? p.markers.length >= 1
        : p.series.reduce((a, s) => a + s.pts.length, 0) >= 200,
  );
  check(`${id} : tracés assez denses (≥ 200 pts cumulés / ≥ 1 pôle)`, okPts);
}

/* ================== B. Valeurs attestées des annales ================== */

console.log('— ANTENNE (DS 2016/2019/2022-23/2025-26) —');
{
  const e = etudeSys(antenne, { ...antenne.defaults });
  const kcrit = frNum(kvRow(e, 'IV', 'K critique'));
  check('K critique = 12 166 (±1 %)', approx(kcrit, 12166, 0.01), String(kcrit));
  // Régression bug mG : un échantillon tombait EXACTEMENT sur −180° à ω = 78 rad/s
  // → croisement raté (produit = 0 non < 0) et mG = null. mG = 20·log(K_crit/A) = 6,14 dB.
  const mG = frNum(kvRow(e, 'V', 'Marge de gain mG = −20·log|G(jω_−180°)|'));
  check('mG = 6,14 dB = 20·log(12 166/6 000) (±0,2)', Math.abs(mG - 6.14) <= 0.2, String(mG));
  check('ω(φ = −180°) ≈ 78 rad/s (±2)', Math.abs(frNum(kvRow(e, 'V', 'Pulsation de passage à −180°')) - 78) <= 2);
  check('A = 6 000 < K_crit → étude stable', pillTone(e, 'IV') === 'good' && e.badges.some((b) => b.text.includes('stable')));
  const ep = etudeSys(antenne, { ...antenne.defaults, A: 312.5, La: 0 });
  const D = frNum(kvRow(ep, 'II', 'Dépassement D%'));
  check('A = 312,5 · La = 0 : D% = 9 % (±0,5)', Math.abs(D - 9) <= 0.5, String(D));
}
{
  const eInst = etudeSys(antenne, { ...antenne.defaults, A: 14000 });
  check('A = 14 000 > K_crit → Routh instable', pillTone(eInst, 'IV') === 'bad');
  check('A = 14 000 : badge « instable » + divergence', eInst.badges.some((b) => b.text.includes('instable')) && allText(eInst).includes('divergente'));
}

console.log('— SUIVEUR SOLAIRE (TD1 + corrigé officiel) —');
{
  const e = etudeSys(pv, { ...pv.defaults });
  const D = frNum(kvRow(e, 'II', 'Dépassement D%'));
  check('D% ≈ 76 % (ζ = 0,089 du corrigé, ±3)', Math.abs(D - 76) <= 3, String(D));
  check('Routh : stable pour tout K (2ᵉ ordre classe 1)', allText(e).includes('stable pour tout K > 0'));
}

console.log('— RADAR (DS 2021-22 / 2022-23) —');
{
  const e = etudeSys(radar, { alpha: 2380, beta: 0.45, Ja: 15000, A: 10 });
  const row = tableRow(e, 'III', '← courant');
  const ev = frNum(row[2]);
  check('εv = 0,02 à α = 2 380 · β = 0,45 (±2 %)', approx(ev, 0.02, 0.02), row.join(' | '));
}

console.log('— MCC (Série 2 Ex3) —');
{
  const e = etudeSys(mcc, { ...mcc.defaults });
  const row = tableRow(e, 'III', '← courant');
  const ep = frNum(row[1]);
  check('εp ≈ 5 % à R = 29,6 (±2 %)', approx(ep, 0.05, 0.02), row.join(' | '));
}

console.log('— SOUFFLERIE (DS 18 mai 2018) —');
{
  const e = etudeSys(soufflerie, { ...soufflerie.defaults });
  check('Routh signalé inapplicable (retard)', allText(e).includes('inapplicable'));
  const mG = frNum(kvRow(e, 'V', 'Marge de gain mG = −20·log|G(jω_−180°)|'));
  check('mG = 18,6 dB (±0,6)', Math.abs(mG - 18.6) <= 0.6, String(mG));
}

console.log('— SOUFFLERIE F5 : le retard est simulé DANS la boucle (Phase 5) —');
{
  const e = etudeSys(soufflerie, { ...soufflerie.defaults });
  const txt = allText(e);
  check(
    'pill II : « simulé en temporel » + « DANS la boucle » (l\'ancien « non simulé » a disparu)',
    txt.includes('simulé en temporel') && txt.includes('DANS la boucle') && !txt.includes('non simulé'),
    txt.slice(0, 60),
  );
  const pts = plotBlocks(e, 'II')[0].series[0].pts;
  check(
    'indicielle DDE : sortie plate pendant Tr = 1 s (la mesure arrive retardée)',
    pts.filter((p) => p.x < 0.99).every((p) => Math.abs(p.y) < 1e-9),
    `premier non nul : x = ${pts.find((p) => Math.abs(p.y) > 1e-9)?.x ?? '—'}`,
  );
  const tail = pts.slice(Math.floor(pts.length * 0.9));
  check(
    'indicielle DDE : s(∞) = k/(1+k) = 0,5 (erreur εp = 1/(1+k)) — la boucle réelle converge',
    tail.every((p) => Math.abs(p.y - 0.5) < 0.01),
    `fin ${tail[tail.length - 1]?.y}`,
  );
  const e10k = etudeSys(soufflerie, { ...soufflerie.defaults, k: 10000 });
  check(
    'k = 10 000 ≫ k_crit ≈ 8,5 : l\'étude voit l\'instabilité (badge « instable » + divergence)',
    e10k.badges.some((b) => b.text.includes('instable')) && allText(e10k).includes('divergente'),
    e10k.badges.map((b) => b.text).join(' | '),
  );
}

console.log('— CAPSULEUSE (DS 9 juillet 2020) —');
{
  const e = etudeSys(capsuleuse, { ...capsuleuse.defaults });
  const kcrit = frNum(kvRow(e, 'IV', 'K critique'));
  check('K critique = 500,4 (±1 %)', approx(kcrit, 500.4, 0.01), String(kcrit));
  const kv = frNum(kvRow(e, 'I', 'Kv = lim p·G(p)'));
  check('Kv = Ka·Rr·Gm(0) = 399,7 (Gm(0) ≈ 100 du corrigé, ±0,5 %)', approx(kv, 399.7, 0.005), String(kv));
}

console.log('— NAVIRE & AIRBUS (scénarios pédagogiques) —');
{
  const eN = etudeSys(navire, { ...navire.defaults });
  check('navire : classe 0 → εp ≠ 0 signalé', tableRow(eN, 'III', '← courant')[1] !== '0' && allText(eN).includes('Classe 0'));
  const eA = etudeSys(airbus, { ...airbus.defaults });
  check('airbus : classe 1 → εp = 0', tableRow(eA, 'III', '← courant')[1] === '0');
}

/* ================== C. Cohérence des verdicts ================== */

console.log('— COHÉRENCE : Routh ⟺ pôles de la FTBF —');
for (const [id, sys] of LES8) {
  if (id === 'soufflerie') continue; // retard : Routh inapplicable (testé plus haut)
  const e = etudeSys(sys, { ...sys.defaults });
  const b = sys.build({ ...sys.defaults });
  const stablePoles = b.G.feedback().poles.every((p) => p.re < 1e-9);
  const pill = pillTone(e, 'IV');
  check(
    `${id} : verdict Routh (${pill}) ⟺ pôles (${stablePoles ? 'stable' : 'instable'})`,
    (pill === 'good') === stablePoles,
  );
}

/* ================== D. Mode Studio ================== */

console.log('— STUDIO (FTBO 10/(0,5p² + p), classe 1) —');
{
  const G = new TF([10], [0, 1, 0.5]); // 10/(p(1+0,5p)) — Kv = 10
  const e = genererEtude({ G, date: 'test' });
  check('Studio : 7 sections sans système physique', e.sections.length === 7 && e.title.includes('Studio'));
  // T = 10/(0,5p² + p + 10) : ω₀ = √20, m = 1/(2√5) = 0,2236 → D% = 48,7 %
  const D = frNum(kvRow(e, 'II', 'Dépassement D%'));
  check('D% = 48,7 % (m = 0,2236, ±1)', Math.abs(D - 48.7) <= 1, String(D));
  const ev = frNum(tableRow(e, 'III', '← courant')[2]);
  check('εv = 1/Kv = 0,1 (±0,5 %)', approx(ev, 0.1, 0.005), String(ev));
  check('Studio : Routh sur 1 + G (stable)', pillTone(e, 'IV') === 'good');
}

/* ================== E. Correcteur (avant/après) ================== */

console.log('— CORRECTEUR : PI sur le navire (classe 0) —');
{
  const corr: CorrecteurState = { structure: 'PI', pidForm: 'mixte', gr: 1, ti: 1, td: 0.1, aPh: 4, tPh: 0.5 };
  const e = etudeSys(navire, { ...navire.defaults }, corr);
  check('badge « Correcteur PI actif »', e.badges.some((b) => b.text.includes('PI')));
  const row = tableRow(e, 'VI', 'Erreur de position');
  check('εp : avant ≠ 0, après = 0 (classe 0 → 1)', frNum(row[1]) > 0 && frNum(row[2]) === 0, row.join(' | '));
  const classeRow = tableRow(e, 'VI', 'Classe');
  check('classe 0 → 1', classeRow[1] === '0' && classeRow[2] === '1', classeRow.join(' | '));
  const plotsVI = plotBlocks(e, 'VI');
  check('tracé avant/après : 3 séries (consigne + avant + après)', plotsVI.length === 1 && plotsVI[0].series.length === 3, String(plotsVI.map((p) => p.series.length)));
  const Gc = buildCorrecteur(corr)!.series(navire.build({ ...navire.defaults }).G);
  check('l’étude travaille bien sur C·G (classe 1)', Gc.classe === 1 && e.badges.some((b) => b.text.includes('Classe 1')));
}

console.log('— CORRECTEUR : PI sur l’antenne (classe 1 → 2) —');
{
  const corr: CorrecteurState = { structure: 'PI', pidForm: 'mixte', gr: 1, ti: 1, td: 0.1, aPh: 4, tPh: 0.5 };
  const e = etudeSys(antenne, { ...antenne.defaults }, corr);
  const classeRow = tableRow(e, 'VI', 'Classe');
  check('classe 1 → 2 (T₃ + intégration du PI)', classeRow[1] === '1' && classeRow[2] === '2', classeRow.join(' | '));
}

console.log('— CORRECTEUR : aucun (panoplie du cours) —');
{
  const e = etudeSys(antenne, { ...antenne.defaults });
  check('section VI = panoplie symptôme → remède', allText(e).includes('Remède du cours'));
}


console.log('— RECETTE n°3 (Phase 2a) : lignes K(mφ = 45°) / K(mG = 10 dB) en section V —');
{
  // Studio : la FTBO des annales « marges » — les valeurs du corrigé doivent s'afficher
  const G = TF.K(1).series(TF.integrator()).series(TF.firstOrder(1, 0.1)).series(TF.firstOrder(1, 0.05));
  const e = genererEtude({ G, date: 'test' });
  const v45 = kvRow(e, 'V', 'K(mφ = 45°) — cahier des charges (recette n°3)');
  const v10 = kvRow(e, 'V', 'K(mG = 10 dB) — cahier des charges');
  const numAfter = (s: string) => parseFloat(s.replace('×', '').split('(')[0].trim().replace(',', '.'));
  check('Marges : la ligne K(mφ = 45°) affiche × 6,7 (corrigé)', approx(numAfter(v45), 6.7, 0.02), v45);
  check('Marges : la ligne K(mG = 10 dB) affiche × 9,5 (corrigé)', approx(numAfter(v10), 9.49, 0.02), v10);
  // Sur un système (antenne) : les lignes existent et sont exploitables
  const eA = etudeSys(antenne, { ...antenne.defaults });
  const v45A = kvRow(eA, 'V', 'K(mφ = 45°) — cahier des charges (recette n°3)');
  const v10A = kvRow(eA, 'V', 'K(mG = 10 dB) — cahier des charges');
  check('antenne : les deux lignes K(…) présentes (valeur ou « inatteignable »)',
    (v45A.startsWith('×') || v45A === 'inatteignable') && (v10A.startsWith('×') || v10A === 'inatteignable'),
    `${v45A} | ${v10A}`);
}

/* ================== récap ================== */
console.log(`\n=== ${pass} PASS / ${fail} FAIL ===`);
if (fail > 0) process.exit(1);
