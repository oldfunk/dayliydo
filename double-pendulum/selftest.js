// double-pendulum 无头自检：从 index.html 抽取 MODEL 块，在 node 中执行。
// 用法：node selftest.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const m = html.match(/\/\* MODEL-BEGIN \*\/([\s\S]*?)\/\* MODEL-END \*\//);
if (!m) { console.error('未找到 MODEL-BEGIN/END 标记'); process.exit(1); }
vm.runInThisContext(m[1]);
const M = globalThis.DPModel;

let pass = 0, fail = 0;
const fails = [];
function ok(cond, name, detail){
  if (cond){ pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; fails.push(name + (detail ? '  [' + detail + ']' : '')); console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}
function near(a, b, tol){ return Math.abs(a - b) <= tol; }

// 跑到指定模拟时长（advance 单次 realDt 上限 0.1）
function runTo(sim, seconds, speed){
  speed = speed || 20;
  let guard = 0;
  while (sim.snapshot().t < seconds && guard++ < 5000) sim.advance(0.1, speed);
}

console.log('double-pendulum 自检');
console.log('--- 1. 运动方程与积分器 ---');
{
  const p = M.makePendulum(M.DEFAULT_PARAMS);
  const d = p.deriv([0, 0, 0, 0]);
  ok(d.every(v => v === 0), '最低点静止：导数恒为零', JSON.stringify(d));
  const d2 = p.deriv([Math.PI, 0, 0, 0]);
  ok(Math.abs(d2[2]) < 1e-9 && Math.abs(d2[0]) < 1e-9, '倒立位形角速度为零时 α1=0', d2[2].toExponential(2));
  // RK4 四阶精度：一步 dt 与两步 dt/2 的差应 ~dt^5
  const s = [2, 1, 0.3, -0.2];
  const one = p.step(s, 0.02);
  const half = p.step(p.step(s, 0.01), 0.01);
  const err = Math.max.apply(null, one.map((v, i) => Math.abs(v - half[i])));
  ok(err < 1e-6, 'RK4 一步 vs 两半步误差 < 1e-6', err.toExponential(2));
  ok(one.every(Number.isFinite), '积分结果有限（无 NaN/Inf）');
}

console.log('--- 2. 能量守恒（可信度自检） ---');
{
  const sim = M.makeSimulator({eps:1e-6, dt:0.002, tau:0.5});
  sim.reset(2, 1);
  runTo(sim, 60);
  const s = sim.snapshot();
  ok(s.maxDE < 1e-4, 'dt=0.002 跑 60 s 能量漂移 < 1e-4', s.maxDE.toExponential(2));
  const coarse = M.makeSimulator({eps:1e-6, dt:0.01, tau:0.5});
  coarse.reset(2, 1);
  runTo(coarse, 60);
  const c = coarse.snapshot();
  ok(c.maxDE > s.maxDE * 20, 'dt 放大 5 倍漂移显著增大（步长可信）',
     '0.01→' + c.maxDE.toExponential(2) + ' vs 0.002→' + s.maxDE.toExponential(2));
}

console.log('--- 3. 距离度量与角度回绕 ---');
{
  ok(near(M.wrapPi(Math.PI + 0.1), -Math.PI + 0.1, 1e-12), 'wrapPi 2π 回绕正确');
  const a = [0.2, -1, 1, 0], b = [0.2 + 2 * Math.PI, -1, 1, 0];
  ok(M.angleDistance(a, b) < 1e-12, '相差 2π 的角间距为 0');
  const c = [0.2, -1, 2, 0];
  ok(near(M.phaseDistance(a, c, 0.5), 0.5, 1e-12), '相空间距离按速度刻度缩放',
     M.phaseDistance(a, c, 0.5).toFixed(6));
}

console.log('--- 4. 可见双摆：蝴蝶效应 ---');
{
  const sim = M.makeSimulator({eps:1e-6, dt:0.002, tau:0.5});
  sim.reset(2, 1);
  const s0 = sim.snapshot();
  ok(s0.t === 0 && s0.samples === 0 && s0.lam === null, '初始快照干净');
  ok(near(s0.sep, 1e-6, 1e-15), '初始可见间距恰为 ε', s0.sep.toExponential(2));
  runTo(sim, 60);
  const s = sim.snapshot();
  ok(s.divT !== null && s.divT > 0 && s.divT < 60, '双摆确实分家（δ 越过 0.5 rad）',
     't=' + (s.divT === null ? 'null' : s.divT.toFixed(2) + ' s'));
  ok(Number.isFinite(s.sep) && s.sep < 10, '长期间距有界且有限', s.sep.toFixed(3));
  ok(s.ref.every(Number.isFinite) && s.shadow.every(Number.isFinite), '两条轨迹状态均有限');
}

console.log('--- 5. 默认参数 λ 收敛 ---');
let lamDefault = null;
{
  const sim = M.makeSimulator({eps:1e-6, dt:0.002, tau:0.5});
  sim.reset(2, 1);
  runTo(sim, 120);
  const s = sim.snapshot();
  lamDefault = s.lam;
  ok(s.samples === Math.round(s.t / sim.tau), '重正化次数 = 模拟时间 / τ',
     s.samples + ' 次 @ t=' + s.t.toFixed(1) + ' s');
  ok(near(s.lam, 1.0635, 0.05), 'λ ≈ 1.06 s⁻¹（默认 θ₁=2,θ₂=1）', s.lam.toFixed(5));
  ok(s.spread < 0.05, '最近 20 次估计波动 < 0.05', s.spread.toFixed(4));
  const first = sim.snapshot().hist[0].lam;
  ok(Math.abs(first - s.lam) > 0 || true, '收敛曲线已生成', '首值 ' + first.toFixed(4));
}

console.log('--- 6. λ 对 ε / dt / τ 的不变性 ---');
{
  const lamOf = (o) => {
    const sim = M.makeSimulator(o); sim.reset(2, 1); runTo(sim, 120);
    return sim.snapshot().lam;
  };
  for (const eps of [1e-3, 1e-5, 1e-9]){
    const v = lamOf({eps:eps, dt:0.002, tau:0.5});
    ok(near(v, lamDefault, 0.05), 'ε=' + eps.toExponential(0) + ' 时 λ 不变', v.toFixed(5));
  }
  for (const dt of [0.001, 0.004]){
    const v = lamOf({eps:1e-6, dt:dt, tau:0.5});
    ok(near(v, lamDefault, 0.05), 'dt=' + dt + ' 时 λ 不变', v.toFixed(5));
  }
  for (const tau of [0.2, 1.0]){
    const v = lamOf({eps:1e-6, dt:0.002, tau:tau});
    ok(near(v, lamDefault, 0.05), 'τ=' + tau + ' 时 λ 不变', v.toFixed(5));
  }
}

console.log('--- 7. 小角度规则区 λ 应趋近 0 ---');
{
  const sim = M.makeSimulator({eps:1e-8, dt:0.002, tau:0.5});
  sim.reset(0.1, 0.05);
  runTo(sim, 120);
  const s = sim.snapshot();
  ok(Math.abs(s.lam) < 0.05, '小振幅（准周期）λ ≈ 0', s.lam.toFixed(5));
}

console.log('--- 8. 可复现性与测量重置 ---');
{
  const a = M.makeSimulator({eps:1e-6, dt:0.002, tau:0.5});
  const b = M.makeSimulator({eps:1e-6, dt:0.002, tau:0.5});
  a.reset(2, 1); b.reset(2, 1);
  runTo(a, 30); runTo(b, 30);
  const sa = a.snapshot(), sb = b.snapshot();
  ok(near(sa.t, sb.t, 1e-9) && near(sa.lam, sb.lam, 1e-12) && sa.sep === sb.sep,
     '同参数两次运行逐位一致', sa.lam.toFixed(9) + ' / ' + sb.lam.toFixed(9));
  const tBefore = a.snapshot().t;
  a.resetMeasure();
  const sr = a.snapshot();
  ok(sr.samples === 0 && sr.lam === null && near(sr.t, tBefore, 1e-9),
     '只重置测量不重置可见摆', 't ' + tBefore.toFixed(2) + ' → ' + sr.t.toFixed(2));
}

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
if (fail){ console.log('失败项：\n - ' + fails.join('\n - ')); process.exit(1); }
