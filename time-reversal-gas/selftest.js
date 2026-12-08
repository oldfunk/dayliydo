// 无头自检：从 index.html 抽取 MODEL 块并执行，验证碰撞冲量、能量守恒、
// 能量账目、时间反演（e=1 完全复原 / e<1 复原失败）、无重叠不变量、确定性。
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
const ctx = vm.createContext({});
vm.runInContext(modelSrc, ctx, { filename: 'model.js' });
const createGas = ctx.createGas;
const collidePair = ctx.collidePair;

let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
function close(a, b, tol, name) {
  ok(Math.abs(a - b) <= tol, name, a.toExponential(3) + ' vs ' + b.toExponential(3));
}
function snapshotOf(g) { return g.snapshot(); }
function minPairDist(s) {
  let md = Infinity;
  for (let i = 0; i < s.x.length; i++) {
    for (let j = i + 1; j < s.x.length; j++) {
      const dx = s.x[j] - s.x[i], dy = s.y[j] - s.y[i];
      const d = Math.hypot(dx, dy);
      if (d < md) md = d;
    }
  }
  return md;
}
function maxDiff(a, b) {
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > m) m = d;
  }
  return m;
}
function run(g, T, maxEvents) {
  g.step(g.t + T, maxEvents || 200000);
  return g.snapshot();
}

const BASE = { R: 0.12, W: 12, H: 8, T: 1.2 };

// ---- 1. 碰撞冲量（纯函数）
{
  const r1 = collidePair([1, 0], [-1, 0], 1, 0, 1);
  close(r1.vi[0], -1, 1e-15, '对心弹性：v1 反向');
  close(r1.vj[0], 1, 1e-15, '对心弹性：v2 反向');
  close(r1.loss, 0, 1e-15, 'e=1 单次损耗 0');

  const r2 = collidePair([1, 0], [-1, 0], 1, 0, 0.5);
  close(r2.vi[0], -0.5, 1e-15, 'e=0.5：v1 变为 -0.5');
  close(r2.vj[0], 0.5, 1e-15, 'e=0.5：v2 变为 +0.5');
  close(r2.vn, -2, 1e-15, 'e=0.5：碰前法向相对速度');
  close(r2.loss, 0.75, 1e-15, 'e=0.5 单次损耗 0.75');
  const before = 0.5 * (1 + 1), after = 0.5 * (0.25 + 0.25);
  close(before - after, r2.loss, 1e-15, '损耗 = 动能减少量');

  const r3 = collidePair([1, 1], [-1, 1], 1, 0, 1);
  close(r3.vi[0], -1, 1e-15, '切向分量不变：v1x');
  close(r3.vi[1], 1, 1e-15, '切向分量不变：v1y');
  close(r3.vj[0], 1, 1e-15, '切向分量不变：v2x');
  close(r3.vj[1], 1, 1e-15, '切向分量不变：v2y');

  const r4 = collidePair([1, 0], [-1, 0], 1, 0, 0);
  close(r4.vi[0], 0, 1e-15, 'e=0：完全非弹性后共同静止');
  close(r4.vj[0], 0, 1e-15, 'e=0：v2 共同静止');
  close(r4.loss, 1, 1e-15, 'e=0 损耗 = 全部动能');

  const r5 = collidePair([0, 0], [0, 0], 1, 0, 1);
  ok(r5.vn >= 0 && r5.loss === 0, '远离/静止对不触发碰撞', 'vn=' + r5.vn.toExponential(2));

  const p0 = [3, -4], p1 = [1, 2], n = [0.6, -0.8];
  const r6 = collidePair(p0, p1, n[0], n[1], 0.7);
  const vnBefore = (p1[0] - p0[0]) * n[0] + (p1[1] - p0[1]) * n[1];
  const afterN = (r6.vj[0] - r6.vi[0]) * n[0] + (r6.vj[1] - r6.vi[1]) * n[1];
  close(afterN, -0.7 * vnBefore, 1e-12, '一般夹角：法向相对速度变为 -e·vn');
  const lossCheck = (1 - 0.49) * vnBefore * vnBefore / 4;
  close(r6.loss, lossCheck, 1e-12, '一般夹角：损耗公式 ¼(1−e²)vn²');
  const tx = -n[1], ty = n[0];
  close((r6.vi[0] - p0[0]) * tx + (r6.vi[1] - p0[1]) * ty, 0, 1e-12, '一般夹角：v1 切向分量不变');
  close((r6.vj[0] - p1[0]) * tx + (r6.vj[1] - p1[1]) * ty, 0, 1e-12, '一般夹角：v2 切向分量不变');
}

// ---- 2. e=1 能量严格守恒 + 无重叠
{
  const g = createGas(Object.assign({ N: 100, e: 1, seed: 11 }, BASE));
  const s0 = g.snapshot();
  const E0 = g.energy();
  let worst = 0;
  for (let k = 0; k < 10; k++) {
    run(g, 2, 200000);
    const s = g.snapshot();
    const drift = Math.abs(g.energy() - E0) / E0;
    if (drift > worst) worst = drift;
    const md = minPairDist(s);
    if (md < 2 * BASE.R - 1e-9) {
      ok(false, '无重叠（t=' + g.t.toFixed(2) + '）', 'min dist=' + md.toFixed(6) + ' < 2R=' + (2 * BASE.R));
      break;
    }
  }
  ok(worst < 1e-10, 'e=1 能量相对漂移 < 1e-10（20 秒、10 段）', 'worst=' + worst.toExponential(2));
  ok(g.predictedLoss === 0, 'e=1 解析损耗累计为 0', g.predictedLoss.toExponential(2));
  ok(g.collisions > 400, '确实发生了大量碰撞', String(g.collisions));
}

// ---- 3. 能量账目：实测损耗 = 解析单次损耗之和（e=0.9）
{
  const g = createGas(Object.assign({ N: 60, e: 0.9, seed: 23 }, BASE));
  const E0 = g.energy();
  run(g, 12, 200000);
  const measured = E0 - g.energy();
  const pred = g.predictedLoss;
  const rel = measured > 0 ? Math.abs(measured - pred) / measured : 0;
  console.log('  --- e=0.9: E0=' + E0.toFixed(6) + ' E=' + g.energy().toFixed(6) +
    ' 实测损耗=' + measured.toFixed(6) + ' 理论=' + pred.toFixed(6) + ' 比=' + rel.toExponential(2) + ' ---');
  ok(measured > 0.2 * E0, 'e=0.9 在 12 秒内有显著损耗', '损耗占 ' + (100 * measured / E0).toFixed(1) + '%');
  ok(rel < 1e-9, '实测损耗 = 解析单次损耗之和（相对误差 < 1e-9）', 'rel=' + rel.toExponential(2));
}

// ---- 4. 时间反演：e=1 完整复原
{
  const g = createGas(Object.assign({ N: 80, e: 1, seed: 41 }, BASE));
  const s0 = g.snapshot();
  const E0 = g.energy();
  run(g, 6, 200000);          // 混匀
  const mid = g.snapshot();
  const rmsMid = g.rms();
  g.negateVelocities();
  run(g, 6, 200000);          // 倒放
  const s1 = g.snapshot();

  const dP = maxDiff(s1.x, s0.x), dP2 = maxDiff(s1.y, s0.y);
  const speed0 = s0.vx.map((v, i) => Math.hypot(v, s0.vy[i])).sort((a, b) => a - b);
  const speed1 = s1.vx.map((v, i) => Math.hypot(v, s1.vy[i])).sort((a, b) => a - b);
  let dSpeed = 0;
  for (let i = 0; i < speed0.length; i++) dSpeed = Math.max(dSpeed, Math.abs(speed0[i] - speed1[i]));
  const drift = Math.abs(g.energy() - E0) / E0;
  console.log('  --- 反演：中段 rms=' + rmsMid.toFixed(4) + ' 终点位置最大差=' + Math.max(dP, dP2).toExponential(2) +
    ' 速度模排序最大差=' + dSpeed.toExponential(2) + ' 能量相对漂移=' + drift.toExponential(2) + ' ---');
  ok(Math.max(dP, dP2) < 1e-7, 'e=1 时间反演：位置逐点重合（< 1e-7）', Math.max(dP, dP2).toExponential(2));
  ok(g.rms() < 1e-7, 'e=1 时间反演：rms 复原误差 < 1e-7', g.rms().toExponential(2));
  ok(dSpeed < 1e-6, 'e=1 时间反演：速度模的多重集重合（< 1e-6）', dSpeed.toExponential(2));
  ok(drift < 1e-12, 'e=1 时间反演：能量守恒（< 1e-12）', drift.toExponential(2));
  ok(s1.t === s0.t + 12, '反演前后模拟时间对称（+12 s）', s1.t.toFixed(6));
  ok(rmsMid > 1.0, '中段确实混合到位（rms > 1）', rmsMid.toFixed(3));
}

// ---- 6. 耗散与复原误差：能量几乎不变时位置已经完全不同
{
  const rows = [];
  for (const e of [1, 0.999999, 0.9999, 0.999, 0.9]) {
    const g = createGas(Object.assign({ N: 80, e: e, seed: 41 }, BASE));
    const E0 = g.energy();
    run(g, 6, 200000);
    g.negateVelocities();
    run(g, 6, 200000);
    rows.push({ e: e, rms: g.rms(), keep: g.energy() / E0 });
  }
  console.log('  --- 耗散扫描：' + rows.map(r => 'e=' + r.e + ' rms=' + r.rms.toFixed(4) + ' keep=' + (100 * r.keep).toFixed(4) + '%').join(' · ') + ' ---');
  ok(rows[0].rms < 1e-7, 'e=1 完全复原（rms < 1e-7）', rows[0].rms.toExponential(2));
  ok(rows[1].rms > 0.001 && rows[1].rms < 0.02, 'e=0.999999 残留极小（0.001–0.02）', rows[1].rms.toFixed(4));
  ok(rows[2].rms > 0.2 && rows[2].rms < 1.0, 'e=0.9999 部分复原（0.2–1.0）', rows[2].rms.toFixed(4));
  ok(rows[3].rms > 1.0 && rows[3].keep > 0.99, 'e=0.999 能量仅差 1% 却复原不到位（rms > 1）', 'rms=' + rows[3].rms.toFixed(3) + ' keep=' + (100 * rows[3].keep).toFixed(2) + '%');
  ok(rows[4].rms > 1.0, 'e=0.9 不能复原（rms > 1.0）', rows[4].rms.toFixed(4));
  ok(rows[0].rms < rows[1].rms && rows[1].rms < rows[2].rms && rows[2].rms < rows[3].rms && rows[3].rms < rows[4].rms,
    '复原误差随耗散单调增大');
  ok(Math.abs(rows[4].keep - 0.6792) < 0.02, 'e=0.9 12 秒能量保持 ≈ 67.9%', (100 * rows[4].keep).toFixed(3) + '%');
  ok(rows[1].keep > 0.99999, 'e=0.999999 能量几乎不变（> 99.999%）', (100 * rows[1].keep).toFixed(5) + '%');
  ok(rows[3].rms > 1.0 && rows[3].keep > 0.99,
    '结论：能量几乎不变不等于状态复原（e=0.999 能量守 99.3%、rms 1.52）',
    'keep=' + (100 * rows[3].keep).toFixed(2) + '% rms=' + rows[3].rms.toFixed(2));
}

// ---- 7. 确定性
{
  const a = createGas(Object.assign({ N: 50, e: 1, seed: 99 }, BASE));
  const b = createGas(Object.assign({ N: 50, e: 1, seed: 99 }, BASE));
  run(a, 4, 200000);
  run(b, 4, 200000);
  const sa = a.snapshot(), sb = b.snapshot();
  ok(maxDiff(sa.x, sb.x) === 0 && maxDiff(sa.vx, sb.vx) === 0, '同种子逐位相同（可复现）');
  ok(a.rms() === b.rms(), '同种子 rms 相同', a.rms().toExponential(3));
}

// ---- 8. 重置与 setParams
{
  const g = createGas(Object.assign({ N: 40, e: 1, seed: 5 }, BASE));
  run(g, 3, 200000);
  ok(g.t > 2.9, '先推进了一段', g.t.toFixed(2));
  g.reset();
  ok(g.t === 0 && g.collisions === 0 && g.predictedLoss === 0, 'reset 清零时间/计数/损耗');
  ok(g.rms() === 0, 'reset 后 rms = 0', g.rms().toExponential(2));
  g.setParams(120, 2.0);
  ok(g.count === 120, 'setParams 改 N', String(g.count));
  ok(g.t === 0 && g.rms() === 0, 'setParams 后回到初始态');
  g.setParams(40, 1.2);
  ok(g.count === 40, 'setParams 改回 N', String(g.count));
}

// ---- 9. 反转两次回到原状态（不依赖任何测试用 setter）
{
  const g = createGas(Object.assign({ N: 50, e: 1, seed: 77 }, BASE));
  const s0 = g.snapshot();
  run(g, 2, 200000);
  g.negateVelocities();
  run(g, 2, 200000);
  const s1 = g.snapshot();
  const dP = Math.max(maxDiff(s1.x, s0.x), maxDiff(s1.y, s0.y));
  const sp0 = s0.vx.map((v, i) => Math.hypot(v, s0.vy[i])).sort((a, b) => a - b);
  const sp1 = s1.vx.map((v, i) => Math.hypot(v, s1.vy[i])).sort((a, b) => a - b);
  let ds = 0;
  for (let i = 0; i < sp0.length; i++) ds = Math.max(ds, Math.abs(sp0[i] - sp1[i]));
  ok(dP < 1e-7 && g.rms() < 1e-7 && ds < 1e-6,
    '连续两次反转（混匀→倒放→正转）仍回到初始态',
    'pos=' + dP.toExponential(2) + ' rms=' + g.rms().toExponential(2) + ' v=' + ds.toExponential(2));
}

// ---- 10. 墙壁反弹（两轴都要正确）
{
  const g = createGas({ N: 12, R: 0.2, W: 3, H: 3, e: 1, T: 3, seed: 123 });
  const E0 = g.energy();
  g.step(10, 200000);
  const s = g.snapshot();
  let inside = true;
  for (let i = 0; i < s.x.length; i++) {
    if (!(s.x[i] >= 0 && s.x[i] <= 3 && s.y[i] >= 0 && s.y[i] <= 3)) inside = false;
  }
  console.log('  --- 墙测试：t=' + g.t.toFixed(4) + ' bounces=' + g.bounces + ' coll=' + g.collisions + ' ---');
  ok(g.t === 10, '墙测试：时间推进到目标（不被零时刻事件卡住）', g.t.toFixed(4));
  ok(g.bounces > 20, '墙测试：x/y 两轴都有反弹', String(g.bounces));
  ok(inside, '墙测试：所有粒子都在盒内');
  ok(Math.abs(g.energy() - E0) / E0 < 1e-10, '墙测试：弹性反弹不改变能量');
}

console.log('\n' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail === 0 ? 0 : 1);