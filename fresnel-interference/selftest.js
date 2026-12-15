// 无头自检：从 index.html 抽取 MODEL 块并执行，验证菲涅耳直接求和、远场解析、
// 两者收敛、缺级条件、峰位核对与边界参数。
// 用法：node selftest.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
if (html.indexOf('/* MODEL-BEGIN */') < 0 || html.indexOf('/* MODEL-END */') < 0) {
  console.error('未找到 MODEL 标记');
  process.exit(1);
}
const modelSrc = html.split('/* MODEL-BEGIN */')[1].split('/* MODEL-END */')[0];
const modelVm = { Math, Float64Array, Uint8Array, isFinite };
vm.createContext(modelVm);
vm.runInContext(modelSrc, modelVm);

const M = modelVm;
const close = (a, b, tol, name, extra) => {
  const ok = Math.abs(a - b) <= tol;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
  if (!ok) process.exitCode = 1;
};
const ok = (cond, name, extra) => {
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
  if (!cond) process.exitCode = 1;
};

let pass = 0, fail = 0;
const t0 = Date.now();

function grid(us, a, d, N, lambda, L) {
  return M.fresnelIntensity(us, a, d, N, lambda, L);
}
function mkgrid(uMax, n) {
  const us = new Float64Array(n);
  for (let i = 0; i < n; i++) us[i] = -uMax + 2 * uMax * i / (n - 1);
  return us;
}
const A = 100e-6, D = 400e-6, LAM = 550e-9, L = 0.60;
const um = (x) => x * 1e6;
const US_MID = mkgrid(2.6 * LAM * L / A, 1200);

console.log('1. 孔掩模与离散化权重');
{
  ok(M.slitMask(0, A, D, 3) === true, '缝中心 0 处为透射');
  ok(M.slitMask(D - 100e-6, A, D, 3) === false, '两缝间中点为阻挡（d>a）');
  ok(M.slitMask(-D + 100e-6, A, D, 3) === false, '左侧第二缝外为阻挡');
  ok(M.slitMask(0, 400e-6, 400e-6, 1) === true, 'N=1 时中心缝透射');

  const ap = M.apertureWeights(A, D, 3, 24);
  close(ap.total, 3 * A, 1e-18, '总权重 = N·a（梯形盒子积分精确）', ap.total.toExponential(3) + ' vs ' + (3 * A).toExponential(3));
  ok(ap.xs.length === 3 * 25, '采样点数 = N·(per+1)', String(ap.xs.length));
  ok(Math.abs(ap.xs[0] - (-(3 - 1) / 2 * D - A / 2)) < 1e-18, '最左点在最外缝左缘');
  ok(Math.abs(ap.xs[ap.xs.length - 1] - ((3 - 1) / 2 * D + A / 2)) < 1e-18, '最右点在最外缝右缘');
  // 权重关于中心对称
  let sym = 0;
  for (let i = 0; i < ap.xs.length; i++) {
    const j = ap.xs.length - 1 - i;
    sym = Math.max(sym, Math.abs(ap.xs[i] + ap.xs[j]), Math.abs(ap.ws[i] - ap.ws[j]));
  }
  ok(sym < 1e-18, '权重与位置关于光轴对称', 'max diff ' + sym);
  // 单缝权重总和 = a
  let one = 0;
  for (let i = 0; i < 25; i++) one += ap.ws[i];
  close(one, A, 1e-18, '单条缝的权重和 = a');
}

console.log('2. 菲涅耳场：有限、非负、轴对称');
{
  const f = grid(US_MID, A, D, 3, LAM, L);
  let finite = true, neg = false;
  for (const v of f) { if (!isFinite(v)) finite = false; if (v < 0) neg = true; }
  ok(finite, '全部有限（无 NaN/Inf）');
  ok(!neg, '非负');

  const fn = f.slice();
  M.normalize(fn);
  let maxAsym = 0;
  for (let i = 0; i < US_MID.length; i++) {
    const j = US_MID.length - 1 - i;
    maxAsym = Math.max(maxAsym, Math.abs(fn[i] - fn[j]));
  }
  ok(maxAsym < 1e-12, 'N 缝中心对称：I(u)=I(-u)', 'max rel diff ' + maxAsym.toExponential(2));
}

console.log('3. N=1 退化为单缝 sinc²（远场）');
{
  const a = 50e-6, l = LAM, d = 1000e-6, lf = 20;
  const uMax = 0.5 * l * lf / a;   // 只取中央 ~1.5 个包络 lobe，避开尾部的相对误差
  const us = mkgrid(uMax, 1600);
  const f = grid(us, a, d, 1, l, lf);
  const ff = M.fraunhoferIntensity(us, a, d, 1, l, lf);
  // 只在两条都高于峰值 5% 的区域比（零点附近两条都很小，相对差会放大）
  M.normalize(f); M.normalize(ff);
  let worst = 0;
  for (let i = 0; i < us.length; i++) {
    if (Math.min(f[i], ff[i]) < 0.05) continue;
    worst = Math.max(worst, Math.abs(f[i] - ff[i]));
  }
  ok(worst < 1e-3, '单缝近场在 L=20 m 与解析 sinc² 重合（有效区）', 'max diff ' + worst.toExponential(2));
}

console.log('4. 远场解析：N 缝主极大高度与位置');
{
  const us = mkgrid(12e-3, 3000);
  const ff = M.fraunhoferIntensity(us, A, D, 4, LAM, 2);
  M.normalize(ff);
  const at = (u) => {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < us.length; i++) {
      const dd = Math.abs(us[i] - u);
      if (dd < bd) { bd = dd; bi = i; }
    }
    return ff[bi];
  };
  close(at(0), 1, 1e-9, 'N=4 零级主极大归一化后为 1');
  // d/a=4：m=1 的包络序数 p=0.25 -> sinc²(π*0.25)=0.811；m=2 的 p=0.5 -> 0.405
  const m1 = M.orderU(1, D, LAM, 2);
  close(at(m1), Math.pow(Math.sin(Math.PI * 0.25) / (Math.PI * 0.25), 2), 5e-3,
    'N=4 第一级 = 单缝包络 sinc²(π·0.25)', at(m1).toFixed(4));
  const m2 = M.orderU(2, D, LAM, 2);
  close(at(m2), Math.pow(Math.sin(Math.PI * 0.5) / (Math.PI * 0.5), 2), 5e-3,
    'N=4 第二级 = 包络 sinc²(π·0.5)', at(m2).toFixed(4));
  ok(at(m2) < at(m1), '包络递减：第二级低于第一级', at(m2).toFixed(4) + ' < ' + at(m1).toFixed(4));
}

console.log('5. 缺级条件：m·a/d 为整数');
{
  const o2 = M.orders(2 * A, LAM, A, 12); // d/a=2
  ok(o2.some(o => o.m === 2 && o.missing), 'd=2a 时第 2 级缺级');
  ok(!o2.some(o => o.m === 1 && o.missing), 'd=2a 时第 1 级不缺级');

  const o3 = M.orders(3 * A, LAM, A, 12); // d/a=3
  ok(o3.some(o => o.m === 3 && o.missing), 'd=3a 时第 3 级缺级');

  const o23 = M.orders(1.5 * A, LAM, A, 12); // d/a=3/2 -> m=3, p=2
  ok(o23.some(o => o.m === 3 && o.missing), 'd/a=3/2 时第 3 级（p=2）缺级');
  ok(!o23.some(o => o.m === 2 && o.missing), 'd/a=3/2 时第 2 级不缺级');

  const oNon = M.orders(350e-6, LAM, 100e-6, 12); // a/d=2/7
  ok(oNon.some(o => o.m === 7 && o.missing), 'a/d=2/7 时第 7 级缺级（p=2）');
  ok(!oNon.some(o => o.m === 3 && o.missing), 'a/d=2/7 时第 3 级不缺级');

  ok(M.orderU(1, D, LAM, 2) !== null, 'orderU 在 mλ/d<1 时返回值');
  ok(M.orderU(1000, D, LAM, 2) === null, 'mλ/d≥1 时 orderU 返回 null');
  const oCap = M.orders(D, LAM, A, 12);
  ok(oCap.length === Math.min(12, Math.floor(D / LAM)), 'orders 数量 = min(maxM, floor(d/λ))', String(oCap.length));
}

console.log('6. 缺级的数值确认（远场解析在零点处 ≈0）');
{
  const us = mkgrid(16e-3, 4000);
  const ff = M.fraunhoferIntensity(us, A, 2 * A, 3, LAM, 2);
  M.normalize(ff);
  const um2 = M.orderU(2, 2 * A, LAM, 2);
  let i2 = 0, bd2 = Infinity;
  for (let i = 0; i < us.length; i++) { const dd = Math.abs(us[i] - um2); if (dd < bd2) { bd2 = dd; i2 = i; } }
  ok(ff[i2] < 1e-6, 'd=2a 处第 2 级数值强度 < 1e-6（被包络零点压中）', ff[i2].toExponential(2));
  ok(ff[Math.floor(us.length / 2)] > 0.99, '零级仍为 1');
}

console.log('7. 菲涅耳 vs 远场：收敛');
{
  const uMaxFar = 2.6 * LAM * 20 / A;
  const usFar = mkgrid(uMaxFar, 1200);
  const fFar = grid(usFar, A, D, 3, LAM, 20);
  const ffFar = M.fraunhoferIntensity(usFar, A, D, 3, LAM, 20);
  const dFar = M.shapeDiff(fFar, ffFar).diff;
  ok(dFar < 1e-3, 'L=20 m 时形状差 < 1e-3（可视为远场）', 'diff=' + dFar.toExponential(2));

  const uMaxNear = 2.6 * LAM * 0.05 / A;
  const usNear = mkgrid(uMaxNear, 1200);
  const fNear = grid(usNear, A, D, 3, LAM, 0.05);
  const ffNear = M.fraunhoferIntensity(usNear, A, D, 3, LAM, 0.05);
  const dNear = M.shapeDiff(fNear, ffNear).diff;
  ok(dNear > 1e-2, 'L=0.05 m 时形状差 > 1e-2（确实是近场）', 'diff=' + dNear.toExponential(2));

  const ident = grid(US_MID, A, D, 3, LAM, L);
  close(M.shapeDiff(ident, ident).diff, 0, 0, '同一数组形状差为 0');
}

console.log('8. 峰位核对');
{
  const uMax = 2.6 * LAM * 20 / A;
  const us = mkgrid(uMax, 1600);
  const fFar = grid(us, A, D, 3, LAM, 20);
  const ffFar = M.fraunhoferIntensity(us, A, D, 3, LAM, 20);
  const devFar = M.peakMismatch(us, fFar, ffFar, D, LAM, 20, 3);
  const duFar = us[1] - us[0];
  ok(devFar.dev <= 2 * duFar, '远场前 3 级峰位偏移不超过 2 格（网格误差量级）',
    'dev=' + devFar.dev.toExponential(2) + ' m，du=' + duFar.toExponential(2) + ' m，m=' + devFar.m);
  const dFar2 = M.shapeDiff(fFar, ffFar).diff;
  ok(dFar2 < 1e-3, '远场形状差 < 1e-3（per=48 网格）', 'diff=' + dFar2.toExponential(2));

  const usNear = mkgrid(2.6 * LAM * 0.05 / A);
  // 近场：同组 L 降到 0.05，形状差必须显著增大（峰位偏移本身在近场可能不单调）
  const devNearShape = M.shapeDiff(
    grid(mkgrid(2.6 * LAM * 0.05 / A, 1200), A, D, 3, LAM, 0.05, 1400),
    M.fraunhoferIntensity(mkgrid(2.6 * LAM * 0.05 / A, 1200), A, D, 3, LAM, 0.05)
  ).diff;
  ok(devNearShape > 10 * dFar2, '近场形状差是远场的 10 倍以上（近场修正真实存在）',
    'near=' + devNearShape.toExponential(2) + ' vs far=' + dFar2.toExponential(2));
  ok(isFinite(devNearShape) && devNearShape > 0, '近场形状差为有限正数');
}

console.log('9. 工具函数');
{
  const us = mkgrid(1e-3, 101);
  const f = grid(us, A, D, 3, LAM, L);
  M.normalize(f);
  close(M.normalize(f), 1, 1e-12, 'normalize 后最大值为 1（第二次调用返回 1）');
  close(M.interp(us, f, 0), f[us.length >> 1], 1e-12, 'interp 中心点取中点值');
  close(M.interp(us, f, -1), f[0], 0, 'interp 左端夹逼');
  close(M.interp(us, f, 1), f[f.length - 1], 0, 'interp 右端夹逼');

  const pk = M.findPeaks(f, 0.5);
  ok(pk.length > 0, 'findPeaks 返回峰（minFrac=0.5）', pk.length + ' 个');
  ok(M.findPeaks(f, 0.999).length <= 1, 'findPeaks 阈值 0.999 最多 1 个');

  close(M.fresnelNumber(A, LAM, 0.6), (A * A) / (LAM * 0.6), 1e-30, '菲涅耳数公式（宽度/λL）');
  const fn = M.fresnelNumbers(A, D, 3, LAM, 0.6);
  close(fn.slit, (A * A) / (LAM * 0.6), 1e-30, 'fresnelNumbers.单缝');
  close(fn.aperture, Math.pow(3 * D, 2) / (LAM * 0.6), 1e-30, 'fresnelNumbers.全光圈');
  ok(M.regimeOf(1e-6) === '远场', 'F<0.1 判远场');
  ok(M.regimeOf(1e-3) === '远场', 'F=1e-3 仍判远场');
  ok(M.regimeOf(0.05) === '远场', 'F=0.05 判远场');
  ok(M.regimeOf(0.5) === '近场/远场过渡', 'F=0.5 判过渡（边界已下调）');
  ok(M.regimeOf(2) === '强近场', 'F>1 判强近场');
  ok(M.regimeOf(100) === '强近场', 'F=100 判强近场');
}

console.log('10. 边界参数不产生 NaN/Inf');
{
  const cases = [
    { a: 400e-6, d: 420e-6, N: 9, lam: 700e-9, L: 0.05 },
    { a: 20e-6, d: 3000e-6, N: 1, lam: 400e-9, L: 20 },
    { a: 100e-6, d: 2 * 100e-6, N: 2, lam: 550e-9, L: 20 },
    { a: 100e-6, d: 3 * 100e-6, N: 5, lam: 550e-9, L: 0.05 }
  ];
  for (const c of cases) {
    const us = mkgrid(2.6 * c.lam * c.L / c.a, 600);
    const f = grid(us, c.a, c.d, c.N, c.lam, c.L);
    const ff = M.fraunhoferIntensity(us, c.a, c.d, c.N, c.lam, c.L);
    let okFin = true;
    for (const v of f) if (!isFinite(v)) okFin = false;
    for (const v of ff) if (!isFinite(v)) okFin = false;
    ok(okFin, '边界 ' + JSON.stringify({ a: um(c.a), d: um(c.d), N: c.N, L: c.L }) + ' 全部有限');
    ok(Math.min(...f) >= 0 && Math.min(...ff) >= 0, '边界 ' + c.N + ' 缝非负');
  }
}

console.log('11. 抽取到的脚本无 ES module / 无外部依赖（文本检查）');
{
  const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  const inline = scripts.filter(s => !/src=/i.test(s[1]));
  ok(inline.length >= 1, '存在内联 script');
  let bad = [];
  for (const s of inline) {
    const src = s[2];
    if (/import\s*\(/.test(src)) bad.push("动态 import()");
    if (/\bimport\s*\{/.test(src)) bad.push('ES module import');
    if (/fetch\s*\(|XMLHttpRequest/.test(src)) bad.push('fetch/XHR');
    if (/eval\s*\(|new Function\s*\(/.test(src)) bad.push('eval/Function');
    if (/document\.write/.test(src)) bad.push('document.write');
  }
  ok(bad.length === 0, '内联脚本无 ES module/fetch/eval/document.write', bad.join('; ') || '无');
  ok(!/\bsrc\s*=\s*["']https?:\/\//i.test(html), '无外部 script/src 链接');
  ok(!/https?:\/\/(cdn|unpkg|jsdelivr|googleapis|cloudflare)\./i.test(html), '无 CDN 域名');
}

console.log('\n结果：' + (process.exitCode ? 'FAIL' : 'PASS') + '，用时 ' + (Date.now() - t0) + ' ms');
if (process.exitCode) process.exit(1);