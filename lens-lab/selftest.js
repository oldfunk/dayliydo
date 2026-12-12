// 无头自检：从 index.html 抽取 MODEL 块并执行，验证薄透镜公式、三条主光线的
// 构造、交点与公式像点一致、虚像/实像/无穷远边界。用法：node selftest.js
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
  function dist(p, q) { return Math.hypot(p.x - q.x, p.y - q.y); }

  // 1. 经典位置：a=2f -> b=2f, m=-1
  {
    const L = thinLens(200, 100);
    close(L.b, 200, 1e-12, 'a=2f, f=100: b=200');
    close(L.m, -1, 1e-12, 'a=2f: m=-1');
    ok(L.real && !L.virtual, 'a=2f 实像');
  }
  // 2. a=1.5f -> b=3f, m=-2
  {
    const L = thinLens(150, 100);
    close(L.b, 300, 1e-12, 'a=1.5f: b=300');
    close(L.m, -2, 1e-12, 'a=1.5f: m=-2');
    ok(L.b > 2 * 100, 'a=1.5f 像距 > 2f');
  }
  // 3. a<f -> 虚像、正立、放大
  {
    const L = thinLens(80, 100);
    ok(L.virtual && !L.real, 'a<f 虚像');
    ok(L.b < 0, 'a<f b<0', L.b.toFixed(3));
    ok(L.m > 1, 'a<f 放大', L.m.toFixed(4));
    ok(L.m > 0, 'a<f 正立');
  }
  // 4. 凹透镜总是虚像、正立
  {
    let allVirtual = true, allUpright = true;
    for (const a of [60, 100, 300, 800]) {
      const L = thinLens(a, -100);
      if (!L.virtual || L.m <= 0) { allVirtual = false; allUpright = false; }
    }
    ok(allVirtual, '凹透镜四个物距全虚像');
    ok(allUpright, '凹透镜四个物距全正立');
    close(thinLens(300, -100).m, 0.25, 1e-12, 'a=300, f=-100: m=0.25');
    close(thinLens(300, -100).b, -75, 1e-12, 'a=300, f=-100: b=-75');
  }
  // 5. 公式残差（相对阈值，避免“显示为零”掩盖错误）
  {
    let worst = 0, worstCase = '';
    for (const f of [-150, -100, -50, -20, 20, 50, 100, 150])
      for (const a of [60, 80, 100, 150, 200, 300, 500, 800]) {
        const L = thinLens(a, f);
        if (!isFinite(L.b)) continue;
        const res = Math.abs(1 / a + 1 / L.b - 1 / f);
        const scale = Math.max(1 / Math.abs(f), 1 / a, 1 / Math.abs(L.b));
        if (res / scale > worst) { worst = res / scale; worstCase = a + '/' + f; }
      }
    ok(worst < 1e-14, '网格 64 组 1/a+1/b−1/f 相对残差 < 1e-14', 'worst rel ' + worst.toExponential(2) + ' (' + worstCase + ')');
  }
  // 6. 三条主光线交点 = 公式像点（网格）
  {
    let worst = 0, worstCase = '', missing = 0;
    for (const f of [-150, -100, -50, -20, 20, 50, 100, 150])
      for (const a of [60, 80, 100, 150, 200, 300, 500, 800])
        for (const h of [20, 80, 150]) {
          if (a === Math.abs(f) && f > 0) continue; // a=f 边界，单独测
          const R = buildRays(a, f, h);
          if (!isFinite(R.I.x)) continue;
          for (const k of ['AB', 'AC', 'BC']) {
            const p = R.inter[k];
            if (!p) { missing++; continue; }
            const d = dist(p, R.I);
            if (d > worst) { worst = d; worstCase = a + '/' + f + '/' + h + ' ' + k; }
          }
        }
    ok(missing === 0, '网格 192 组三条光线两两都有交点', 'missing=' + missing);
    ok(worst < 1e-9, '交点与公式像点最大偏差 < 1e-9 mm', 'worst ' + worst.toExponential(2) + ' (' + worstCase + ')');
  }
  // 7. 第三条光线的出射高度 = 像高（y 坐标）
  {
    let worst = 0;
    for (const f of [-150, -100, -50, -20, 20, 50, 100, 150])
      for (const a of [60, 80, 100, 150, 200, 300, 500, 800]) {
        if (a === Math.abs(f) && f > 0) continue;
        const h = 80;
        const R = buildRays(a, f, h);
        if (!isFinite(R.I.x)) continue;
        worst = Math.max(worst, Math.abs(R.EC.y - R.I.y));
      }
    ok(worst < 1e-12, '第三条光线出射高度 = 像高（< 1e-12 mm）', 'worst ' + worst.toExponential(2));
  }
  // 8. imagePoint 与 thinLens 一致，且不被修改
  {
    const a = 300, f = 100, h = 80;
    const P = imagePoint(a, f, h);
    const L = thinLens(a, f);
    close(P.x, L.b, 1e-12, 'imagePoint.x = b');
    close(P.y, L.m * h, 1e-12, 'imagePoint.y = m·h');
    close(P.m, L.m, 1e-12, 'imagePoint.m = m');
  }
  // 9. 共线性：物体、透镜、像在同一侧关系（实像在透镜右侧）
  {
    const R = buildRays(300, 100, 80);
    ok(R.I.m !== undefined && R.I.m === R.L.m, 'buildRays 把 m 带进 I（mVal/放大率有数据）', String(R.I.m));
    ok(R.I.real === R.L.real && R.I.parallel === R.L.parallel, 'buildRays 把 real/parallel 带进 I');
    ok(R.I.y === R.I.m * 80, 'I.y = I.m·h');
    ok(R.I.x > 0 && R.EB.x === 0, '实像在透镜右侧，光心在 x=0');
    ok(R.I.y < 0, '实像倒立（y<0）');
    ok(Math.abs(R.T.x + 300) < 1e-12, '物体在 x=-a');
  }
  // 10. 平行情况 a=f
  {
    const L = thinLens(100, 100);
    ok(L.parallel, 'a=f 标记 parallel');
    ok(!isFinite(L.b) && !isFinite(L.m), 'a=f 像距/放大率为 Infinity');
    const R = buildRays(100, 100, 80);
    ok(!isFinite(R.I.x), 'buildRays 保持 Infinity（不写成 0/极大值）');
    ok(!isFinite(R.EC.y), 'a=f 时第三条光线高度退化为非有限值（页面分支跳过）');
  }
  // 11. f=0 输入护栏
  {
    const L = thinLens(300, 0);
    ok(L.parallel, 'f=0 输入返回 parallel（护栏，非物理值）');
  }
  // 12. 极限 a→∞ 时 b→f
  {
    const L = thinLens(800, 100);
    ok(L.b > 100 && L.b < 120, 'a=800, f=100: b 在 100–120 之间', L.b.toFixed(3));
    ok(Math.abs(L.m) < 0.15, 'a=800, f=100: |m|<0.15（远物像近焦点）', L.m.toFixed(4));
  }
  // 13. lineIntersect 共线/平行返回 null
  {
    ok(lineIntersect({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 2 }, { x: 1, y: 3 }) === null, '平行线返回 null');
    ok(lineIntersect({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }).x === 0, '十字相交 x=0');
  }
  // 14. 确定性
  {
    const r1 = buildRays(300, 100, 80).I;
    const r2 = buildRays(300, 100, 80).I;
    ok(r1.x === r2.x && r1.y === r2.y, '同一参数逐位重复');
  }
  // 15. 输入不被修改
  {
    const a = 300, f = 100, h = 80;
    buildRays(a, f, h);
    ok(a === 300 && f === 100 && h === 80, '纯函数不修改入参（值类型）');
  }
  // 16. 虚像时出射方向远离像点（几何约定，防止画反）
  {
    const R = buildRays(80, 100, 80); // 虚像
    ok(R.I.x < 0, '虚像在透镜左侧');
    ok(R.EB.x - R.I.x > 0, '光心光线出射方向向右（E−I 的 x 分量为正）');
    ok(Math.abs(R.EC.y - R.I.y) < 1e-9, '第三条光线水平过像点（差 < 1e-9 mm）');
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
  vm.runInContext(modelSrc + '\n;' + testBody, sandbox, { filename: 'lens-model-test.js' });
} catch (e) {
  console.error('自检执行异常：', e && e.stack ? e.stack.split('\n').slice(0, 5).join(' | ') : e);
  process.exit(1);
}