/* Nepal Information Hub — NFRS 17 / IFRS 17 actuarial valuation for the detailed insurance models
   (life, non-life and reinsurance). Nepal's insurers report under NFRS 17 (the Nepali adoption of IFRS 17).
   Method, following the open-source IFRS 17 actuarial audit terminal (github.com/regan130/ifrs17-actuarial-audit-terminal,
   written for PSAK 117 / Indonesia) and adapted to Nepal (rupees, NRB / government bond curve, Nepal Insurance Authority):
     • liability for incurred claims (LIC): volume-weighted chain ladder on the cumulative paid triangle, Mack (1993)
       standard error, Bornhuetter-Ferguson blend with an a-priori loss ratio;
     • best estimate liability (BEL): future claim payments by calendar year (with claim-inflation and lapse shocks),
       discounted on the spot curve + illiquidity premium (+ a parallel shift for stress);
     • risk adjustment (RA): log-normal quantile of the BEL at the chosen confidence, its CV taken from Mack (normal shown too);
     • contractual service margin (CSM) of the latest cohort (liability for remaining coverage, GMM): PV premiums − PV claims,
       expenses and RA; amortised by coverage units with locked-in interest; a negative result is an onerous loss component;
     • reinsurance held (NFRS 17 ¶60-70): ceded share of BEL and RA, reinsurer non-performance, net cost or gain (its CSM);
       for a reinsurer the same engine values inward (accepted) business and the retrocession it buys;
     • roll-forward from opening balances you give (nothing is invented when they are missing), stress tests and a solvency check.
   Reads the terminal's CSV working papers (the same layout it exports) or a pasted triangle; exports both. */
'use strict';
const N17 = {d: {}, r: {}};
const N17_UNITS = [['1', 'Rs'], ['1000', "Rs '000"], ['1000000', 'Rs million'], ['10000000', 'Rs crore']];
const N17_LINE = {
  nonlife: {name: 'Non-life (motor, property and others)', cover: 1, exp: 14.5, acq: 12, lapse: 0, model: 'PAA-eligible LRC · GMM LIC'},
  life: {name: 'Life and health protection', cover: 6, exp: 11, acq: 9.5, lapse: 8.5, model: 'GMM'},
  reins: {name: 'Reinsurance accepted (inward)', cover: 1, exp: 6, acq: 25, lapse: 0, model: 'PAA-eligible LRC · GMM LIC'}
};
/* the 1-year rate is the latest NRB bond auction cut-off (about 2.5-2.7%, Mangsir 2083); longer tenors must be entered from
   NRB / PDMO development-bond results, so they start equal to it (a flat curve) until you do */
const N17_CURVE = {tenors: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], rates: [2.6, 2.6, 2.6, 2.6, 2.6, 2.6, 2.6, 2.6, 2.6, 2.6], ilp: 0.35};

/* ---------- maths ---------- */
function n17NormPpf(p) {   // Acklam's inverse normal
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924], b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857],
    c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878], d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  if (p <= 0 || p >= 1) return NaN; const lo = 0.02425; let q, r;
  if (p < lo) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - lo) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
function n17Interp(xs, tx, ty) { return xs.map(x => { if (x <= tx[0]) return ty[0]; if (x >= tx[tx.length - 1]) return ty[ty.length - 1]; let i = 1; while (tx[i] < x) i++; const w = (x - tx[i - 1]) / (tx[i] - tx[i - 1]); return ty[i - 1] + w * (ty[i] - ty[i - 1]); }); }
const n17Sum = a => a.reduce((s, x) => s + (isNum(x) ? x : 0), 0);
function n17Rates(D, years, shiftBps) { const ts = Array.from({length: Math.max(1, years)}, (_, i) => i + 1); return n17Interp(ts, D.curve.tenors, D.curve.rates).map(r => Math.max(0.0001, (r + (D.curve.ilp || 0)) / 100 + (shiftBps || 0) / 1e4)); }

/* ---------- the engine ---------- */
function n17Reserve(D) {    // chain ladder + Mack on the paid triangle
  const n = D.ays.length, tri = D.paid.map(r => r.map(v => isNum(v) ? +v : NaN));
  for (let i = 0; i < n; i++) for (let j = 0; j < n - i; j++) if (!isNum(tri[i][j])) throw new Error(`The triangle has a gap: accident year ${D.ays[i]}, development ${j + 1}.`);
  const f = new Array(n - 1).fill(1), col = new Array(n - 1).fill(0);
  for (let j = 0; j < n - 1; j++) { let a = 0, b = 0; for (let i = 0; i < n - 1 - j; i++) { a += tri[i][j]; b += tri[i][j + 1]; } col[j] = a; f[j] = a > 0 ? b / a : 1; }
  const cdf = new Array(n).fill(1); for (let j = n - 2; j >= 0; j--) cdf[j] = cdf[j + 1] * f[j];
  const sq = tri.map(r => r.slice()); for (let i = 0; i < n; i++) for (let j = n - i; j < n; j++) sq[i][j] = sq[i][j - 1] * f[j - 1];
  const paid = [], ayCdf = [], ult = [], ibnr = [], caseR = [];
  for (let i = 0; i < n; i++) { const dc = n - 1 - i; paid[i] = tri[i][dc]; ayCdf[i] = cdf[dc]; ult[i] = sq[i][n - 1]; ibnr[i] = Math.max(0, ult[i] - paid[i]); caseR[i] = isNum(D.caseRes?.[i]) ? D.caseRes[i] : null; }
  const s2 = new Array(n - 1).fill(0);
  for (let j = 0; j < n - 2; j++) { const m = n - 1 - j; if (m - 1 > 0) { let s = 0; for (let i = 0; i < m; i++) { const d = tri[i][j + 1] / (tri[i][j] || 1) - f[j]; s += tri[i][j] * d * d; } s2[j] = s / (m - 1); } }
  if (n >= 4) { const p1 = s2[n - 3], p2 = s2[n - 4]; s2[n - 2] = Math.min(p2 > 0 ? p1 * p1 / p2 : 0, Math.min(p1, p2)); } else if (n === 3) s2[1] = s2[0] * 0.5;
  const mse = new Array(n).fill(0);
  for (let i = 1; i < n; i++) { let t = 0; for (let k = n - 1 - i; k < n - 1; k++) if (sq[i][k] > 0 && col[k] > 0 && f[k] > 0) t += s2[k] / (f[k] * f[k]) * (1 / sq[i][k] + 1 / col[k]); mse[i] = ult[i] * ult[i] * t; }
  let tot = 0; for (let i = 1; i < n; i++) { let p = 0; for (let k = n - 1 - i; k < n - 1; k++) if (col[k] > 0 && f[k] > 0) p += s2[k] / (f[k] * f[k]) / col[k]; tot += mse[i] + 2 * ult[i] * n17Sum(ult.slice(i + 1)) * p; }
  return {f, cdf, sq, paid, ayCdf, ult, ibnr, caseR, s2, se: mse.map(m => Math.sqrt(Math.max(0, m))), seTot: Math.sqrt(Math.max(0, tot))};
}
function n17Cash(D, R, bfW, inflBps, lapsePct) {   // future claim payments by calendar year, BF-blended and shocked
  const n = D.ays.length, cf = new Array(Math.max(1, n - 1)).fill(0), adj = R.sq.map(r => r.slice()), infl = (inflBps || 0) / 1e4, anti = 1 + (D.kind === 'life' ? 0.15 : 0.08) * Math.max(0, (lapsePct || 0) / 100);
  const bf = D.ays.map((_, i) => { const eu = (D.ep[i] || 0) * (D.elr[i] ?? 0); return eu * Math.max(0, 1 - 1 / R.ayCdf[i]); }), bl = R.ibnr.map((x, i) => (1 - bfW) * x + bfW * bf[i]);
  for (let i = 0; i < n; i++) { const sc = R.ibnr[i] > 1e-9 ? bl[i] / R.ibnr[i] : 1;
    for (let j = n - i; j < n; j++) { const inc = Math.max(0, R.sq[i][j] - R.sq[i][j - 1]), k = i + j - (n - 1), a = inc * sc * Math.pow(1 + infl, k) * anti; adj[i][j] = adj[i][j - 1] + a; cf[k - 1] += a; } }
  return {cf, adj, bf, bl};
}
function n17Pv(cf, rates) { let pv = 0, dur = 0; const df = cf.map((_, i) => Math.pow(1 + rates[i], -(i + 0.5))); cf.forEach((c, i) => { pv += c * df[i]; dur += (i + 0.5) * c * df[i]; }); return {pv, dur: pv ? dur / pv : 0, df}; }
function n17Ra(bel, cv, conf) { const z = n17NormPpf(conf); if (!(bel > 0) || !(cv > 0)) return {ln: 0, nm: 0}; const s2 = Math.log(1 + cv * cv), s = Math.sqrt(s2), mu = Math.log(bel) - s2 / 2; return {ln: Math.max(0, Math.exp(mu + z * s) - bel), nm: Math.max(0, z * bel * cv)}; }
function n17Csm(D, discBps, inflBps, lapsePct, raRatio, prem, elr) {   // latest cohort, GMM
  const Y = Math.max(1, Math.round(D.cover || 1)), er = (D.exp || 0) / 100, aq = (D.acq || 0) / 100, lap = Math.min(0.6, Math.max(0, (D.lapse || 0) / 100 + (lapsePct || 0) / 100)), inf = (inflBps || 0) / 1e4;
  const locked = n17Rates(D, Y, 0), cur = n17Rates(D, Y, discBps), lr = n17Sum(locked) / locked.length; let pP = 0, pC = 0, pE = 0, surv = 1; const cu = [];
  for (let k = 1; k <= Y; k++) { cu.push(surv); const dm = Math.pow(1 + cur[k - 1], -(k - 0.5)), db = Math.pow(1 + cur[k - 1], -(k - 1));
    const pk = prem * surv; pP += pk * db; pC += pk * elr * Math.pow(1 + inf, k - 1) * dm; pE += (k === 1 ? prem * aq : 0) * db + pk * er * dm; surv *= 1 - lap; }
  const ra = pC * raRatio, net = pP - (pC + pE + ra), csm0 = Math.max(0, net), loss = Math.max(0, -net), sch = []; let run = csm0, left = n17Sum(cu);
  cu.forEach((u, i) => { const op = run, acc = op * lr, rel = (op + acc) * (left > 0 ? u / left : 1), cl = Math.max(0, op + acc - rel); sch.push({y: i + 1, cu: u, op, acc, rel, cl}); run = cl; left -= u; });
  return {pP, pC, pE, ra, net, csm0, loss, onerous: net < 0, lr, sch, y1: sch[0] || {acc: 0, rel: 0, cl: 0}};
}
/* one full valuation at a set of assumptions */
function n17Value(D, A) {
  const n = D.ays.length; if (n < 3) throw new Error('At least 3 accident years are needed.');
  const R = n17Reserve(D), C = n17Cash(D, R, A.bfW, A.inflBps, A.lapse), C0 = n17Cash(D, R, A.bfW, 0, 0), H = C.cf.length;
  const base = n17Rates(D, H, 0), shock = n17Rates(D, H, A.discBps), P = n17Pv(C.cf, shock), Pb = n17Pv(C.cf, base), P0 = n17Pv(C0.cf, base);
  const cv = n17Sum(R.ibnr) > 0 ? R.seTot / n17Sum(R.ibnr) : 0, RA = n17Ra(P.pv, cv, A.raConf), RA0 = n17Ra(P0.pv, cv, A.raConf), bel = P.pv, ra = RA.ln;
  const prem = D.coverPrem ?? D.ep[n - 1], elr = D.elr[n - 1] ?? 0.6, CS = n17Csm(D, A.discBps, A.inflBps, A.lapse, bel > 0 ? ra / bel : 0.05, prem, elr);
  /* reinsurance held (or retrocession for a reinsurer): ceded share, reduced for the reinsurer's expected default */
  const q = (D.cede || 0) / 100, npr = (D.pd || 0) / 100 * (D.lgd ?? 100) / 100, cBel = q * bel * (1 - npr), cRa = q * ra;
  const cPrem = q * prem, cComm = cPrem * (D.comm || 0) / 100, riCsm = q * (CS.pC + CS.ra) * (1 - npr) - (cPrem - cComm) * (CS.pP / (prem || 1));
  /* claims paid in the latest calendar year (the last diagonal's increments) */
  let paidYr = 0; for (let i = 0; i < n; i++) { const j = n - 1 - i; paidYr += Math.max(0, D.paid[i][j] - (j > 0 ? D.paid[i][j - 1] : 0)); }
  const out = {R, C, H, rates: shock, df: P.df, bel, dur: P.dur, undisc: n17Sum(C.cf), cv, ra, raN: RA.nm, fcf: bel + ra, csm: CS.y1.cl, CS, total: bel + ra + CS.y1.cl,
    belBase: Pb.pv, belNoShock: P0.pv, raNoShock: RA0.ln, paidYr, ri: {q, npr, bel: cBel, ra: cRa, prem: cPrem, comm: cComm, csm: riCsm, net: bel + ra + CS.y1.cl - cBel - cRa - riCsm}};
  /* roll-forward: only from the opening balances given */
  const O = D.open; if (O && [O.bel, O.ra, O.csm].every(isNum)) { const r1 = base[0];
    const uw = [O.bel * r1, O.ra * r1, CS.y1.acc], disc = bel - Pb.pv, ass = [Pb.pv - P0.pv, ra - RA0.ln], raRel = -O.ra * Math.min(1, C0.cf[0] / (n17Sum(C0.cf) || 1));   /* risk released as the claims expected in the year are settled */
    const nwB = bel - O.bel - ass[0] - uw[0] - disc + paidYr, nwR = ra - O.ra - raRel - uw[1] - ass[1], csmAdj = CS.y1.cl - (O.csm + CS.y1.acc - CS.y1.rel);
    out.roll = [['Opening balance', O.bel, O.ra, O.csm], ['Insurance service expenses: new claims and current service', nwB, nwR, 0], ['Insurance service expenses: changes in assumptions and experience', ass[0], ass[1], csmAdj],
      ['Insurance revenue: release of risk adjustment and CSM', 0, raRel, -CS.y1.rel], ['Insurance finance expense: unwinding of discount', uw[0], uw[1], uw[2]], ['Insurance finance expense: change in discount rates', disc, 0, 0],
      ['Cash flows: claims paid in the year', -paidYr, 0, 0], ['Closing balance', bel, ra, CS.y1.cl]]; }
  return out;
}
function n17Run(D, A) {
  const base = n17Value(D, A), scen = [['Base', {}], ['Claim inflation +100 bp', {inflBps: A.inflBps + 100}], ['Discount curve −100 bp', {discBps: A.discBps - 100}], ['Discount curve +100 bp', {discBps: A.discBps + 100}],
    ['Lapse +5 points', {lapse: A.lapse + 5}], ['Risk adjustment at 90%', {raConf: 0.9}], ['All Bornhuetter-Ferguson', {bfW: 1}], ['All chain ladder', {bfW: 0}]].map(([l, o]) => { const v = l === 'Base' ? base : n17Value(D, {...A, ...o}); return {l, bel: v.bel, ra: v.ra, csm: v.csm, total: v.total, net: v.ri.net}; });
  const S = D.solv || {}; let solv = null;
  if ([S.assets, S.otherLiab].every(isNum)) { const req = n17Sum([S.credit, S.market, S.op]) + (S.insFactor || 0) / 100 * base.fcf + (S.insBase || 0), avail = S.assets - S.otherLiab - (base.ri.net);
    solv = {avail, req, ratio: req > 0 ? avail / req : null, min: S.min || 150}; }
  return {...base, scen, solv, D, A};
}

/* ---------- reading the terminal's CSV working papers, a pasted triangle, or Excel ---------- */
function n17Csv(text) {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).map(l => { const o = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { o.push(cur); cur = ''; } else cur += ch; } o.push(cur); return o.map(x => x.trim()); });
  const blocks = []; let b = []; rows.forEach(r => { if (!r.join('')) { if (b.length) blocks.push(b); b = []; } else b.push(r); }); if (b.length) blocks.push(b);
  const meta = {}, num = s => { const v = parseFloat(String(s ?? '').replace(/[,%]/g, '')); return isFinite(v) ? v : null; }, out = {meta};
  blocks.forEach(B => { const t = B[0].join(' ').toLowerCase();
    if (/actuarial valuation|working papers/.test(t) || (B.length > 1 && B.every(r => r.length <= 3) && !/parameter|metric|line item|accident year/i.test(B[1]?.[0] || ''))) B.forEach(r => { if (r.length >= 2 && r[1] !== '') meta[r[0]] = r[1]; });
    else if (/stress/.test(t)) { out.stress = {}; B.slice(2).forEach(r => { out.stress[r[0]] = num(r[1]); }); }
    else if (/roll.?forward/.test(t)) out.roll = B.slice(2).map(r => ({item: r[0], bel: num(r[1]), ra: num(r[2]), csm: num(r[3]), total: num(r[4])}));
    else if (/accident.year reserving|mack/.test(t)) { const h = B[1].map(x => x.toLowerCase()); out.ay = B.slice(2).map(r => Object.fromEntries(h.map((k, i) => [k, i ? num(r[i]) : +r[i]]))); }
    else if (/triangle|square/.test(t)) out.square = B.slice(2).map(r => ({ay: +r[0], v: r.slice(1).map(num)}));
    else if (/summary/.test(t)) { out.summary = {}; B.slice(2).forEach(r => { out.summary[r[0]] = {scen: num(r[1]), base: num(r[2])}; }); } });
  return out;
}
/* the terminal's file → this model's inputs: the actual triangle is the upper-left part of its projected square */
function n17FromCsv(P, kind) {
  if (!P.square?.length) throw new Error('This CSV has no development triangle.');
  const n = P.square.length, ays = P.square.map(r => r.ay), paid = P.square.map((r, i) => r.v.slice(0, n).map((v, j) => j < n - i ? v : null));
  const ay = new Map((P.ay || []).map(r => [r['accident year'], r])), ep = ays.map(y => ay.get(y)?.['earned premium'] ?? null), caseRes = ays.map(y => ay.get(y)?.['case reserves'] ?? null);
  const cdf = ays.map(y => ay.get(y)?.cdf), elr = ays.map((y, i) => { const bf = ay.get(y)?.['bf ibnr']; return isNum(bf) && ep[i] > 0 && cdf[i] > 1.0005 ? bf / (ep[i] * (1 - 1 / cdf[i])) : null; });
  const ok = elr.filter(isNum), avg = ok.length ? ok.reduce((s, x) => s + x, 0) / ok.length : 0.6, st = P.stress || {}, cur = String(P.meta.Currency || '');
  const life = /life|health/i.test(P.meta['Line of Business'] || ''), op = (P.roll || []).find(r => /^opening/i.test(r.item));
  const D = n17Blank(kind || (life ? 'life' : 'nonlife')); Object.assign(D, {ays, ep, elr: elr.map(x => isNum(x) ? +x.toFixed(4) : +avg.toFixed(4)), paid, caseRes, currency: cur || 'NPR', unit: /million/i.test(cur) ? 1e6 : /thousand|'000/i.test(cur) ? 1e3 : /crore/i.test(cur) ? 1e7 : 1,
    lineName: P.meta['Line of Business'] || D.lineName, valDate: P.meta['Valuation Date'] || '', model: P.meta['Measurement Model'] || D.model, open: op ? {bel: op.bel, ra: op.ra, csm: op.csm} : null, reported: P.summary || null, source: 'CSV working papers'});
  /* a file from the terminal itself (PSAK 117 / OJK, rupiah): use its own curve and line assumptions, so its figures can be reproduced and checked */
  if (/IDR|PSAK|OJK/i.test(cur + ' ' + Object.values(P.meta).join(' '))) { D.curve = {tenors: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], rates: [6.15, 6.28, 6.4, 6.52, 6.65, 6.76, 6.85, 6.93, 7.0, 7.05], ilp: 0.35};
    Object.assign(D, life ? {cover: 6, exp: 11, acq: 9.5, lapse: 8.5} : {cover: 5, exp: 14.5, acq: 12, lapse: 6}); D.cede = 0; D.terminal = true; }
  const A = {bfW: (st['BF Credibility Weight (%)'] ?? 30) / 100, inflBps: st['Claim Inflation Shock (bps)'] ?? 0, discBps: st['SBN Discount Curve Shift (bps)'] ?? st['Discount Curve Shift (bps)'] ?? 0, lapse: st['Lapse Rate Shock (% pts)'] ?? 0, raConf: (st['RA Confidence Level (%)'] ?? 75) / 100};
  return {D, A, note: (D.terminal ? 'Indonesian (SBN) curve and the terminal\'s line assumptions are used so its figures can be checked; replace them with Nepali ones for a Nepali insurer. ' : '') + (/IDR|USD|INR/i.test(cur) ? `Figures are in ${cur}: the model runs, but they are not linked to the share value until the currency is Nepalese rupees.` : '')};
}
/* pasted from Excel: Accident year, Earned premium, [Loss ratio], Dev 1, Dev 2, ... (cumulative paid) */
function n17FromPaste(text, kind) {
  const L = text.trim().split(/\r?\n/).map(l => l.split(/\t|,|;/).map(x => x.trim())).filter(r => r.length > 2), num = s => { const v = parseFloat(String(s ?? '').replace(/[,%]/g, '')); return isFinite(v) ? v : null; };
  const head = /[a-z]/i.test(L[0]?.[0] || '') ? L.shift().map(x => x.toLowerCase()) : null, rows = L.filter(r => /^\d{4}(\/\d{2})?$/.test(r[0]));
  if (rows.length < 3) throw new Error('Paste at least 3 accident-year rows: year, earned premium, (loss ratio), then cumulative paid by development year.');
  const hasLr = head ? head.some(h => /loss ratio|elr/.test(h)) : false, off = hasLr ? 3 : 2, n = rows.length;
  const D = n17Blank(kind); Object.assign(D, {ays: rows.map(r => r[0]), ep: rows.map(r => num(r[1])), elr: rows.map(r => { const v = hasLr ? num(r[2]) : null; return isNum(v) ? (v > 1.5 ? v / 100 : v) : 0.6; }),
    paid: rows.map((r, i) => Array.from({length: n}, (_, j) => j < n - i ? num(r[off + j]) : null)), source: 'pasted triangle'});
  return D;
}
function n17Blank(kind) { const L = N17_LINE[kind] || N17_LINE.nonlife;
  return {kind, lineName: L.name, model: L.model, cover: L.cover, exp: L.exp, acq: L.acq, lapse: L.lapse, currency: 'NPR', unit: 1e6, ays: [], ep: [], elr: [], paid: [], caseRes: [], curve: JSON.parse(JSON.stringify(N17_CURVE)),
    cede: kind === 'reins' ? 10 : 30, pd: 0.5, lgd: 50, comm: kind === 'reins' ? 5 : 20, open: null, solv: {min: 150}, reported: null}; }

/* ---------- the card inside the detailed model ---------- */
function n17Card(host, sym, kind, done) {
  if (!host) return; const D = N17.d[sym] || (N17.d[sym] = {D: n17Blank(kind), A: {bfW: 0.3, inflBps: 0, discBps: 0, lapse: 0, raConf: 0.75}});
  const d = D.D, A = D.A, iv = (k, l, v, h = '') => `<div class="f"><label title="${esc(h)}">${l}</label><input data-n17="${k}" value="${isNum(v) ? +(+v).toFixed(6) : esc(v ?? '')}"></div>`;
  const tri = d.ays.length ? ['Accident year\tEarned premium\tLoss ratio\t' + d.ays.map((_, j) => 'Dev ' + (j + 1)).join('\t'), ...d.ays.map((y, i) => [y, d.ep[i] ?? '', d.elr[i] ?? '', ...d.paid[i].map(v => isNum(v) ? v : '')].join('\t'))].join('\n') : '';
  host.innerHTML = `<div class="card wide"><div class="chead"><div><h2>NFRS 17 actuarial valuation${kind === 'reins' ? ' (reinsurance accepted and retrocession)' : kind === 'life' ? ' (life and health protection)' : ' (non-life)'}</h2>
    <p class="sub">Liability for incurred claims by chain ladder, Mack and Bornhuetter-Ferguson; best estimate discounted on the government bond curve; risk adjustment; contractual service margin of the latest cohort; ${kind === 'reins' ? 'retrocession' : 'reinsurance held'}; roll-forward, stress tests and solvency. Method after the open-source IFRS 17 actuarial audit terminal, adapted to NFRS 17 and Nepal.</p></div>
    <div class="ctrls"><label class="btn small ghost" for="n17File">Load CSV / Excel<input id="n17File" type="file" data-lib="own" accept=".csv,.xlsx,.xls" hidden></label><button class="btn small ghost" id="n17Xls">Excel ⤓</button><button class="btn small ghost" id="n17Csv">CSV ⤓</button></div></div>
    <div class="msg" id="n17Msg">${d.source ? 'Data: ' + esc(d.source) + (d.valDate ? ' · valuation date ' + esc(d.valDate) : '') + ' · ' + esc(d.currency) : 'Load the actuarial CSV (the terminal\'s working-paper layout) or Excel, or paste the cumulative paid triangle below.'}</div>
    <details class="panel" ${d.ays.length ? '' : 'open'}><summary>Claims triangle (cumulative paid)</summary><div><p class="sub">Paste from Excel: accident year, earned premium, a-priori loss ratio, then cumulative paid for development years 1, 2, 3 … (one row per accident year, oldest first). Units below.</p>
      <textarea id="n17Tri" rows="7" style="width:100%;font-family:var(--mono,monospace);font-size:12px">${esc(tri)}</textarea><div class="actions"><button class="btn small" id="n17Use">Use this triangle</button></div></div></details>
    <h3>Assumptions</h3><div class="form" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
      <div class="f"><label>Units of the figures</label><select data-n17="unit">${N17_UNITS.map(([v, l]) => `<option value="${v}" ${+v === d.unit ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      ${iv('currency', 'Currency', d.currency)}${iv('bfW', 'BF credibility weight %', A.bfW * 100, '0 = chain ladder only, 100 = Bornhuetter-Ferguson only')}${iv('inflBps', 'Claim inflation shock (bp a year)', A.inflBps)}${iv('discBps', 'Discount curve shift (bp)', A.discBps)}${iv('lapse', 'Lapse shock (points)', A.lapse)}${iv('raConf', 'Risk adjustment confidence %', A.raConf * 100)}
      ${iv('cover', 'Coverage period of a cohort (years)', d.cover)}${iv('exp', 'Maintenance expense % of premium', d.exp)}${iv('acq', 'Acquisition cost % of premium', d.acq)}${iv('lapseB', 'Base lapse % a year', d.lapse)}
      ${iv('cede', (kind === 'reins' ? 'Retroceded' : 'Ceded to reinsurers') + ' %', d.cede)}${iv('comm', 'Reinsurance commission % of ceded premium', d.comm)}${iv('pd', 'Reinsurer default probability %', d.pd)}${iv('lgd', 'Loss given default %', d.lgd)}</div>
    <details class="panel"><summary>Discount curve: government bond spot rates % (1-10 years) + illiquidity premium</summary><div><p class="sub">Pre-filled with the 1-year NRB bond cut-off (about 2.6%, Mangsir 2083) for every tenor. Enter development-bond yields for 2-10 years from NRB / PDMO auction results for a proper curve.</p>
      <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(90px,1fr))">${d.curve.rates.map((r, i) => `<div class="f"><label>${d.curve.tenors[i]}Y</label><input data-n17c="${i}" value="${r}"></div>`).join('')}<div class="f"><label>Illiquidity premium %</label><input data-n17="ilp" value="${d.curve.ilp}"></div></div></div></details>
    <details class="panel"><summary>Opening balances (last year's closing) for the roll-forward</summary><div><div class="form" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">${iv('oBel', 'Opening BEL', d.open?.bel)}${iv('oRa', 'Opening risk adjustment', d.open?.ra)}${iv('oCsm', 'Opening CSM', d.open?.csm)}</div></div></details>
    <details class="panel"><summary>Solvency check (Nepal Insurance Authority)</summary><div><p class="sub">Available capital = admitted assets − other liabilities − the NFRS 17 liability net of reinsurance. Required capital = credit + market + operational risk + insurance risk (a base plus a factor on the fulfilment cash flows). Same units as above.</p>
      <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">${iv('sAssets', 'Admitted assets', d.solv?.assets)}${iv('sOther', 'Other liabilities', d.solv?.otherLiab)}${iv('sCredit', 'Credit risk capital', d.solv?.credit)}${iv('sMarket', 'Market risk capital', d.solv?.market)}${iv('sOp', 'Operational risk capital', d.solv?.op)}${iv('sInsB', 'Insurance risk base', d.solv?.insBase)}${iv('sInsF', 'Insurance risk factor % of FCF', d.solv?.insFactor ?? 12)}${iv('sMin', 'Minimum solvency ratio %', d.solv?.min ?? 150)}</div></div></details>
    <div class="actions"><button class="btn primary" id="n17Go">Run NFRS 17 valuation</button></div></div><div id="n17Out" style="display:grid;gap:18px"></div>`;
  const read = () => { const g = k => { const el = host.querySelector(`[data-n17="${k}"]`); if (!el) return null; const v = parseFloat(String(el.value).replace(/,/g, '')); return isFinite(v) ? v : null; };
    d.unit = +host.querySelector('[data-n17="unit"]').value; d.currency = host.querySelector('[data-n17="currency"]').value.trim() || 'NPR';
    A.bfW = Math.min(1, Math.max(0, (g('bfW') ?? 30) / 100)); A.inflBps = g('inflBps') ?? 0; A.discBps = g('discBps') ?? 0; A.lapse = g('lapse') ?? 0; A.raConf = Math.min(0.995, Math.max(0.5, (g('raConf') ?? 75) / 100));
    ['cover', 'exp', 'acq', 'cede', 'comm', 'pd', 'lgd'].forEach(k => { const v = g(k); if (isNum(v)) d[k] = v; }); d.lapse = g('lapseB') ?? d.lapse;
    host.querySelectorAll('[data-n17c]').forEach(el => { const v = parseFloat(el.value); if (isFinite(v)) d.curve.rates[+el.dataset.n17c] = v; }); d.curve.ilp = g('ilp') ?? d.curve.ilp;
    d.open = [g('oBel'), g('oRa'), g('oCsm')].every(isNum) ? {bel: g('oBel'), ra: g('oRa'), csm: g('oCsm')} : null;
    d.solv = {assets: g('sAssets'), otherLiab: g('sOther'), credit: g('sCredit'), market: g('sMarket'), op: g('sOp'), insBase: g('sInsB'), insFactor: g('sInsF'), min: g('sMin') ?? 150}; };
  const go = () => { read(); try { if (!d.ays.length) throw new Error('Load a CSV / Excel file or paste a claims triangle first.'); if (d.ep.some(x => !isNum(x))) throw new Error('Every accident year needs its earned premium.');
      N17.r[sym] = n17Run(d, A); n17Draw(sym); if (done) done(N17.r[sym]); } catch (e) { console.error(e); msg('#n17Msg', e.message, 'err'); } };
  $('#n17Go').onclick = go;
  $('#n17Use').onclick = () => { try { const nd = n17FromPaste($('#n17Tri').value, kind); Object.assign(d, {ays: nd.ays, ep: nd.ep, elr: nd.elr, paid: nd.paid, caseRes: [], source: nd.source, reported: null}); n17Card(host, sym, kind, done); msg('#n17Msg', `Triangle read: ${nd.ays.length} accident years.`, 'ok'); } catch (e) { msg('#n17Msg', e.message, 'err'); } };
  $('#n17File').onchange = async e => { const f = e.target.files[0]; if (!f) return; e.target.value = '';
    try { let r; if (/\.csv$/i.test(f.name)) { const txt = await f.text(), P = n17Csv(txt); if (P.square) r = n17FromCsv(P, kind); else { r = {D: Object.assign(n17Blank(kind), n17FromPaste(txt, kind)), A}; } }
      else { const sh = await parseFileBuffer(f.name, await f.arrayBuffer()), aoa = sh[0]?.aoa || [], txt = aoa.map(row => (row || []).join('\t')).join('\n'); r = {D: Object.assign(n17Blank(kind), n17FromPaste(txt, kind)), A}; }
      if (!r.D.terminal && d.curve.rates.some(x => x !== 2.6)) r.D.curve = d.curve; N17.d[sym] = {D: Object.assign(r.D, {kind}), A: r.A}; n17Card(host, sym, kind, done); msg('#n17Msg', `${f.name}: ${r.D.ays.length} accident years read.${r.note ? ' ' + r.note : ''}`, r.note ? 'warn' : 'ok'); $('#n17Go').click(); }
    catch (er) { msg('#n17Msg', er.message, 'err'); } };
  $('#n17Xls').onclick = () => n17Export(sym, 'xlsx'); $('#n17Csv').onclick = () => n17Export(sym, 'csv');
  if (N17.r[sym]) n17Draw(sym);
}
function n17Draw(sym) {
  const V = N17.r[sym], host = $('#n17Out'); if (!V || !host) return; const D = V.D, t = T(), u = D.currency + (/million|crore|thousand|'000/i.test(D.currency) ? '' : D.unit === 1e6 ? ' mn' : D.unit === 1e3 ? " '000" : D.unit === 1e7 ? ' crore' : ''), f0 = x => isNum(x) ? fmt(x, 0) : '–', f2 = x => isNum(x) ? fmt(x, 2) : '–', R = V.R, rep = D.reported;
  const repV = k => { if (!rep) return null; const e = Object.entries(rep).find(([n]) => n.toLowerCase().includes(k)); return e ? e[1].scen ?? e[1].base : null; };
  host.innerHTML = `<div class="card wide"><h2>NFRS 17 result${D.valDate ? ', ' + esc(D.valDate) : ''} (${esc(u)})</h2><div class="kpis" id="n17K"></div>
    ${svTbl(['Measure', 'Gross', D.kind === 'reins' ? 'Retroceded' : 'Reinsurance held', 'Net', ...(rep ? ['In the file'] : [])], [
      ['Best estimate liability (BEL)', f0(V.bel), f0(V.ri.bel), f0(V.bel - V.ri.bel), ...(rep ? [f0(repV('best estimate'))] : [])], [`Risk adjustment (${fmt(V.A.raConf * 100, 0)}%, log-normal)`, f0(V.ra), f0(V.ri.ra), f0(V.ra - V.ri.ra), ...(rep ? [f0(repV('risk adjustment'))] : [])],
      ['Fulfilment cash flows', f0(V.fcf), f0(V.ri.bel + V.ri.ra), f0(V.fcf - V.ri.bel - V.ri.ra), ...(rep ? [f0(repV('fulfillment'))] : [])], ['Contractual service margin (year-1 close)', f0(V.csm), f0(V.ri.csm), f0(V.csm - V.ri.csm), ...(rep ? [f0(repV('csm'))] : [])],
      ['<b>Total NFRS 17 liability</b>', '<b>' + f0(V.total) + '</b>', f0(V.ri.bel + V.ri.ra + V.ri.csm), '<b>' + f0(V.ri.net) + '</b>', ...(rep ? ['<b>' + f0(repV('total')) + '</b>'] : [])]])}
    ${rep ? `<p class="sub">“In the file” is what the CSV reported; the other columns are recomputed here from its triangle and assumptions${Math.abs((repV('total') || 0) - V.total) / (V.total || 1) > 0.02 ? '. <b>They differ by more than 2%</b>: the file\'s CSM / roll-forward may use inputs not in the CSV (premium cohort, expense and lapse assumptions, discount curve).' : ', and they agree within 2%.'}</p>` : ''}
    <p class="sub">Undiscounted future claims ${f0(V.undisc)} · discounting ${f0(V.bel - V.undisc)} · BEL duration ${f2(V.dur)} years · Mack standard error ${f0(R.seTot)} (CV ${f2(V.cv * 100)}%) · normal-approximation RA ${f0(V.raN)} · cohort ${V.CS.onerous ? '<span class="neg">onerous: loss component ' + f0(V.CS.loss) + '</span>' : 'profitable: initial CSM ' + f0(V.CS.csm0)} · reinsurer non-performance ${f2(V.ri.npr * 100)}% of ceded BEL.</p>
    <div class="grid2"><div><h3>Future claim payments and present value</h3><div class="cv"><canvas id="n17C1"></canvas></div></div><div><h3>CSM release (coverage units)</h3><div class="cv"><canvas id="n17C2"></canvas></div></div>
      <div><h3>Stress tests: total liability</h3><div class="cv"><canvas id="n17C3"></canvas></div></div><div><h3>Ultimate claims by accident year</h3><div class="cv"><canvas id="n17C4"></canvas></div></div></div>
    <h3>Roll-forward</h3>${V.roll ? svTbl(['Line item', 'BEL', 'Risk adjustment', 'CSM', 'Total'], V.roll.map(r => [esc(r[0]), f0(r[1]), f0(r[2]), f0(r[3]), f0(r[1] + r[2] + r[3])])) : '<p class="sub">Enter last year\'s closing BEL, risk adjustment and CSM (Opening balances) to see the movement analysis. Nothing is assumed when they are missing.</p>'}
    <h3>Stress tests</h3>${svTbl(['Scenario', 'BEL', 'RA', 'CSM', 'Total gross', 'Change', 'Total net'], V.scen.map(s => [esc(s.l), f0(s.bel), f0(s.ra), f0(s.csm), f0(s.total), s.l === 'Base' ? '–' : (s.total >= V.total ? '+' : '') + f0(s.total - V.total) + ' (' + f2((s.total / V.total - 1) * 100) + '%)', f0(s.net)]))}
    ${V.solv ? `<h3>Solvency</h3>${svTbl(['Item', 'Value'], [['Available capital', f0(V.solv.avail)], ['Required capital', f0(V.solv.req)], ['Solvency ratio', V.solv.ratio == null ? '–' : `<b class="${V.solv.ratio * 100 >= V.solv.min ? 'pos' : 'neg'}">${f2(V.solv.ratio * 100)}%</b> (minimum ${f0(V.solv.min)}%)`]])}` : ''}
    <details class="panel"><summary>Reserving by accident year (chain ladder, Bornhuetter-Ferguson, Mack)</summary><div>${svTbl(['Accident year', 'Earned premium', 'Loss ratio', 'Paid to date', 'Case reserves', 'CDF', 'CL IBNR', 'BF IBNR', 'Blended IBNR', 'Shocked ultimate', 'Mack SE'],
      D.ays.map((y, i) => [esc(String(y)), f0(D.ep[i]), f2((D.elr[i] || 0) * 100) + '%', f0(R.paid[i]), f0(R.caseR[i]), fmt(R.ayCdf[i], 5), f0(R.ibnr[i]), f0(V.C.bf[i]), f0(V.C.bl[i]), f0(V.C.adj[i][D.ays.length - 1]), f0(R.se[i])]), 'scroll')}
      <p class="sub">Link ratios: ${R.f.map(x => fmt(x, 4)).join(' · ')}</p></div></details>
    <details class="panel"><summary>Cash-flow schedule and discount factors</summary><div>${svTbl(['Years ahead', 'Discount rate', 'Discount factor', 'Claims paid (undiscounted)', 'Present value'], V.C.cf.map((c, i) => [i + 1, f2(V.rates[i] * 100) + '%', fmt(V.df[i], 5), f0(c), f0(c * V.df[i])]))}</div></details>
    <details class="panel"><summary>CSM amortisation schedule</summary><div>${svTbl(['Year', 'Coverage units', 'Opening', 'Interest (locked-in ' + f2(V.CS.lr * 100) + '%)', 'Release', 'Closing'], V.CS.sch.map(s => [s.y, fmt(s.cu, 4), f0(s.op), f0(s.acc), f0(s.rel), f0(s.cl)]))}</div></details>
    <p class="sub">Assumption-based actuarial estimate for analysis; the appointed actuary's NFRS 17 valuation in the annual report is the authority. For with-profit endowment books the full GMM / VFA needs policy-level projections, which a claims triangle cannot give.</p></div>`;
  kpis('#n17K', [{k: 'Total NFRS 17 liability (net)', v: f0(V.ri.net), chip: u}, {k: 'BEL', v: f0(V.bel), chip: 'duration ' + f2(V.dur) + ' y'}, {k: 'Risk adjustment', v: f0(V.ra), chip: f2(V.ra / (V.bel || 1) * 100) + '% of BEL'}, {k: 'CSM', v: f0(V.csm), dir: V.CS.onerous ? 'dn' : 'up', chip: V.CS.onerous ? 'onerous' : 'profitable cohort'}, ...(V.solv?.ratio != null ? [{k: 'Solvency ratio', v: f2(V.solv.ratio * 100) + '%', dir: V.solv.ratio * 100 >= V.solv.min ? 'up' : 'dn'}] : [])]);
  mk('n17C1', {type: 'bar', data: {labels: V.C.cf.map((_, i) => 'Y' + (i + 1)), datasets: [bar('Undiscounted', V.C.cf, t.s[2]), line('Present value', V.C.cf.map((c, i) => c * V.df[i]), t.s[0], {type: 'line'})]}, options: {plugins: {tooltip: tip('', 0)}, scales: {x: {grid: {display: false}}}}});
  mk('n17C2', {type: 'bar', data: {labels: V.CS.sch.map(s => 'Y' + s.y), datasets: [bar('Release', V.CS.sch.map(s => s.rel), t.s[1]), line('Closing CSM', V.CS.sch.map(s => s.cl), t.s[0], {type: 'line'})]}, options: {plugins: {tooltip: tip('', 0)}, scales: {x: {grid: {display: false}}}}});
  mk('n17C3', {type: 'bar', data: {labels: V.scen.map(s => s.l), datasets: [bar('Total liability', V.scen.map(s => s.total), V.scen.map(s => s.total > V.total * 1.0005 ? t.crit : s.total < V.total * 0.9995 ? t.good : t.ink3))]}, options: {indexAxis: 'y', plugins: {legend: {display: false}, tooltip: tip('', 0, true)}, scales: {y: {grid: {display: false}}}}});
  mk('n17C4', {type: 'bar', data: {labels: D.ays.map(String), datasets: [bar('Paid to date', R.paid, t.s[0], {stack: 'u'}), bar('Outstanding (blended, shocked)', D.ays.map((_, i) => V.C.adj[i][D.ays.length - 1] - R.paid[i]), t.s[3], {stack: 'u'})]}, options: {plugins: {tooltip: tip('', 0)}, scales: {x: {stacked: true, grid: {display: false}}, y: {stacked: true}}}});
}
/* exports: the same CSV layout as the terminal (so files go back and forth), and Excel */
function n17Export(sym, kind) {
  const V = N17.r[sym]; if (!V) return toast('Run the valuation first.'); const D = V.D, A = V.A, R = V.R, r2 = x => isNum(x) ? Math.round(x * 100) / 100 : '';
  const S = [['NFRS 17 (IFRS 17) Actuarial Valuation Working Papers'], ['Company', sym || ''], ['Line of Business', D.lineName], ['Measurement Model', D.model], ['Valuation Date', D.valDate || new Date().toISOString().slice(0, 10)], ['Currency', D.currency + (D.unit === 1e6 ? ' Millions' : D.unit === 1e3 ? " '000" : D.unit === 1e7 ? ' Crore' : '')],
    ...(V.solv?.ratio != null ? [['Solvency Ratio (%)', r2(V.solv.ratio * 100)], ['Compliance Status', V.solv.ratio * 100 >= V.solv.min ? 'COMPLIANT' : 'BELOW MINIMUM']] : []), [],
    ['Stress-Test Assumptions'], ['Parameter', 'Scenario Value', 'Baseline Value'], ['BF Credibility Weight (%)', r2(A.bfW * 100) + '%', r2(A.bfW * 100) + '%'], ['Claim Inflation Shock (bps)', A.inflBps, 0], ['Discount Curve Shift (bps)', A.discBps, 0], ['Lapse Rate Shock (% pts)', A.lapse, 0], ['RA Confidence Level (%)', r2(A.raConf * 100) + '%', r2(A.raConf * 100) + '%'], [],
    ...(V.roll ? [['IFRS 17 Liability Roll-Forward Disclosure Matrix'], ['Line Item', 'BEL', 'Risk Adjustment', 'CSM', 'Total Liability'], ...V.roll.map(x => [x[0], r2(x[1]), r2(x[2]), r2(x[3]), r2(x[1] + x[2] + x[3])]), []] : []),
    ['Accident-Year Reserving & Mack (1993) Diagnostics'], ['Accident Year', 'Earned Premium', 'Paid to Date', 'Case Reserves', 'CDF', 'CL IBNR', 'BF IBNR', 'Shocked IBNR', 'Shocked Ultimate', 'Mack SE'],
    ...D.ays.map((y, i) => [y, r2(D.ep[i]), r2(R.paid[i]), r2(R.caseR[i] ?? 0), Math.round(R.ayCdf[i] * 1e5) / 1e5, r2(R.ibnr[i]), r2(V.C.bf[i]), r2(V.C.adj[i][D.ays.length - 1] - R.paid[i]), r2(V.C.adj[i][D.ays.length - 1]), r2(R.se[i])]), [],
    ['Projected Loss Development Triangle - Full Square'], ['Accident Year', ...D.ays.map((_, j) => 'Dev ' + (j + 1))], ...D.ays.map((y, i) => [y, ...V.C.adj[i].map(r2)]), [],
    ['Executive Valuation Summary'], ['Metric', 'Gross', 'Net of reinsurance'], ['Best Estimate Liabilities (BEL)', r2(V.bel), r2(V.bel - V.ri.bel)], ['Risk Adjustment (RA)', r2(V.ra), r2(V.ra - V.ri.ra)], ['Fulfillment Cash Flows (FCF)', r2(V.fcf), r2(V.fcf - V.ri.bel - V.ri.ra)], ['Closing CSM (Year 1)', r2(V.csm), r2(V.csm - V.ri.csm)], ['Total IFRS 17 Liability', r2(V.total), r2(V.ri.net)],
    [], ['Stress Tests'], ['Scenario', 'BEL', 'RA', 'CSM', 'Total gross', 'Total net'], ...V.scen.map(s => [s.l, r2(s.bel), r2(s.ra), r2(s.csm), r2(s.total), r2(s.net)])];
  const name = `NFRS17_Valuation_${sym || 'insurer'}_${D.valDate || new Date().toISOString().slice(0, 10)}`;
  if (kind === 'csv') download(name + '.csv', '﻿' + S.map(r => r.map(c => /[",\n]/.test(String(c)) ? '"' + String(c).replace(/"/g, '""') + '"' : c).join(',')).join('\r\n'), 'text/csv');
  else { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(S), 'Working papers'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Years ahead', 'Rate', 'Discount factor', 'Cash flow', 'PV'], ...V.C.cf.map((c, i) => [i + 1, V.rates[i], V.df[i], c, c * V.df[i]])]), 'Cash flows');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Year', 'Coverage units', 'Opening', 'Interest', 'Release', 'Closing'], ...V.CS.sch.map(s => [s.y, s.cu, s.op, s.acc, s.rel, s.cl])]), 'CSM schedule'); XLSX.writeFile(wb, name + '.xlsx'); }
}
/* what the share valuation takes from it, in rupees (only when the figures are in Nepalese rupees) */
function n17Link(sym, tax) {
  const V = N17.r[sym]; if (!V || !/^(NPR|RS|NRS|RUPEES?)$/i.test(String(V.D.currency).trim())) return null; const U = V.D.unit || 1, tx = (tax ?? 30) / 100;
  return {csmNet: (V.csm - V.ri.csm) * U, csmAfterTax: (V.csm - V.ri.csm) * U * (1 - tx), raAfterTax: (V.ra - V.ri.ra) * U * (1 - tx), liabNet: V.ri.net * U, fcfNet: (V.fcf - V.ri.bel - V.ri.ra) * U, solv: V.solv?.ratio, onerous: V.CS.onerous, lossAfterTax: V.CS.loss * U * (1 - tx)};
}
