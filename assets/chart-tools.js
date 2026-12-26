/* Nepal Information Hub — chart drawing tools (TradingView-style groups).
   chart.js calls NIHDraw.R[type](c) for every drawing whose type is defined here.
   c = {g, d, P, W, H, col, lw, ln, tx, el, hexA, fmtP, fmtV, li, lgX, pY, yP, bars, UP, DN, ink, panel} */
(function () {
'use strict';
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const FCOL = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86', '#2962ff', '#9c27b0', '#e91e63'];
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const pct = (a, b) => (b / a - 1) * 100;
const sgn = v => v > 0 ? '+' : '';
/* extend the line through a→b to the edges of the pane: dir 1 = forward only, 2 = both ways */
function ext(a, b, W, H, dir) {
  const dx = b[0] - a[0], dy = b[1] - a[1]; if (!dx && !dy) return [a, b];
  const ts = [];
  if (dx) ts.push((0 - a[0]) / dx, (W - a[0]) / dx); if (dy) ts.push((0 - a[1]) / dy, (H - a[1]) / dy);
  const ok = ts.filter(t => { const x = a[0] + dx * t, y = a[1] + dy * t; return x >= -1 && x <= W + 1 && y >= -1 && y <= H + 1; });
  const tMax = Math.max(1, ...ok.filter(t => t > 0)), tMin = Math.min(0, ...ok.filter(t => t < 0));
  return [dir === 2 ? [a[0] + dx * tMin, a[1] + dy * tMin] : a, [a[0] + dx * tMax, a[1] + dy * tMax]];
}
function poly(c, pts, at = {}) { const s = pts.map(p => p.join(',')).join(' '); c.el('polyline', {points: s, fill: 'none', stroke: 'transparent', 'stroke-width': 10, class: 'hit'}, c.g); return c.el('polyline', {points: s, fill: 'none', stroke: c.col, 'stroke-width': c.lw, 'stroke-linejoin': 'round', ...at}, c.g); }
function fillPoly(c, pts, a = 0.12, color) { return c.el('polygon', {points: pts.map(p => p.join(',')).join(' '), fill: c.hexA(color || c.col, a), stroke: 'none'}, c.g); }
function label(c, x, y, s, fill, at = {}) { const w = Math.max(30, s.length * 6.5 + 12); c.el('rect', {x: x - (at.anchor === 'middle' ? w / 2 : at.anchor === 'end' ? w : 0), y: y - 15, width: w, height: 20, rx: 4, fill: fill || c.col, class: 'hitall'}, c.g); return c.tx(x + (at.anchor === 'middle' ? 0 : at.anchor === 'end' ? -6 : 6), y, s, {fill: '#fff', anchor: at.anchor || 'start'}); }
function head(c, a, b, size = 9, color) { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), p1 = [b[0] - size * Math.cos(ang - 0.45), b[1] - size * Math.sin(ang - 0.45)], p2 = [b[0] - size * Math.cos(ang + 0.45), b[1] - size * Math.sin(ang + 0.45)];
  c.el('polygon', {points: `${b[0]},${b[1]} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}`, fill: color || c.col}, c.g); }
function dot(c, p, t, up) { const y = p[1] + (up ? -14 : 20); c.el('circle', {cx: p[0], cy: y - 4, r: 9, fill: c.panel, stroke: c.col, 'stroke-width': 1.2, class: 'hitall'}, c.g); c.tx(p[0], y, t, {anchor: 'middle', bold: true}); }
/* a point is a local high when it sits above both neighbours (screen y smaller) */
const isHigh = (P, k) => { const a = P[k - 1], b = P[k + 1], y = P[k][1]; if (!a && !b) return true; if (!a) return y < b[1]; if (!b) return y < a[1]; return y <= Math.min(a[1], b[1]) || (y < a[1] && y < b[1]); };
function wave(c, labels, fillTri) {
  const P = c.P; poly(c, P); if (fillTri) for (let k = 0; k + 2 < P.length; k += 2) fillPoly(c, [P[k], P[k + 1], P[k + 2]], .1);
  P.forEach((p, k) => { if (labels[k]) dot(c, p, labels[k], isHigh(P, k)); }); }
function ratioLine(c, a, b, txt) { c.ln(a, b, {'stroke-dasharray': '4 4', 'stroke-width': 1}); if (txt) { const m = mid(a, b); label(c, m[0], m[1] + 5, txt, c.hexA(c.col, .85), {anchor: 'middle'}); } }
const rat = (x, y) => y ? Math.abs(x / y).toFixed(3) : '–';
function pitch(c, kind) {
  const [A, B, C] = c.P; if (!C) { c.ln(A, B); return; }
  const M = mid(B, C); let O = A;
  if (kind === 'schiff') O = [A[0], (A[1] + B[1]) / 2];
  else if (kind === 'mschiff') O = mid(A, B);
  else if (kind === 'inside') O = mid(A, C);
  const v = [M[0] - O[0], M[1] - O[1]], far = (p, f) => ext(p, [p[0] + v[0] * f, p[1] + v[1] * f], c.W, c.H, 1)[1];
  if (O !== A) c.ln(A, O, {'stroke-dasharray': '3 3', 'stroke-width': 1});
  c.ln(B, C, {'stroke-width': 1}); const mE = far(O, 1), bE = far(B, 1), cE = far(C, 1);
  fillPoly(c, [B, bE, cE, C], .06); c.ln(O, mE, {stroke: '#f23645'}); c.ln(B, bE); c.ln(C, cE);
  [0.5, -0.5].forEach(f => { const p = [M[0] + (B[0] - M[0]) * (1 + f), M[1] + (B[1] - M[1]) * (1 + f)], q = [M[0] + (C[0] - M[0]) * (1 + f), M[1] + (C[1] - M[1]) * (1 + f)];
    [p, q].forEach(s => c.ln(s, far(s, 1), {'stroke-width': 0.8, 'stroke-dasharray': '2 3'})); }); }

const R = {
  /* ---- lines ---- */
  info(c) { const [a, b] = c.P, p0 = c.d.pts[0].p, p1 = c.d.pts[1].p, n = Math.round(c.li(c.d.pts[1]) - c.li(c.d.pts[0])), ang = Math.atan2(a[1] - b[1], b[0] - a[0]) * 180 / Math.PI;
    c.ln(a, b); const s = `${sgn(p1 - p0)}${c.fmtP(p1 - p0)} (${sgn(p1 - p0)}${pct(p0, p1).toFixed(2)}%) · ${n} bars · ${ang.toFixed(1)}°`; label(c, b[0] + 8, b[1] + 5, s, c.hexA(c.col, .9)); },
  xline(c) { const [a, b] = c.P, e = ext(a, b, c.W, c.H, 2); c.ln(e[0], e[1]); },
  angle(c) { const [a, b] = c.P, ang = Math.atan2(a[1] - b[1], b[0] - a[0]), r = Math.min(60, dist(a, b));
    c.ln(a, b); c.ln(a, [a[0] + Math.max(60, r + 20), a[1]], {'stroke-dasharray': '3 3', 'stroke-width': 1});
    c.el('path', {d: `M${a[0] + r * 0.6},${a[1]} A${r * 0.6},${r * 0.6} 0 0 ${ang > 0 ? 0 : 1} ${a[0] + r * 0.6 * Math.cos(ang)},${a[1] - r * 0.6 * Math.sin(ang)}`, fill: 'none', stroke: c.col}, c.g);
    c.tx(a[0] + r * 0.6 + 8, a[1] - (ang > 0 ? 6 : -14), `${(ang * 180 / Math.PI).toFixed(1)}°`); },
  hray(c) { const [a] = c.P; c.ln(a, [c.W, a[1]]); c.tx(a[0] + 4, a[1] - 4, c.fmtP(c.d.pts[0].p)); },
  cross(c) { const [a] = c.P; c.ln([0, a[1]], [c.W, a[1]]); c.ln([a[0], 0], [a[0], c.H]); label(c, c.W - 4, a[1] + 5, c.fmtP(c.d.pts[0].p), c.col, {anchor: 'end'}); },
  /* ---- channels ---- */
  regch(c) { const i0 = Math.round(Math.min(c.li(c.d.pts[0]), c.li(c.d.pts[1]))), i1 = Math.round(Math.max(c.li(c.d.pts[0]), c.li(c.d.pts[1]))), B = c.bars;
    const a0 = Math.max(0, i0), a1 = Math.min(B.length - 1, i1); if (a1 - a0 < 2) { c.ln(c.P[0], c.P[1]); return; }
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0; for (let i = a0; i <= a1; i++) { const y = B[i].c; n++; sx += i; sy += y; sxx += i * i; sxy += i * y; }
    const k = (n * sxy - sx * sy) / (n * sxx - sx * sx), q = (sy - k * sx) / n; let ss = 0; for (let i = a0; i <= a1; i++) ss += (B[i].c - (k * i + q)) ** 2; const sd = Math.sqrt(ss / (n - 1));
    const pt = (i, off) => [c.lgX(i), c.pY(k * i + q + off)], L = [[-2 * sd, '#2962ff'], [0, '#f23645'], [2 * sd, '#2962ff']];
    const up = [pt(a0, 2 * sd), pt(a1, 2 * sd)], dn = [pt(a0, -2 * sd), pt(a1, -2 * sd)]; if ([...up, ...dn].some(p => p[0] === null || p[1] === null)) return;
    fillPoly(c, [up[0], up[1], dn[1], dn[0]], .07, '#2962ff'); L.forEach(([o, fc]) => c.ln(pt(a0, o), pt(a1, o), {stroke: fc, 'stroke-dasharray': o ? '' : '5 4'}));
    c.tx(up[1][0] + 4, up[1][1], `+2σ`, {fill: '#2962ff'}); c.tx(dn[1][0] + 4, dn[1][1] + 10, `−2σ · slope ${c.fmtP(k)}/bar`, {fill: '#2962ff'}); },
  flatch(c) { const [a, b, x] = c.P; c.ln(a, b); if (!x) return; const y = x[1]; c.ln([a[0], y], [b[0], y]); fillPoly(c, [a, b, [b[0], y], [a[0], y]], .08); },
  disjoint(c) { const [a, b, x] = c.P; c.ln(a, b); if (!x) return; const e = [x[0] + (b[0] - a[0]), x[1] - (b[1] - a[1])]; c.ln(x, e); fillPoly(c, [a, b, e, x], .08); },
  /* ---- pitchforks ---- */
  pitch(c) { pitch(c, 'std'); }, schiff(c) { pitch(c, 'schiff'); }, mschiff(c) { pitch(c, 'mschiff'); }, inpitch(c) { pitch(c, 'inside'); },
  /* ---- fibonacci ---- */
  fibext(c) { const [A, B, C] = c.P; c.ln(A, B, {'stroke-dasharray': '4 4', 'stroke-width': 1}); if (!C) return; c.ln(B, C, {'stroke-dasharray': '4 4', 'stroke-width': 1});
    const pa = c.d.pts[0].p, pb = c.d.pts[1].p, pc = c.d.pts[2].p, x0 = C[0], x1 = Math.max(C[0] + 80, C[0] + Math.abs(B[0] - A[0]));
    [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618].forEach((f, j) => { const pr = pc + (pb - pa) * f, y = c.pY(pr); if (y === null) return; c.ln([x0, y], [x1, y], {stroke: FCOL[(j + 1) % FCOL.length], 'stroke-width': 1}); c.tx(x1 + 4, y + 4, `${f} (${c.fmtP(pr)})`, {fill: FCOL[(j + 1) % FCOL.length]}); }); },
  fibch(c) { const [A, B, C] = c.P; c.ln(A, B); if (!C) return; const t = B[0] !== A[0] ? (C[0] - A[0]) / (B[0] - A[0]) : 0, off = C[1] - (A[1] + (B[1] - A[1]) * t);
    [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618].forEach((f, j) => { const a = [A[0], A[1] + off * f], b = [B[0], B[1] + off * f], e = ext(a, b, c.W, c.H, 1); c.ln(a, e[1], {stroke: FCOL[j % FCOL.length], 'stroke-width': 1}); c.tx(a[0] - 4, a[1] + 4, String(f), {anchor: 'end', fill: FCOL[j % FCOL.length]}); }); },
  fibtz(c) { const i0 = c.li(c.d.pts[0]), u = c.li(c.d.pts[1]) - i0; if (!u) return; let s = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];
    s.forEach((f, j) => { const x = c.lgX(i0 + f * u); if (x === null || x < -2 || x > c.W + 2) return; c.ln([x, 0], [x, c.H], {stroke: FCOL[j % FCOL.length], 'stroke-width': 1}); c.tx(x + 3, c.H - 6, String(f), {fill: FCOL[j % FCOL.length]}); }); },
  fibfan(c) { const [A, B] = c.P, L = [0.25, 0.382, 0.5, 0.618, 0.75];
    c.el('rect', {x: Math.min(A[0], B[0]), y: Math.min(A[1], B[1]), width: Math.abs(B[0] - A[0]), height: Math.abs(B[1] - A[1]), fill: 'none', stroke: c.hexA(c.col, .35), 'stroke-dasharray': '2 3'}, c.g);
    c.ln(A, ext(A, B, c.W, c.H, 1)[1]); L.forEach((f, j) => { const p = [B[0], A[1] + (B[1] - A[1]) * f], q = [A[0] + (B[0] - A[0]) * f, B[1]];
      c.ln(A, ext(A, p, c.W, c.H, 1)[1], {stroke: FCOL[(j + 1) % FCOL.length], 'stroke-width': 1}); c.ln(A, ext(A, q, c.W, c.H, 1)[1], {stroke: FCOL[(j + 1) % FCOL.length], 'stroke-width': 1, 'stroke-dasharray': '4 3'}); c.tx(B[0] + 4, p[1] + 4, String(f), {fill: FCOL[(j + 1) % FCOL.length]}); }); },
  fibtime(c) { const [A, B, C] = c.P; c.ln(A, B, {'stroke-dasharray': '4 4', 'stroke-width': 1}); if (!C) return; c.ln(B, C, {'stroke-dasharray': '4 4', 'stroke-width': 1});
    const u = c.li(c.d.pts[1]) - c.li(c.d.pts[0]), ic = c.li(c.d.pts[2]); [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618, 3].forEach((f, j) => { const x = c.lgX(ic + u * f); if (x === null) return; c.ln([x, 0], [x, c.H], {stroke: FCOL[j % FCOL.length], 'stroke-width': 1}); c.tx(x + 3, 14 + (j % 2) * 12, String(f), {fill: FCOL[j % FCOL.length]}); }); },
  fibcirc(c) { const [A, B] = c.P, C = mid(A, B), r = dist(A, B) / 2; c.ln(A, B, {'stroke-dasharray': '3 3', 'stroke-width': 1});
    [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618].forEach((f, j) => { c.el('circle', {cx: C[0], cy: C[1], r: r * f, fill: 'none', stroke: FCOL[(j + 1) % FCOL.length], 'stroke-width': 1}, c.g); c.tx(C[0] + r * f + 2, C[1] - 2, String(f), {fill: FCOL[(j + 1) % FCOL.length]}); }); },
  fibspiral(c) { const [A, B] = c.P, r0 = dist(A, B), a0 = Math.atan2(B[1] - A[1], B[0] - A[0]), phi = 1.6180339887, pts = [];
    for (let k = -720; k <= 160; k++) { const th = k * Math.PI / 180, r = r0 * Math.pow(phi, th / (Math.PI / 2)); if (r > 4 * Math.max(c.W, c.H)) break; pts.push([A[0] + r * Math.cos(a0 + th), A[1] + r * Math.sin(a0 + th)]); }
    c.ln(A, B, {'stroke-dasharray': '3 3', 'stroke-width': 1}); poly(c, pts); },
  fibarcs(c) { const [A, B] = c.P, r = dist(A, B), up = A[1] > B[1] ? 1 : 0; c.ln(A, B, {'stroke-dasharray': '3 3', 'stroke-width': 1});
    [0.382, 0.5, 0.618, 1].forEach((f, j) => { const rr = r * f; c.el('path', {d: `M${B[0] - rr},${B[1]} A${rr},${rr} 0 0 ${up} ${B[0] + rr},${B[1]}`, fill: 'none', stroke: FCOL[(j + 2) % FCOL.length], 'stroke-width': 1}, c.g); c.tx(B[0] + 3, B[1] + (up ? rr : -rr) + (up ? 12 : -2), String(f), {fill: FCOL[(j + 2) % FCOL.length]}); }); },
  fibwedge(c) { const [A, B, C] = c.P; c.ln(A, B); if (!C) return; const r = dist(A, B), a1 = Math.atan2(B[1] - A[1], B[0] - A[0]), a2 = Math.atan2(C[1] - A[1], C[0] - A[0]); c.ln(A, [A[0] + r * Math.cos(a2), A[1] + r * Math.sin(a2)]);
    let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; const sw = d > 0 ? 1 : 0;
    [0.236, 0.382, 0.5, 0.618, 0.786, 1].forEach((f, j) => { const rr = r * f, p = [A[0] + rr * Math.cos(a1), A[1] + rr * Math.sin(a1)], q = [A[0] + rr * Math.cos(a1 + d), A[1] + rr * Math.sin(a1 + d)];
      c.el('path', {d: `M${p[0]},${p[1]} A${rr},${rr} 0 0 ${sw} ${q[0]},${q[1]}`, fill: 'none', stroke: FCOL[(j + 1) % FCOL.length], 'stroke-width': 1}, c.g); c.tx(p[0] + 3, p[1] - 3, String(f), {fill: FCOL[(j + 1) % FCOL.length]}); }); },
  pitchfan(c) { const [A, B, C] = c.P; if (!C) { c.ln(A, B); return; } c.ln(B, C, {'stroke-width': 1});
    [0, 0.382, 0.5, 0.618, 1].forEach((f, j) => { const p = [B[0] + (C[0] - B[0]) * f, B[1] + (C[1] - B[1]) * f]; c.ln(A, ext(A, p, c.W, c.H, 1)[1], {stroke: f === 0.5 ? '#f23645' : FCOL[(j + 1) % FCOL.length], 'stroke-width': 1}); }); },
  /* ---- gann ---- */
  gbox(c) { const [A, B] = c.P, x0 = Math.min(A[0], B[0]), x1 = Math.max(A[0], B[0]), y0 = Math.min(A[1], B[1]), y1 = Math.max(A[1], B[1]), L = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
    c.el('rect', {x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: c.hexA(c.col, .05), stroke: c.col, class: 'hit'}, c.g);
    L.forEach((f, j) => { const x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f, fc = FCOL[(j + 1) % FCOL.length]; c.ln([x, y0], [x, y1], {stroke: fc, 'stroke-width': 0.8}); c.ln([x0, y], [x1, y], {stroke: fc, 'stroke-width': 0.8}); c.tx(x, y1 + 12, String(f), {anchor: 'middle', fill: fc}); c.tx(x0 - 4, y + 4, String(f), {anchor: 'end', fill: fc}); });
    c.ln([x0, y1], [x1, y0], {'stroke-dasharray': '4 3', 'stroke-width': 1}); c.ln([x0, y0], [x1, y1], {'stroke-dasharray': '4 3', 'stroke-width': 1}); },
  gsq(c, fixed) { const [A, B0] = c.P; let B = B0; if (fixed) { const s = Math.abs(B0[1] - A[1]) || Math.abs(B0[0] - A[0]); B = [A[0] + s * Math.sign(B0[0] - A[0] || 1), A[1] + s * Math.sign(B0[1] - A[1] || 1)]; }
    const x0 = Math.min(A[0], B[0]), x1 = Math.max(A[0], B[0]), y0 = Math.min(A[1], B[1]), y1 = Math.max(A[1], B[1]), w = x1 - x0, h = y1 - y0;
    c.el('rect', {x: x0, y: y0, width: w, height: h, fill: c.hexA(c.col, .05), stroke: c.col, class: 'hit'}, c.g);
    [0.25, 0.5, 0.75].forEach(f => { c.ln([x0 + w * f, y0], [x0 + w * f, y1], {'stroke-width': 0.7}); c.ln([x0, y0 + h * f], [x1, y0 + h * f], {'stroke-width': 0.7}); });
    [[x0, y1], [x1, y0], [x0, y0], [x1, y1]].forEach((o, k) => { const opp = [[x1, y0], [x0, y1], [x1, y1], [x0, y0]][k]; if (k > 1) return; [0.25, 0.5, 0.75, 1].forEach(f => { c.ln(o, [o[0] + (opp[0] - o[0]), o[1] + (opp[1] - o[1]) * f], {'stroke-width': 0.7, stroke: '#ff9800'}); c.ln(o, [o[0] + (opp[0] - o[0]) * f, opp[1]], {'stroke-width': 0.7, stroke: '#089981'}); }); });
    c.el('circle', {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: Math.min(w, h) / 2, fill: 'none', stroke: c.hexA(c.col, .5), 'stroke-width': 0.8}, c.g);
    c.tx(x0, y0 - 4, fixed ? 'Gann square (fixed)' : 'Gann square'); },
  gsqf(c) { R.gsq(c, true); },
  gfan(c) { const [A, B] = c.P, dx = B[0] - A[0] || 1, dy = B[1] - A[1], L = [[1 / 8, '1x8'], [1 / 4, '1x4'], [1 / 3, '1x3'], [1 / 2, '1x2'], [1, '1x1'], [2, '2x1'], [3, '3x1'], [4, '4x1'], [8, '8x1']];
    L.forEach(([r, n], j) => { const p = [A[0] + dx, A[1] + dy * r], e = ext(A, p, c.W, c.H, 1)[1]; c.ln(A, e, {stroke: r === 1 ? '#f23645' : FCOL[(j + 1) % FCOL.length], 'stroke-width': r === 1 ? 1.6 : 1}); c.tx(p[0] + 4, p[1] + 4, n, {fill: FCOL[(j + 1) % FCOL.length]}); }); },
  /* ---- chart patterns ---- */
  xabcd(c, names) { const P = c.P, n = names || ['X', 'A', 'B', 'C', 'D'], pr = c.d.pts.map(x => x.p);
    if (P.length >= 3) fillPoly(c, [P[0], P[1], P[2]], .12); if (P.length >= 5) fillPoly(c, [P[2], P[3], P[4]], .12); poly(c, P);
    if (P.length >= 3) ratioLine(c, P[0], P[2], rat(pr[2] - pr[1], pr[1] - pr[0]));
    if (P.length >= 4) ratioLine(c, P[1], P[3], rat(pr[3] - pr[2], pr[2] - pr[1]));
    if (P.length >= 5) { ratioLine(c, P[2], P[4], rat(pr[4] - pr[3], pr[3] - pr[2])); ratioLine(c, P[0], P[4], rat(pr[4] - pr[1], pr[1] - pr[0])); }
    P.forEach((p, k) => dot(c, p, n[k], isHigh(P, k))); },
  cypher(c) { R.xabcd(c); c.tx(c.P[0][0], c.P[0][1] + 34, 'Cypher', {bold: true}); },
  hs(c) { const P = c.P; poly(c, P); if (P.length >= 3) fillPoly(c, P, .08);
    if (P.length >= 5) { const e = ext(P[2], P[4], c.W, c.H, 2); c.ln(e[0], e[1], {stroke: '#f23645', 'stroke-dasharray': '5 4'}); c.tx(P[4][0] + 6, P[4][1] + 14, 'Neckline', {fill: '#f23645'}); }
    [[1, 'Left shoulder'], [3, 'Head'], [5, 'Right shoulder']].forEach(([k, s]) => { if (P[k]) c.tx(P[k][0], P[k][1] + (isHigh(P, k) ? -10 : 18), s, {anchor: 'middle', bold: true}); }); },
  abcd(c) { const P = c.P, pr = c.d.pts.map(x => x.p); poly(c, P);
    if (P.length >= 3) ratioLine(c, P[0], P[2], rat(pr[2] - pr[1], pr[1] - pr[0])); if (P.length >= 4) ratioLine(c, P[1], P[3], rat(pr[3] - pr[2], pr[2] - pr[1]));
    P.forEach((p, k) => dot(c, p, 'ABCD'[k], isHigh(P, k))); },
  tripat(c) { const P = c.P; poly(c, P); if (P.length >= 3) c.ln(P[0], P[2], {'stroke-dasharray': '4 3'}); if (P.length >= 4) { c.ln(P[1], P[3], {'stroke-dasharray': '4 3'}); fillPoly(c, [P[0], P[1], P[3], P[2]], .1); }
    P.forEach((p, k) => dot(c, p, 'ABCD'[k], isHigh(P, k))); },
  drives(c) { const P = c.P, pr = c.d.pts.map(x => x.p); poly(c, P);
    [[1, 'Drive 1'], [3, 'Drive 2'], [5, 'Drive 3']].forEach(([k, s]) => { if (P[k]) c.tx(P[k][0], P[k][1] + (isHigh(P, k) ? -10 : 18), s, {anchor: 'middle', bold: true}); });
    [[1, 3], [3, 5]].forEach(([i, j]) => { if (P[j]) ratioLine(c, P[i], P[j], rat(pr[j] - pr[j - 1], pr[i] - pr[i - 1])); }); },
  /* ---- elliott ---- */
  ew5(c) { wave(c, ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)']); },
  ewabc(c) { wave(c, ['(0)', '(A)', '(B)', '(C)']); },
  ewtri(c) { wave(c, ['(0)', '(A)', '(B)', '(C)', '(D)', '(E)']); },
  ewwxy(c) { wave(c, ['(0)', '(W)', '(X)', '(Y)']); },
  ewwxyxz(c) { wave(c, ['(0)', '(W)', '(X)', '(Y)', '(X)', '(Z)']); },
  /* ---- cycles ---- */
  cyc(c) { const i0 = c.li(c.d.pts[0]), u = Math.abs(c.li(c.d.pts[1]) - i0); if (u < 0.5) return; for (let k = -60; k <= 120; k++) { const x = c.lgX(i0 + k * u); if (x === null || x < -2 || x > c.W + 2) continue; c.ln([x, 0], [x, c.H], {'stroke-width': k === 0 ? 1.6 : 1, 'stroke-dasharray': k === 0 ? '' : '4 4'}); } },
  tcyc(c) { const [A, B] = c.P, u = Math.abs(B[0] - A[0]); if (u < 3) return; const r = u / 2, h = Math.min(c.H * 0.45, Math.max(20, Math.abs(B[1] - A[1]) || r));
    for (let k = -40; k <= 80; k++) { const x = A[0] + k * u; if (x + u < 0 || x > c.W) continue; c.el('path', {d: `M${x},${A[1]} A${r},${h} 0 0 1 ${x + u},${A[1]}`, fill: c.hexA(c.col, .05), stroke: c.col, 'stroke-width': 1}, c.g); } },
  sine(c) { const [A, B] = c.P, half = B[0] - A[0], my = (A[1] + B[1]) / 2, am = (A[1] - B[1]) / 2; if (Math.abs(half) < 3) return; const pts = []; for (let x = 0; x <= c.W; x += 2) pts.push([x, my + am * Math.cos(Math.PI * (x - A[0]) / half)]); poly(c, pts);
    c.ln(A, B, {'stroke-dasharray': '3 3', 'stroke-width': 1}); },
  /* ---- forecasting extra ---- */
  sector(c) { const [A, B, C] = c.P; c.ln(A, B); if (!C) return; const r = dist(A, B), a1 = Math.atan2(B[1] - A[1], B[0] - A[0]), a2 = Math.atan2(C[1] - A[1], C[0] - A[0]); let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const E = [A[0] + r * Math.cos(a1 + d), A[1] + r * Math.sin(a1 + d)]; c.el('path', {d: `M${A[0]},${A[1]} L${B[0]},${B[1]} A${r},${r} 0 0 ${d > 0 ? 1 : 0} ${E[0]},${E[1]} Z`, fill: c.hexA(c.col, .12), stroke: c.col, 'stroke-width': c.lw, class: 'hit'}, c.g);
    c.tx(A[0] + 8, A[1] - 6, `${Math.abs(d * 180 / Math.PI).toFixed(1)}°`); },
  /* ---- arrows ---- */
  arrowmk(c) { const [a, b] = c.P, L = dist(a, b); if (L < 2) return; const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, nx = -uy, ny = ux, w = Math.max(5, Math.min(14, L / 6)), hl = Math.min(L * 0.45, w * 2.6), bx = b[0] - ux * hl, by = b[1] - uy * hl;
    const P = [[a[0] + nx * w * .45, a[1] + ny * w * .45], [bx + nx * w * .45, by + ny * w * .45], [bx + nx * w * 1.3, by + ny * w * 1.3], b, [bx - nx * w * 1.3, by - ny * w * 1.3], [bx - nx * w * .45, by - ny * w * .45], [a[0] - nx * w * .45, a[1] - ny * w * .45]];
    c.el('polygon', {points: P.map(p => p.join(',')).join(' '), fill: c.col, class: 'hitall'}, c.g); },
  arrow(c) { const [a, b] = c.P; c.ln(a, b); head(c, a, b, 11); },
  arrowup(c) { const [a] = c.P, s = 9; c.el('path', {d: `M${a[0]},${a[1]} l${s},${s * 1.2} h${-s * .55} v${s * 1.4} h${-s * .9} v${-s * 1.4} h${-s * .55} Z`, fill: c.d.color || c.UP, class: 'hitall'}, c.g); if (c.d.text) c.tx(a[0], a[1] + s * 2.6 + 12, c.d.text, {anchor: 'middle', fill: c.d.color || c.UP, bold: true}); },
  arrowdn(c) { const [a] = c.P, s = 9; c.el('path', {d: `M${a[0]},${a[1]} l${s},${-s * 1.2} h${-s * .55} v${-s * 1.4} h${-s * .9} v${s * 1.4} h${-s * .55} Z`, fill: c.d.color || c.DN, class: 'hitall'}, c.g); if (c.d.text) c.tx(a[0], a[1] - s * 2.6 - 6, c.d.text, {anchor: 'middle', fill: c.d.color || c.DN, bold: true}); },
  /* ---- shapes ---- */
  rrect(c) { const [A, B, C] = c.P; c.ln(A, B); if (!C) return; const L = dist(A, B) || 1, nx = -(B[1] - A[1]) / L, ny = (B[0] - A[0]) / L, w = (C[0] - A[0]) * nx + (C[1] - A[1]) * ny;
    const Q = [A, B, [B[0] + nx * w, B[1] + ny * w], [A[0] + nx * w, A[1] + ny * w]]; c.el('polygon', {points: Q.map(p => p.join(',')).join(' '), fill: c.hexA(c.col, .12), stroke: c.col, 'stroke-width': c.lw, class: 'hit'}, c.g); },
  path(c) { const P = c.P; poly(c, P); if (P.length > 1) head(c, P[P.length - 2], P[P.length - 1], 10); },
  polyline(c) { const P = c.P; if (P.length > 2) c.el('polygon', {points: P.map(p => p.join(',')).join(' '), fill: c.hexA(c.col, .12), stroke: c.col, 'stroke-width': c.lw, class: 'hit'}, c.g); else poly(c, P); },
  circle(c) { const [A, B] = c.P; c.el('circle', {cx: A[0], cy: A[1], r: dist(A, B), fill: c.hexA(c.col, .12), stroke: c.col, 'stroke-width': c.lw, class: 'hit'}, c.g); },
  ellipse(c) { const [A, B] = c.P; c.el('ellipse', {cx: (A[0] + B[0]) / 2, cy: (A[1] + B[1]) / 2, rx: Math.abs(B[0] - A[0]) / 2, ry: Math.abs(B[1] - A[1]) / 2, fill: c.hexA(c.col, .12), stroke: c.col, 'stroke-width': c.lw, class: 'hit'}, c.g); },
  triangle(c) { const P = c.P; if (P.length > 2) c.el('polygon', {points: P.map(p => p.join(',')).join(' '), fill: c.hexA(c.col, .12), stroke: c.col, 'stroke-width': c.lw, class: 'hit'}, c.g); else poly(c, P); },
  arc(c) { const [A, B, C] = c.P; if (!C) { c.ln(A, B); return; } const K = [2 * C[0] - (A[0] + B[0]) / 2, 2 * C[1] - (A[1] + B[1]) / 2]; const d = `M${A[0]},${A[1]} Q${K[0]},${K[1]} ${B[0]},${B[1]}`;
    c.el('path', {d, fill: c.hexA(c.col, .1), stroke: 'none'}, c.g); c.el('path', {d, fill: 'none', stroke: 'transparent', 'stroke-width': 10, class: 'hit'}, c.g); c.el('path', {d, fill: 'none', stroke: c.col, 'stroke-width': c.lw}, c.g); },
  curve(c) { const [A, B, C] = c.P; if (!C) { c.ln(A, B); return; } const d = `M${A[0]},${A[1]} Q${C[0]},${C[1]} ${B[0]},${B[1]}`; c.el('path', {d, fill: 'none', stroke: 'transparent', 'stroke-width': 10, class: 'hit'}, c.g); c.el('path', {d, fill: 'none', stroke: c.col, 'stroke-width': c.lw}, c.g); },
  dcurve(c) { const [A, B, C] = c.P; if (!C) { c.ln(A, B); return; } const M = mid(A, B), C2 = [2 * M[0] - C[0], 2 * M[1] - C[1]], d = `M${A[0]},${A[1]} C${C[0]},${C[1]} ${C2[0]},${C2[1]} ${B[0]},${B[1]}`;
    c.el('path', {d, fill: 'none', stroke: 'transparent', 'stroke-width': 10, class: 'hit'}, c.g); c.el('path', {d, fill: 'none', stroke: c.col, 'stroke-width': c.lw}, c.g); },
  /* ---- text & notes ---- */
  note(c) { const [a] = c.P, s = c.d.text || '', lines = s.split(/\s*\/\/\s*|\n/), w = Math.max(60, ...lines.map(x => x.length * 6.8)) + 16, h = lines.length * 16 + 10;
    c.el('rect', {x: a[0], y: a[1], width: w, height: h, rx: 4, fill: c.hexA(c.d.color || '#f5b700', .22), stroke: c.d.color || '#f5b700', class: 'hitall'}, c.g); lines.forEach((t, k) => c.tx(a[0] + 8, a[1] + 18 + k * 16, t, {fill: c.ink})); },
  pnote(c) { const [a, b] = c.P, s = c.fmtP(c.d.pts[0].p); c.ln(a, b, {'stroke-width': 1}); c.el('circle', {cx: a[0], cy: a[1], r: 3.5, fill: c.col}, c.g); label(c, b[0], b[1] + 5, s, c.col, {anchor: b[0] < a[0] ? 'end' : 'start'}); },
  pin(c) { const [a] = c.P; c.el('path', {d: `M${a[0]},${a[1]} C${a[0] - 11},${a[1] - 14} ${a[0] - 9},${a[1] - 26} ${a[0]},${a[1] - 26} C${a[0] + 9},${a[1] - 26} ${a[0] + 11},${a[1] - 14} ${a[0]},${a[1]} Z`, fill: c.col, class: 'hitall'}, c.g); c.el('circle', {cx: a[0], cy: a[1] - 17, r: 3.5, fill: '#fff'}, c.g);
    if (c.d.text) label(c, a[0] + 12, a[1] - 14, c.d.text, c.hexA(c.col, .9)); },
  table(c) { const [a] = c.P, rows = String(c.d.text || 'Cell | Cell').split(/\s*;\s*/).map(r => r.split(/\s*\|\s*/)), nc = Math.max(...rows.map(r => r.length)), cw = Array.from({length: nc}, (_, j) => Math.max(40, ...rows.map(r => (r[j] || '').length * 6.8 + 14))), rh = 20;
    let x = a[0]; const tw = cw.reduce((s, v) => s + v, 0); c.el('rect', {x: a[0], y: a[1], width: tw, height: rows.length * rh, fill: c.panel, stroke: c.col, class: 'hitall'}, c.g);
    rows.forEach((r, i) => { x = a[0]; if (i === 0) c.el('rect', {x: a[0], y: a[1], width: tw, height: rh, fill: c.hexA(c.col, .15)}, c.g); r.forEach((t, j) => { c.tx(x + 7, a[1] + i * rh + 14, t, {fill: c.ink, bold: i === 0}); x += cw[j]; }); if (i) c.ln([a[0], a[1] + i * rh], [a[0] + tw, a[1] + i * rh], {'stroke-width': 0.6}); });
    x = a[0]; cw.slice(0, -1).forEach(w => { x += w; c.ln([x, a[1]], [x, a[1] + rows.length * rh], {'stroke-width': 0.6}); }); },
  callout(c) { const [a, b] = c.P, s = c.d.text || '', w = Math.max(60, s.length * 6.8 + 16), h = 26, bx = b[0] - w / 2, by = b[1] - h / 2, below = a[1] > by + h, ey = below ? by + h : by, cx = Math.max(bx + 10, Math.min(bx + w - 10, a[0]));
    c.el('path', {d: `M${cx - 7},${ey} L${a[0]},${a[1]} L${cx + 7},${ey} Z`, fill: c.hexA(c.col, .9)}, c.g); c.el('rect', {x: bx, y: by, width: w, height: h, rx: 5, fill: c.hexA(c.col, .9), class: 'hitall'}, c.g); c.tx(b[0], b[1] + 4, s, {anchor: 'middle', fill: '#fff'}); },
  comment(c) { const [a] = c.P, s = c.d.text || '', w = Math.max(50, s.length * 6.8 + 16); c.el('path', {d: `M${a[0]},${a[1]} l6,-10 h${w - 6} a6,6 0 0 0 6,-6 v-18 a6,6 0 0 0 -6,-6 h${-w} a6,6 0 0 0 -6,6 v18 a6,6 0 0 0 6,6 Z`, fill: c.panel, stroke: c.col, 'stroke-width': 1.2, class: 'hitall'}, c.g); c.tx(a[0] + 3, a[1] - 21, s, {fill: c.ink}); },
  plabel(c) { const [a] = c.P, s = c.fmtP(c.d.pts[0].p), w = s.length * 7 + 14; c.el('path', {d: `M${a[0]},${a[1]} l8,-11 h${w} v-20 h${-w - 8} v20 h0 Z`, fill: c.col, class: 'hitall'}, c.g); c.tx(a[0] + 6, a[1] - 17, s, {fill: '#fff', bold: true}); },
  signpost(c) { const [a] = c.P, s = c.d.text || 'Signpost', w = s.length * 6.8 + 16, top = Math.max(18, a[1] - 70); c.ln(a, [a[0], top + 22], {'stroke-width': 1.2}); c.el('rect', {x: a[0] - w / 2, y: top, width: w, height: 22, rx: 11, fill: c.col, class: 'hitall'}, c.g); c.tx(a[0], top + 15, s, {anchor: 'middle', fill: '#fff'}); c.el('circle', {cx: a[0], cy: a[1], r: 3, fill: c.col}, c.g); },
  flag(c) { const [a] = c.P; c.ln(a, [a[0], a[1] - 26], {'stroke-width': 1.6}); c.el('path', {d: `M${a[0]},${a[1] - 26} h16 l-4,6 l4,6 h-16 Z`, fill: c.col, class: 'hitall'}, c.g); if (c.d.text) c.tx(a[0] + 20, a[1] - 15, c.d.text, {bold: true}); },
  image(c) { const [a, b] = c.P; if (!c.d.src || !b) return; c.el('image', {href: c.d.src, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]), preserveAspectRatio: 'none', class: 'hitall'}, c.g); }
};

/* toolbar groups: [section title, [[type, icon, label], ...]] */
const GROUPS = {
  lines: [['Lines', [['trend', '╱', 'Trend line'], ['ray', '⟋', 'Ray'], ['info', 'ⓘ', 'Info line'], ['xline', '⤢', 'Extended line'], ['angle', '∠', 'Trend angle'], ['hline', '─', 'Horizontal line'], ['hray', '→', 'Horizontal ray'], ['vline', '│', 'Vertical line'], ['cross', '┼', 'Cross line']]],
    ['Channels', [['channel', '⫽', 'Parallel channel'], ['regch', '≋', 'Regression trend'], ['flatch', '⊐', 'Flat top/bottom'], ['disjoint', '⋎', 'Disjoint channel']]],
    ['Pitchforks', [['pitch', 'Ψ', 'Pitchfork'], ['schiff', 'ψ', 'Schiff pitchfork'], ['mschiff', '⋔', 'Modified Schiff pitchfork'], ['inpitch', '⫛', 'Inside pitchfork']]]],
  fib: [['Fibonacci', [['fib', '≣', 'Fib retracement'], ['fibext', '⩸', 'Trend-based fib extension'], ['fibch', '▤', 'Fib channel'], ['fibtz', '⦀', 'Fib time zone'], ['fibfan', '⟀', 'Fib speed resistance fan'], ['fibtime', '⫴', 'Trend-based fib time'], ['fibcirc', '◎', 'Fib circles'], ['fibspiral', '@', 'Fib spiral'], ['fibarcs', '⌒', 'Fib speed resistance arcs'], ['fibwedge', '◺', 'Fib wedge'], ['pitchfan', '⋌', 'Pitchfan']]],
    ['Gann', [['gbox', '▦', 'Gann box'], ['gsqf', '⊞', 'Gann square fixed'], ['gsq', '⊠', 'Gann square'], ['gfan', '⋰', 'Gann fan']]]],
  pat: [['Chart patterns', [['xabcd', 'Ⓧ', 'XABCD pattern'], ['cypher', 'Ⓒ', 'Cypher pattern'], ['hs', '⩙', 'Head and shoulders'], ['abcd', 'Ⓐ', 'ABCD pattern'], ['tripat', '△', 'Triangle pattern'], ['drives', '⩘', 'Three drives pattern']]],
    ['Elliott waves', [['ew5', '⑤', 'Elliott impulse wave (12345)'], ['ewabc', 'Ⓒ', 'Elliott correction wave (ABC)'], ['ewtri', 'Ⓔ', 'Elliott triangle wave (ABCDE)'], ['ewwxy', 'Ⓨ', 'Elliott double combo wave (WXY)'], ['ewwxyxz', 'Ⓩ', 'Elliott triple combo wave (WXYXZ)']]],
    ['Cycles', [['cyc', '⦙', 'Cyclic lines'], ['tcyc', '⌓', 'Time cycles'], ['sine', '∿', 'Sine line']]]],
  proj: [['Forecasting', [['long', '▲', 'Long position'], ['short', '▼', 'Short position'], ['forecast', '↗', 'Position forecast'], ['bars', '⫶', 'Bars pattern'], ['ghost', '⋰', 'Ghost feed'], ['proj', '◔', 'Projection'], ['sector', '◠', 'Sector']]],
    ['Volume-based', [['avwap', '〰', 'Anchored VWAP'], ['vprofile', '▥', 'Fixed range volume profile'], ['aprofile', '▤', 'Anchored volume profile']]],
    ['Measurers', [['prange', '↕', 'Price range'], ['drange', '↔', 'Date range'], ['measure', '⇲', 'Date and price range']]]],
  shape: [['Arrows', [['arrowmk', '➤', 'Arrow marker'], ['arrow', '↗', 'Arrow'], ['arrowup', '⬆', 'Arrow mark up'], ['arrowdn', '⬇', 'Arrow mark down']]],
    ['Shapes', [['rect', '▭', 'Rectangle'], ['rrect', '◇', 'Rotated rectangle'], ['path', '⤳', 'Path'], ['circle', '○', 'Circle'], ['ellipse', '⬭', 'Ellipse'], ['polyline', '⬠', 'Polyline'], ['triangle', '△', 'Triangle'], ['arc', '◠', 'Arc'], ['curve', '⌒', 'Curve'], ['dcurve', '∽', 'Double curve']]]],
  text: [['Text and notes', [['text', 'T', 'Text'], ['note', '🗒', 'Note'], ['pnote', '$', 'Price note'], ['pin', '📍', 'Pin'], ['table', '▦', 'Table'], ['callout', '💬', 'Callout'], ['comment', '🗨', 'Comment'], ['plabel', '🏷', 'Price label'], ['signpost', '⛳', 'Signpost'], ['flag', '⚑', 'Flag mark']]],
    ['Content', [['image', '🖼', 'Image']]]]
};
/* clicks needed; 0 = any number (double-click or Enter to finish) */
const NEED = {info: 2, xline: 2, angle: 2, hray: 1, cross: 1, regch: 2, flatch: 3, disjoint: 3, pitch: 3, schiff: 3, mschiff: 3, inpitch: 3,
  fibext: 3, fibch: 3, fibtz: 2, fibfan: 2, fibtime: 3, fibcirc: 2, fibspiral: 2, fibarcs: 2, fibwedge: 3, pitchfan: 3, gbox: 2, gsqf: 2, gsq: 2, gfan: 2,
  xabcd: 5, cypher: 5, hs: 7, abcd: 4, tripat: 4, drives: 7, ew5: 6, ewabc: 4, ewtri: 6, ewwxy: 4, ewwxyxz: 6, cyc: 2, tcyc: 2, sine: 2, sector: 3, aprofile: 1,
  arrowmk: 2, arrow: 2, arrowup: 1, arrowdn: 1, rrect: 3, path: 0, circle: 2, ellipse: 2, polyline: 0, triangle: 3, arc: 3, curve: 3, dcurve: 3,
  note: 1, pnote: 2, pin: 1, table: 1, callout: 2, comment: 1, plabel: 1, signpost: 1, flag: 1, image: 1};
/* tools that ask for text after the last click */
const ASK = {note: 'Note text ( // = new line)', pin: 'Pin text (optional)', table: 'Table: cells with | , rows with ;', callout: 'Callout text', comment: 'Comment', signpost: 'Signpost text', flag: 'Flag text (optional)', arrowup: 'Text (optional)', arrowdn: 'Text (optional)'};
const HINT = {info: 'Info line: click start and end', regch: 'Regression trend: click the first and last bar', flatch: 'Flat top/bottom: trend line (2 clicks), then the flat level', disjoint: 'Disjoint channel: one line (2 clicks), then the start of the mirrored line',
  pitch: 'Pitchfork: click A (pivot), then B and C', schiff: 'Schiff pitchfork: click A, B, C', mschiff: 'Modified Schiff: click A, B, C', inpitch: 'Inside pitchfork: click A, B, C',
  fibext: 'Trend-based extension: click A, B (the move), then C (the pullback)', fibch: 'Fib channel: base line (2 clicks), then the channel width', fibtz: 'Fib time zone: click the start bar and one unit later', fibtime: 'Trend-based fib time: click A, B, then C',
  fibwedge: 'Fib wedge: apex, then the two edges', pitchfan: 'Pitchfan: pivot, then B and C', gfan: 'Gann fan: pivot, then the 1×1 angle point', xabcd: 'XABCD: click X, A, B, C, D', cypher: 'Cypher: click X, A, B, C, D', hs: 'Head and shoulders: 7 clicks — start, left shoulder, neck, head, neck, right shoulder, end',
  abcd: 'ABCD: click A, B, C, D', tripat: 'Triangle pattern: click 4 swing points', drives: 'Three drives: 7 swing points', ew5: 'Impulse: click 0, 1, 2, 3, 4, 5', ewabc: 'Correction: click 0, A, B, C', ewtri: 'Triangle wave: click 0, A, B, C, D, E', ewwxy: 'WXY: click 0, W, X, Y', ewwxyxz: 'WXYXZ: click 0, W, X, Y, X, Z',
  cyc: 'Cyclic lines: click two bars one cycle apart', tcyc: 'Time cycles: click two bars one cycle apart', sine: 'Sine line: click a trough, then the next peak', sector: 'Sector: centre, then the two edges', aprofile: 'Anchored volume profile: click the anchor bar (runs to the last bar)',
  path: 'Path: click each point; double-click or Enter to finish', polyline: 'Polyline: click each corner; double-click or Enter to finish', rrect: 'Rotated rectangle: one side (2 clicks), then the width', arc: 'Arc: two ends, then the top of the arc', curve: 'Curve: two ends, then the control point', dcurve: 'Double curve: two ends, then the control point',
  pnote: 'Price note: click the price, then where the label goes', callout: 'Callout: click the point, then where the box goes', image: 'Image: click where the image goes, then pick a file'};
window.NIHDraw = {R, GROUPS, NEED, ASK, HINT};
})();
