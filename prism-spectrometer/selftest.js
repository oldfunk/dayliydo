// 无头自检：从 index.html 抽取 MODEL 块并执行，验证斯涅尔逐面折射、
// 最小偏向解析式、扫描一致性、n 反算、几何路径与 D、TIR 护栏、Cauchy 色散。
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

const testBody = `
(function () {
  'use strict';
  let pass = 0, fail = 0;
  function ok(cond, name, detail) {
    if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
    else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
  }
  function close(a, b, tol, name) {
    ok(Math.abs(a - b) <= tol, name, a.toFixed(10) + ' vs ' + b.toFixed(10));
  }
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;

  // 1. 已知最小偏向：A=60, n=1.5 -> D_min ≈ 37.18°
  {
    const d = minDeviation(60, 1.5);
    close(d.Ddeg, 37.1808, 0.01, 'A=60,n=1.5: D_min≈37.18°');
    close(d.i1deg, 48.5904, 0.01, 'A=60,n=1.5: i_min≈48.59°');
    ok(d.D > 0 && d.D < Math.PI / 3, 'D_min 在合理区间');
  }
  // 2. 从 D_min 反算 n 还原输入
  {
    let worst = 0, checked = 0;
    for (const A of [30, 40, 50, 60, 70, 75])
      for (const n of [1.5, 1.55, 1.6, 1.65, 1.7, 1.8]) {
        const d = minDeviation(A, n);
        if (!d.valid) continue;
        const n2 = nFromMinDeviation(A, d.D);
        worst = Math.max(worst, Math.abs(n2 - n));
        checked++;
      }
    ok(checked === 32 && worst < 1e-12, '32 个有效组合 n 反算误差 < 1e-12', 'checked=' + checked + ' worst ' + worst.toExponential(2));
    ok(minDeviation(75, 1.8).valid === false && !isFinite(minDeviation(75, 1.8).Ddeg), 'A=75,n=1.8 无最小偏向（asin 越界）→ valid=false，不返回 NaN 伪值');
  }
  // 3. 最小偏向处 i1=i2、r1=r2=A/2、D 达最小
  {
    const A = 60, n = 1.5, d = minDeviation(A, n);
    const p = prismAngles(d.i1deg, A, n);
    ok(p !== null, '最小点入射可求解');
    close(p.r1 * R2D, A / 2, 1e-12, '最小点 r1 = A/2');
    close(p.r2 * R2D, A / 2, 1e-12, '最小点 r2 = A/2');
    close(p.i1 * R2D, p.i2 * R2D, 1e-12, '最小点 i1 = i2');
    close(p.D * R2D, d.Ddeg, 1e-12, '最小点 D = D_min');
  }
  // 4. 扫描与解析一致（两种步长）
  {
    for (const [A, n] of [[60, 1.5], [45, 1.6], [75, 1.55], [30, 1.7]]) {
      const d = minDeviation(A, n);
      const s = findMinimum(A, n, 20000);
      ok(s !== null && Math.abs(s.D - d.D) < 1e-9, '扫描 20000 点 = 解析 D_min (A=' + A + ',n=' + n + ')',
        s ? (Math.abs(s.D - d.D).toExponential(2)) : 'null');
      const s2 = findMinimum(A, n, 2000);
      ok(Math.abs(s2.D - d.D) < 1e-7, '扫描 2000 点仍 < 1e-7 rad (A=' + A + ')', Math.abs(s2.D - d.D).toExponential(2));
    }
  }
  // 5. 关于最小点的对称性与单调
  {
    const A = 60, n = 1.5, d = minDeviation(A, n);
    let upOk = true, minOk = true;
    for (const deg of [0.5, 2, 5, 10, 20]) {
      const pL = prismAngles(d.i1deg - deg, A, n);
      const pR = prismAngles(d.i1deg + deg, A, n);
      if (!pL || !pR) { upOk = false; continue; }
      if (!(pL.D > d.D && pR.D > d.D)) upOk = false;
    }
    const scan = findMinimum(A, n, 20000);
    if (!(scan.i1deg > d.i1deg - 0.05 && scan.i1deg < d.i1deg + 0.05)) minOk = false;
    ok(upOk, '偏离最小点两侧 D 都更大（δ=0.5..20）');
    ok(minOk, '扫描最小值落在 i_min ±0.05 内', 'scan=' + (scan ? scan.i1deg.toFixed(4) : 'null') + ' vs ' + d.i1deg.toFixed(4));
  }
  // 6. 几何路径与公式 D 一致，出射点落在右面
  {
    let worst = 0, worstCase = '', badExit = 0, badEntry = 0, count = 0;
    for (const A of [30, 40, 50, 60, 70, 75])
      for (let i = 2; i <= 88; i += 3)
        for (const n of [1.5, 1.55, 1.6, 1.65, 1.7]) {
          const p = prismAngles(i, A, n);
          if (!p) continue; // TIR 不进路径
          const path = rayPath(i, A, n, 0.5);
          if (!path) { badExit++; continue; }
          count++;
          if (!(path.Q.u >= 0 && path.Q.u <= 1)) badExit++;
          const pd = Math.abs(path.Dgeom - p.D);
          if (pd > worst) { worst = pd; worstCase = A + '/' + i + '/' + n; }
          // 入口在左面上（t∈[0,1]）
          const t = path.entryT;
          if (!(t >= 0 && t <= 1)) badEntry++;
        }
    ok(count > 300, '网格路径数量 > 300（非 TIR 情况）', 'count=' + count);
    ok(badExit === 0, '所有非 TIR 路径出射点落在右面 (u∈[0,1])', 'bad=' + badExit);
    ok(badEntry === 0, '入口点 t∈[0,1]');
    ok(worst < 1e-9, '几何偏向与公式 D 最大差 < 1e-9 rad', 'worst ' + worst.toExponential(2) + ' (' + worstCase + ')');
  }
  // 7. entryT 不影响 D（只影响命中点）
  {
    const a = rayPath(48.6, 60, 1.5, 0.5);
    const b = rayPath(48.6, 60, 1.5, 0.35);
    ok(a && b, '两种入口点都可解');
    close(a.Dgeom, b.Dgeom, 1e-12, 'entryT=0.5 vs 0.35 几何 D 相同');
    ok(Math.abs(a.P.y - b.P.y) > 1e-9, '不同入口点确实换了命中位置');
  }
  // 8. TIR 护栏
  {
    ok(prismAngles(89, 75, 1.9) === null, 'A=75,n=1.9,i=89° TIR → null（不返回 NaN）');
    ok(rayPath(89, 75, 1.9, 0.5) === null, 'TIR 时 rayPath 返回 null');
    ok(prismAngles(0, 60, 1.5) === null, 'i1=0、A=60,n=1.5 时 r2=A 超临界 → TIR');
    ok(prismAngles(48.6, 60, 1.5) !== null, '正常情况下不误判 TIR');
  }
  // 9. Cauchy 色散
  {
    const n400 = causticN(400), n700 = causticN(700), n589 = causticN(589);
    ok(n400 > n700, 'n(400) > n(700)（蓝光折射更强）');
    ok(n400 > 1.52 && n400 < 1.55, 'n(400) 合理（1.52–1.55）', n400.toFixed(5));
    ok(n589 > 1.51 && n589 < 1.52, 'n(589) 合理（1.51–1.52）', n589.toFixed(5));
    const dA = prismAngles(48.6, 60, n400).D - prismAngles(48.6, 60, n700).D;
    ok(dA > 0, '同 i₁ 下蓝光偏转 > 红光（色散为正）', (dA * R2D).toFixed(3) + '°');
  }
  // 10. 极限：A→小，D_min 变小；A 大则 D_min 大（固定 n）
  {
    const seq = [30, 40, 50, 60, 70, 75].map((A) => minDeviation(A, 1.5).Ddeg);
    let mono = true;
    for (let i = 1; i < seq.length; i++) if (!(seq[i] > seq[i - 1])) mono = false;
    ok(mono, '固定 n=1.5 时 D_min 随 A 单调增大', seq.map((v) => v.toFixed(2)).join(' '));
  }
  // 11. 确定性与入参不变
  {
    const a = findMinimum(60, 1.5, 5000);
    const b = findMinimum(60, 1.5, 5000);
    ok(a.i1deg === b.i1deg && a.D === b.D, '扫描逐位重复');
    const p = prismAngles(48.6, 60, 1.5);
    ok(p.i1 === 48.6 * D2R && p.A === 60 * D2R, 'prismAngles 不修改入参（值类型）');
  }
  // 12. D 量纲：radians vs degrees 不混用
  {
    const d0 = minDeviation(60, 1.5);
    const p = prismAngles(d0.i1deg, 60, 1.5);
    ok(p.D < 1, 'p.D 是弧度（< 1 rad）', p.D.toFixed(4));
    close(d0.Ddeg, p.D * R2D, 1e-12, 'D_min(deg) = p.D·180/π（在 i_min 处）');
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
  vm.runInContext(modelSrc + '\n;' + testBody, sandbox, { filename: 'prism-model-test.js' });
} catch (e) {
  console.error('自检执行异常：', e && e.stack ? e.stack.split('\n').slice(0, 5).join(' | ') : e);
  process.exit(1);
}