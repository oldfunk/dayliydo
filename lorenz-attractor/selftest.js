// 无头自检：从 index.html 抽取 MODEL 块并执行，验证方程、RK4、Lyapunov 谱、
// Kaplan-Yorke 维数、QR、分家时间等。用法：node selftest.js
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

const testBody = `
(function () {
  'use strict';
  let pass = 0, fail = 0;
  function ok(cond, name, detail) {
    if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
    else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
  }
  function close(a, b, tol, name) {
    ok(Math.abs(a - b) <= tol, name, a.toFixed(6) + ' vs ' + b.toFixed(6));
  }
  function maxAbs(v) { return Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])); }
  function dist(a, b) { return Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]); }
  function integrate(p, s, T, dt) {
    const n = Math.round(T / dt);
    let x = s.slice();
    for (let i = 0; i < n; i++) x = lorenzRK4(x, dt, p);
    return x;
  }
  function firstPassage(eps, T, dt) {
    const p = { sigma: 10, rho: 28, beta: 8 / 3 };
    let A = [1, 1, 20], B = [1 + eps, 1, 20];
    let t = 0;
    while (t < T) {
      const h = Math.min(dt, T - t);
      A = lorenzRK4(A, h, p); B = lorenzRK4(B, h, p); t += h;
      const d = Math.hypot(A[0]-B[0], A[1]-B[1], A[2]-B[2]);
      if (d >= 1) return t;
    }
    return null;
  }
  function runWith(delta, tau, T) {
    const l = createLyapunov({ sigma: 10, rho: 28, beta: 8 / 3 }, { tau: tau, delta: delta });
    const n = Math.round(T / 0.004);
    for (let i = 0; i < n; i++) l.step(0.004);
    return l.spectrum();
  }

  const p = { sigma: 10, rho: 28, beta: 8 / 3 };
  const s0 = [1, 1, 20];

  // 1. 固定点
  const fxs = lorenzFixedPoints(p);
  ok(fxs.length === 3, 'rho=28 时有 3 个固定点', String(fxs.length));
  close(fxs[1][0], Math.sqrt(8 / 3 * 27), 1e-12, 'C+ 的 x');
  close(fxs[1][1], Math.sqrt(8 / 3 * 27), 1e-12, 'C+ 的 y');
  close(fxs[1][2], 27, 1e-12, 'C+ 的 z');
  close(fxs[2][0], -Math.sqrt(8 / 3 * 27), 1e-12, 'C- 的 x');
  ok(maxAbs(lorenzDeriv(fxs[1], p)) < 1e-9, 'C+ 处导数为零', maxAbs(lorenzDeriv(fxs[1], p)).toExponential(2));
  ok(lorenzFixedPoints({ sigma: 10, rho: 1, beta: 8 / 3 }).length === 1, 'rho=1 只有原点');
  ok(lorenzFixedPoints({ sigma: 10, rho: 0.5, beta: 8 / 3 }).length === 1, 'rho<1 只有原点');

  // 2. RK4 收敛阶
  const ref = integrate(p, s0, 1, 0.00015625);
  const coarse = integrate(p, s0, 1, 0.02);
  const fine = integrate(p, s0, 1, 0.0025);
  const errC = dist(coarse, ref), errF = dist(fine, ref);
  ok(errC > 0 && errF > 0 && errC / errF > 20, 'RK4 约四阶（粗/细误差比 > 20）', errC.toExponential(2) + ' / ' + errF.toExponential(2));

  // 3. 有界性 + 双叶 + rho<1
  let b = s0.slice(), maxAbsV = 0, minZ = Infinity;
  for (let i = 0; i < 30000; i++) { b = lorenzRK4(b, 0.004, p); maxAbsV = Math.max(maxAbsV, Math.abs(b[0]), Math.abs(b[1])); minZ = Math.min(minZ, b[2]); }
  ok(maxAbsV < 40 && minZ > -1 && minZ < 60, '轨道有界（|x|,|y|<40，0<z<60）', 'max=' + maxAbsV.toFixed(2) + ' minZ=' + minZ.toFixed(2));
  let s = s0.slice(), right = 0, left = 0;
  for (let i = 0; i < 60000; i++) { s = lorenzRK4(s, 0.004, p); if (s[0] > 1) right++; else if (s[0] < -1) left++; }
  ok(right > 5000 && left > 5000, '访问两个叶', 'right=' + right + ' left=' + left);
  let pLow = { sigma: 10, rho: 0.5, beta: 8 / 3 }, c = [1, 1, 20];
  for (let i = 0; i < 30000; i++) c = lorenzRK4(c, 0.004, pLow);
  ok(Math.hypot(c[0], c[1], c[2]) < 1e-2, 'rho=0.5 收敛到原点', Math.hypot(c[0], c[1], c[2]).toExponential(2));

  // 4. 谱 T=300
  const lz = createLyapunov(p, { tau: 0.5, delta: 1e-8 });
  for (let i = 0; i < Math.round(300 / 0.004); i++) lz.step(0.004);
  const lam = lz.spectrum();
  const D = kaplanYorke(lam);
  console.log('  --- T=300 实测: λ=' + lam.map(v => v.toFixed(6)).join(' ') + ' D=' + D.toFixed(6) + ' ---');
  ok(lam[0] > 0.88 && lam[0] < 0.93, 'λ1 ≈ 0.9056', lam[0].toFixed(6));
  ok(lam[1] > -0.05 && lam[1] < 0.05, 'λ2 ≈ 0（平移方向）', lam[1].toFixed(6));
  ok(lam[2] > -14.8 && lam[2] < -14.3, 'λ3 ≈ -14.5723', lam[2].toFixed(6));
  ok(D > 2.05 && D < 2.08, 'D ≈ 2.0622（Kaplan-Yorke）', D.toFixed(6));

  // 5. T=400：指数和（T=300 还有有限时间偏差 0.022）
  const lz400 = createLyapunov(p, { tau: 0.5, delta: 1e-8 });
  for (let i = 0; i < Math.round(400 / 0.004); i++) lz400.step(0.004);
  const lam400 = lz400.spectrum();
  const D400 = kaplanYorke(lam400);
  const sum400 = lam400[0] + lam400[1] + lam400[2];
  console.log('  --- T=400 实测: λ=' + lam400.map(v => v.toFixed(6)).join(' ') + ' D=' + D400.toFixed(6) + ' 和=' + sum400.toFixed(6) + ' ---');
  ok(Math.abs(lam400[0] - 0.9056) < 0.02, 'T=400 λ1 在 0.02 内', lam400[0].toFixed(6));
  ok(D400 > 2.055 && D400 < 2.075, 'T=400 D 在 2.055–2.075', D400.toFixed(6));
  ok(Math.abs(sum400 + 13.6667) < 0.01, '指数和 = 散度 -13.6667（T=400）', sum400.toFixed(6));

  // 6. 不同初值 T=300
  const ics = [[5, 5, 20], [-5, 5, 20], [10, -5, 30]];
  let icOk = true, icTxt = [];
  for (const ic of ics) {
    const lz2 = createLyapunov(p, { tau: 0.5, delta: 1e-8 });
    lz2.reset(ic);
    for (let i = 0; i < Math.round(300 / 0.004); i++) lz2.step(0.004);
    const l2 = lz2.spectrum();
    icTxt.push(ic.join(',') + '→' + l2[0].toFixed(4));
    if (l2[0] < 0.88 || l2[0] > 0.94) icOk = false;
  }
  ok(icOk, '三个不同初值 λ1 都在 0.88–0.94（T=300 有限时间波动）', icTxt.join(' '));

  // 7. delta / tau 稳定性
  const d1 = runWith(1e-6, 0.5, 200), d2 = runWith(1e-10, 0.5, 200);
  ok(Math.abs(d1[0] - d2[0]) < 0.01, 'δ=1e-6 与 1e-10 的 λ1 差 < 0.01', d1[0].toFixed(6) + ' / ' + d2[0].toFixed(6));
  const t1 = runWith(1e-8, 0.25, 200), t2 = runWith(1e-8, 0.5, 200);
  ok(Math.abs(t1[2] - t2[2]) < 0.02, 'τ=0.25 与 0.5 的 λ3 差 < 0.02', t1[2].toFixed(6) + ' / ' + t2[2].toFixed(6));

  // 7b. 逆向检查：rho=0.5（稳定原点）应 λ1<0，而非 ≈0.9
  {
    const pLow2 = { sigma: 10, rho: 0.5, beta: 8 / 3 };
    const lzLow = createLyapunov(pLow2, { tau: 0.5, delta: 1e-8 });
    for (let i = 0; i < Math.round(200 / 0.004); i++) lzLow.step(0.004);
    const low = lzLow.spectrum();
    const sumLow = low[0] + low[1] + low[2];
    console.log('  --- rho=0.5 实测: λ=' + low.map(v => v.toFixed(6)).join(' ') + ' 和=' + sumLow.toFixed(6) + ' ---');
    ok(low[0] > -0.8 && low[0] < -0.2, '逆向检查：非混沌区 rho=0.5 的 λ1 应为负（≈−0.475）', low[0].toFixed(6));
    ok(Math.abs(sumLow + 13.6667) < 0.06, '逆向检查：指数和仍 = 散度 -13.6667（T=200 有限时间）', sumLow.toFixed(6));
  }

  // 8. 确定性
  const a1 = runWith(1e-8, 0.5, 100), a2 = runWith(1e-8, 0.5, 100);
  ok(a1.every((v, i) => Math.abs(v - a2[i]) < 1e-12), '同一初值/参数逐位重复');

  // 9. 输入不被修改
  const pp = { sigma: 10, rho: 28, beta: 8 / 3 }, ss = [1, 1, 20];
  const lz3 = createLyapunov(pp, { tau: 0.5, delta: 1e-8 });
  lz3.reset(ss);
  for (let i = 0; i < Math.round(50 / 0.004); i++) lz3.step(0.004);
  ok(ss[0] === 1 && ss[1] === 1 && ss[2] === 20, '不修改输入状态');
  ok(pp.sigma === 10 && pp.rho === 28 && pp.beta === 8 / 3, '不修改输入参数');

  // 10. t=0 谱
  const lz0 = createLyapunov(p, { tau: 0.5, delta: 1e-8 });
  ok(lz0.spectrum().every(v => v === 0), 't=0 谱为 0（无除零）');

  // 11. Kaplan-Yorke 已知值与边界
  close(kaplanYorke([0.9056, 0, -14.5723]), 2.06214, 1e-4, 'KY([0.9056,0,-14.5723]) = 2.06214');
  close(kaplanYorke([1, 1, 1]), 3, 1e-12, 'KY 全正 = 3');
  close(kaplanYorke([0.5, -1, -2]), 1.5, 1e-12, 'KY([0.5,-1,-2]) = 1.5');
  close(kaplanYorke([0.2, 0.1, -0.5]), 2.6, 1e-12, 'KY([0.2,0.1,-0.5]) = 2.6');
  close(kaplanYorke([-1, -2, -3]), 0, 1e-12, 'KY 全负 = 0');

  // 12. QR：正交 + 还原（非对称矩阵，能暴露行列式约定错误）
  const V = [[1, 0, 5], [2, 1, 6], [3, 4, 0]];
  const qr = qrColumns(V);
  let orthErr = 0, reconErr = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += qr.Q[k][i] * qr.Q[k][j];
    orthErr = Math.max(orthErr, Math.abs(s - (i === j ? 1 : 0)));
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += qr.Q[i][k] * qr.R[k][j];
    reconErr = Math.max(reconErr, Math.abs(s - V[j][i]));
  }
  ok(orthErr < 1e-12, 'QR 列正交（误差 < 1e-12）', orthErr.toExponential(2));
  ok(reconErr < 1e-12, 'QR 还原 V=Q R（误差 < 1e-12）', reconErr.toExponential(2));

  // 13. 分家时间（无需 QR）
  const fp4 = firstPassage(1e-4, 60, 0.004);
  const fp6 = firstPassage(1e-6, 60, 0.004);
  const fp8 = firstPassage(1e-8, 60, 0.004);
  console.log('  --- 首次 δ≥1: eps=1e-4 -> ' + fp4.toFixed(3) + ', 1e-6 -> ' + fp6.toFixed(3) + ', 1e-8 -> ' + fp8.toFixed(3) + ' ---');
  ok(fp4 > 7.5 && fp4 < 10, 'eps=1e-4 首次分家 7.5–10', fp4.toFixed(3));
  ok(fp6 > 12 && fp6 < 15, 'eps=1e-6 首次分家 12–15', fp6.toFixed(3));
  ok(fp8 > 16.5 && fp8 < 19.5, 'eps=1e-8 首次分家 16.5–19.5', fp8.toFixed(3));

  // 14. 分家后有界
  {
    const p2 = { sigma: 10, rho: 28, beta: 8 / 3 };
    let A = [1, 1, 20], B = [1 + 1e-8, 1, 20], t = 0;
    while (t < 100) {
      const h = 0.004;
      A = lorenzRK4(A, h, p2); B = lorenzRK4(B, h, p2); t += h;
    }
    const d = Math.hypot(A[0]-B[0], A[1]-B[1], A[2]-B[2]);
    ok(d > 0.01 && d < 100, 't=100 分家后仍有界且不回到 ε', d.toFixed(3));
  }

  console.log('');
  console.log('通过 ' + pass + ' / 失败 ' + fail);
  if (fail > 0) process.exit(1);
})()
`;

const sandbox = { console, process, Math, isFinite, isNaN, Infinity, NaN, parseFloat, parseInt, Number, String, Array, Object };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
try {
  vm.runInContext(modelSrc + '\n;' + testBody, sandbox, { filename: 'lorenz-model-test.js' });
} catch (e) {
  console.error('自检执行异常：', e && e.stack ? e.stack.split('\n').slice(0, 5).join(' | ') : e);
  process.exit(1);
}