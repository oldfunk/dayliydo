// 无头自检：从 index.html 抽取 MODEL 块并执行，验证：
// ① 声速公式与温度标度 ② 模式频率/波长/波数的一致路（公式 vs 几何）
// ③ 端部条件（位移/压力在开端与闭端的值）④ 节/腹计数与解析值一致
// ⑤ 投影测频 vs 公式（含噪声）⑥ FFT 峰的取格精度与精修的差别
// ⑦ 驻波/传播波的空间平移：驻波 0、传播波 v·Δt，以及由位移反推 v
// 用法：node selftest.js（与 index.html 同目录）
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
const t0 = Date.now();
const stats = { pass: 0, fail: 0 };
const c2 = (a, b, tol, name, extra) => {
  const good = Math.abs(a - b) <= tol;
  if (good) stats.pass++; else stats.fail++;
  console.log((good ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
  if (!good) process.exitCode = 1;
};
const o2 = (cond, name, extra) => {
  if (cond) stats.pass++; else stats.fail++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
  if (!cond) process.exitCode = 1;
};

const FS = 8000;
const DT = 1 / FS;
const N = 24000; // 3 s 窗

function tone(freq, n, amp) {
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) s[i] = (amp || 1) * Math.sin(2 * Math.PI * freq * i * DT);
  return s;
}

console.log('1. 声速：零度标度、温度单调、√ 标度');
c2(M.soundSpeed(0), 331.3, 1e-12, 'v(0) = 331.3 m/s');
c2(M.soundSpeed(20), 343.2, 0.5, 'v(20 °C) ≈ 343.2 m/s', M.soundSpeed(20).toFixed(3));
o2(M.soundSpeed(100) > M.soundSpeed(20) && M.soundSpeed(20) > M.soundSpeed(0), 'v 随温度单调上升');
c2(M.soundSpeed(40) / M.soundSpeed(20),
  Math.sqrt((1 + 40 / 273.15) / (1 + 20 / 273.15)), 1e-15, 'v ∝ √(1+T/273.15)（20→40 °C 比值）');

console.log('2. 模式：公式与几何两条路（f = v/λ，λ 由端部条件与谐波数定出）');
{
  const bounds = M.BOUNDARY_LIST;
  let bad = 0, total = 0;
  for (const b of bounds) {
    for (let n = 1; n <= 8; n++) {
      const mode = M.pipeMode({ L: 1.3, T: 37, boundary: b, n });
      const sides = b.split('-');
      const lamGeom = sides[0] !== sides[1] ? (4 * 1.3) / mode.m : (2 * 1.3) / mode.m;
      const fGeom = mode.v / lamGeom;
      total++;
      if (Math.abs(mode.f - fGeom) / mode.f > 1e-15) bad++;
      if (Math.abs(mode.k * mode.lambda - 2 * Math.PI) > 1e-12) bad++;
      if (Math.abs(mode.omega / mode.f - 2 * Math.PI) > 1e-12) bad++;
      // 谐波数：对称 = n，非对称 = 2n−1（且为奇数）
      if (sides[0] !== sides[1]) {
        if (mode.m !== 2 * n - 1 || mode.m % 2 === 0) bad++;
      } else if (mode.m !== n) bad++;
    }
  }
  o2(bad === 0, '32 组：f=v/λ、kλ=2π、ω/f=2π、m 的奇偶/取值', 'bad=' + bad + '/' + total);
}

console.log('3. 端部条件：开端位移腹/压力节，闭端位移节/压力腹');
{
  let bad = 0, total = 0;
  for (const b of M.BOUNDARY_LIST) {
    for (let n = 1; n <= 6; n++) {
      const mode = M.pipeMode({ L: 0.8, T: 15, boundary: b, n });
      const sides = b.split('-');
      total += 4;
      if (sides[0] === 'open') { if (!(Math.abs(mode.shape(0)) > 0.999)) bad++; if (!(Math.abs(mode.pressure(0)) < 1e-9)) bad++; }
      else { if (!(Math.abs(mode.shape(0)) < 1e-12)) bad++; if (!(Math.abs(mode.pressure(0)) > 0.999)) bad++; }
      if (sides[1] === 'open') { if (!(Math.abs(mode.shape(mode.L)) > 0.999)) bad++; if (!(Math.abs(mode.pressure(mode.L)) < 1e-9)) bad++; }
      else { if (!(Math.abs(mode.shape(mode.L)) < 1e-12)) bad++; if (!(Math.abs(mode.pressure(mode.L)) > 0.999)) bad++; }
      // 压力与 −shape'/k 用有限差分核对（独立代码路径）
      for (const x of [0.013, 0.11, 0.37, 0.5, 0.73, 0.987]) {
        const h = 1e-7;
        const fd = -(mode.shape(x + h) - mode.shape(x - h)) / (2 * h * mode.k);
        if (Math.abs(fd - mode.pressure(x)) > 1e-6) bad++;
      }
    }
  }
  o2(bad === 0, '48 组 × 端部 4 项 + 6 点有限差分：p̂ = −ξ′/k 且端部取值正确', 'bad=' + bad);
}

console.log('4. 节/腹计数与解析值一致（含端）');
{
  const exp = {
    'open-open': (n) => ({ nodes: n, antinodes: n + 1 }),
    'closed-closed': (n) => ({ nodes: n + 1, antinodes: n }),
    'open-closed': (n) => ({ nodes: n, antinodes: n }),
    'closed-open': (n) => ({ nodes: n, antinodes: n })
  };
  let bad = 0, total = 0;
  for (const b of M.BOUNDARY_LIST) {
    for (let n = 1; n <= 8; n++) {
      const mode = M.pipeMode({ L: 1.7, T: 12, boundary: b, n });
      const e = exp[b](n);
      total++;
      if (mode.nodes !== e.nodes || mode.antinodes !== e.antinodes) {
        bad++;
        console.log('      mismatch ' + b + ' n=' + n + ' got ' + mode.nodes + '/' + mode.antinodes + ' want ' + e.nodes + '/' + e.antinodes);
      }
    }
  }
  o2(bad === 0, '32 组：节/腹计数 = 解析值（含端）', 'bad=' + bad);
}

console.log('5. 探点避开节：|shape| > 0.7');
{
  let bad = 0;
  for (const b of M.BOUNDARY_LIST) {
    for (let n = 1; n <= 8; n++) {
      const mode = M.pipeMode({ L: 1.1, T: 25, boundary: b, n });
      const p = M.pickProbe(mode, 0.5);
      if (!(Math.abs(mode.shape(p * mode.L)) > 0.7)) bad++;
      if (!(p > 0 && p < 1)) bad++;
    }
  }
  o2(bad === 0, '32 组：默认探点 0.5L（必要时偏移）仍落在 |ξ|>0.7', 'bad=' + bad);
}

console.log('6. 测频：投影 + 黄金分割 vs 公式（纯信号）');
{
  let bad = 0, worst = 0, total = 0;
  for (const b of M.BOUNDARY_LIST) {
    for (let n = 1; n <= 6; n++) {
      const mode = M.pipeMode({ L: 1.0, T: 20, boundary: b, n });
      const p = M.pickProbe(mode, 0.5);
      const s = new Float64Array(N);
      for (let i = 0; i < N; i++) s[i] = mode.shape(p * mode.L) * Math.sin(mode.omega * i * DT);
      const f = M.measureFrequency(s, DT, 32768);
      const rel = Math.abs(f - mode.f) / mode.f;
      total++;
      if (!(rel < 2e-6)) { bad++; console.log('      f miss ' + b + ' n=' + n + ' rel=' + rel); }
      if (rel > worst) worst = rel;
    }
  }
  o2(bad === 0, '24 组（4 端部 × n 1..6）：测得 f 与公式相对误差 < 2e-6（数值地板 ~2e-6@50 Hz，~1e-7@300+ Hz，3 s 窗）', 'worst=' + worst);
}

console.log('7. 测频：含噪声（1e-6）仍在 1e-5 内');
{
  let bad = 0;
  for (const b of M.BOUNDARY_LIST) {
    const mode = M.pipeMode({ L: 1.0, T: 20, boundary: b, n: 3 });
    const p = M.pickProbe(mode, 0.5);
    const s = new Float64Array(N);
    let seed = 12345;
    for (let i = 0; i < N; i++) {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      const noise = ((seed / 4294967296) * 2 - 1) * 1e-6;
      s[i] = mode.shape(p * mode.L) * Math.sin(mode.omega * i * DT) + noise;
    }
    const f = M.measureFrequency(s, DT, 32768);
    if (Math.abs(f - mode.f) / mode.f >= 1e-5) bad++;
  }
  o2(bad === 0, '4 组 n=3 + 1e-6 噪声：相对误差 < 1e-5');
}

console.log('8. FFT 峰的取格 vs 投影精修（分辨率的诚实对比）');
{
  const s = tone(440, N);
  const spec = M.spectrum(s, DT, 32768);
  const peak = M.spectralPeak(spec, 1, 2000);
  const f = M.measureFrequency(s, DT, 32768);
  const binErr = Math.abs(peak.f - 440);
  const projErr = Math.abs(f - 440) / 440;
  o2(binErr <= 0.5 * spec.df, 'FFT 峰（最近 bin）偏差 ≤ 0.5 bin（' + binErr.toFixed(4) + ' Hz，bin=' + spec.df.toFixed(4) + '）');
  o2(projErr < 1e-6, '投影精修相对误差 < 1e-6（' + projErr + '；窗口/求和数值地板 ~7e-8）');
  o2(Math.abs(peak.f - f) <= 0.5 * spec.df, 'FFT 峰与精修值差 ≤ 0.5 bin（二者不矛盾，仅取格不同）');
  o2(M.measureFrequency(tone(1000, N), DT, 32768) > 999, '另一频率 1000 Hz 也能测（健壮性）');
}

console.log('9. 驻波 vs 传播波：空间平移（N=600，相关峰）');
{
  let badSt = 0, badTr = 0, badInv = 0, badV = 0, total = 0;
  for (const b of M.BOUNDARY_LIST) {
    for (let n = 1; n <= 3; n++) {
      const mode = M.pipeMode({ L: 1.0, T: 20, boundary: b, n });
      const Np = 600;
      const T0 = 1 / mode.f;
      const dtA = Math.min(0.2 * T0, 0.45 * mode.L / mode.v);
      const dtB = 0.5 * T0;
      const maxLag = Math.floor(0.45 * Np * Math.min(1, mode.lambda / mode.L));
      const t0 = 0.37 * T0;

      const stA = M.bestLag(M.standingProfile(mode, t0, Np), M.standingProfile(mode, t0 + dtA, Np), maxLag);
      const stInv = M.bestLag(M.standingProfile(mode, t0, Np), M.standingProfile(mode, t0 + dtB, Np), maxLag);
      const tr = M.bestLag(M.travelingProfile(mode, t0, Np), M.travelingProfile(mode, t0 + dtA, Np), maxLag);

      const dxSt = stA.lag * (mode.L / (Np - 1));
      const dxTr = tr.lag * (mode.L / (Np - 1));
      const lam = dxSt / mode.lambda;
      const predSamples = mode.v * dtA / (mode.L / (Np - 1));
      total++;

      if (!(Math.abs(lam) < 0.01 && Math.abs(stA.corr) > 0.999)) badSt++;
      if (!(Math.abs(tr.lag - predSamples) <= 1.5 && tr.corr > 0.999)) badTr++;
      if (!(Math.abs(stInv.lag) <= 1 && stInv.corr < -0.999)) badInv++;
      const vMeas = dxTr / dtA;
      if (Math.abs(vMeas - mode.v) / mode.v >= 0.02) badV++;
    }
  }
  o2(badSt === 0, '12 组：驻波 Δt=0.2T → Δx≈0 且 |r|>0.999', 'bad=' + badSt);
  o2(badTr === 0, '12 组：传播波 → 峰位与 v·Δt 差 ≤1.5 采样 且 r>0.999', 'bad=' + badTr);
  o2(badInv === 0, '12 组：驻波 Δt=0.5T → Δx≈0（≤1 采样）且 r≈−1（整体反相）', 'bad=' + badInv);
  o2(badV === 0, '12 组：由 Δx/Δt 反推 v 与公式差 < 2%（相关网格 1 采样）', 'bad=' + badV);
}

console.log('10. 参数空间无混叠（f < 0.45·fs）');
{
  let maxF = 0, bad = 0;
  for (const b of M.BOUNDARY_LIST) {
    for (let L = 0.5; L <= 3.001; L += 0.25) {
      for (let T = 0; T <= 100; T += 10) {
        for (let n = 1; n <= 8; n++) {
          const mode = M.pipeMode({ L, T, boundary: b, n }, false);
          if (mode.f > maxF) maxF = mode.f;
          if (mode.f >= 0.45 * FS) bad++;
        }
      }
    }
  }
  o2(bad === 0, '全参数网格（4 端部 × 11 L × 11 T × 8 n = 3872 组）：f < 3600 Hz', 'maxF=' + maxF.toFixed(1) + ' Hz bad=' + bad);
}

console.log('11. 完成');
console.log('\n结果：' + stats.pass + ' 通过，' + stats.fail + ' 失败（' + (Date.now() - t0) + ' ms）');
if (stats.fail > 0) process.exit(1);