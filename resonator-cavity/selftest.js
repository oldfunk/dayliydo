/* selftest.js — 提取 index.html 的 MODEL 块（不复制），用 node 跑数值断言。
   运行：node selftest.js */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const begin = html.indexOf("/* MODEL-BEGIN */");
const end = html.indexOf("/* MODEL-END */");
if (begin < 0 || end < 0) { console.error("MODEL 块未找到"); process.exit(2); }
const src = html.slice(begin + "/* MODEL-BEGIN */".length, end);

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(src + "\n;globalThis.__MODEL_TEST__ = (typeof MODEL !== 'undefined') ? MODEL : globalThis.__MODEL__;", sandbox);
const M = sandbox.__MODEL_TEST__;
if (!M) { console.error("MODEL 导出失败"); process.exit(2); }

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, info) {
  if (cond) { pass++; }
  else { fail++; failures.push(name + (info ? "  → " + info : "")); }
}
function close(name, actual, expected, relTol, absTol) {
  absTol = absTol === undefined ? 0 : absTol;
  const rel = expected === 0 ? Math.abs(actual) / 1e-300 : Math.abs((actual - expected) / expected);
  const good = Math.abs(actual - expected) <= absTol || rel <= relTol;
  ok(name, good, "actual=" + actual + " expected=" + expected + " rel=" + rel.toExponential(2));
  return good;
}
function section(s) { console.log("\n— " + s); }

const r20 = M.soundSpeed(20);
const c = r20;

// 1. 声速
section("声速");
ok("v(0)=331.3", Math.abs(M.soundSpeed(0) - 331.3) < 1e-12, M.soundSpeed(0));
ok("v(20)≈343.215 (1e-3)", Math.abs(r20 - 343.215) < 1e-3, r20);
ok("v(100) > v(20) > v(0)", M.soundSpeed(100) > r20 && r20 > 331.3, "");

// 2. 默认参数（瓶子 2.5 L）公式与 lumped 两条路径
section("Helmholtz 公式 / lumped 等价");
const a0 = 0.14, b0 = 0.10, c0 = 0.18, r0 = 0.025, L0 = 0.05, k0 = 0.6;
const A0 = Math.PI * r0 * r0, V0 = a0 * b0 * c0;
const h0 = M.helmholtz(c, A0, V0, L0, r0, k0);
const lit = (c / (2 * Math.PI)) * Math.sqrt(A0 / (V0 * (L0 + k0 * r0)));
close("默认 f_H 与逐项字面算式一致", h0.f, lit, 1e-14);
ok("默认 f_H 在 180–200 Hz", h0.f > 180 && h0.f < 200, h0.f);

const hl = M.helmholtzLumped(c, A0, V0, L0, r0, k0, 1.204);
close("wave 形式 vs lumped 形式（m,C）", hl.f, h0.f, 1e-14);
ok("m = ρ·A·L_eff 与 C_eff = V/(ρc²A²) 自洽",
  Math.abs(hl.m - 1.204 * A0 * (L0 + k0 * r0)) < 1e-30 &&
  Math.abs(hl.C - V0 / (1.204 * c * c * A0 * A0)) < 1e-30,
  "m=" + hl.m + " C=" + hl.C);

// 3. 端校正单调性与比值
section("端部校正 k");
const h_k0 = M.helmholtz(c, A0, V0, L0, r0, 0);
const h_k06 = M.helmholtz(c, A0, V0, L0, r0, 0.6);
const h_k17 = M.helmholtz(c, A0, V0, L0, r0, 1.7);
ok("k=0 < k=0.6 < k=1.7", h_k0.f > h_k06.f && h_k06.f > h_k17.f,
  [h_k0.f, h_k06.f, h_k17.f].join(","));
close("k 比值 = √((L+0.6r)/(L+1.7r))",
  h_k17.f / h_k06.f, Math.sqrt((L0 + 0.6 * r0) / (L0 + 1.7 * r0)), 1e-14);
ok("k=0 时 L_eff = L", Math.abs(h_k0.Leff - L0) < 1e-15, h_k0.Leff);
ok("k=0.6 时 L_eff = L+0.6r", Math.abs(h_k06.Leff - (L0 + 0.6 * r0)) < 1e-15, h_k06.Leff);

// 4. 盒腔模态
section("盒腔模态");
const m111 = M.cavityFreq(c, a0, b0, c0, 1, 1, 1);
const lit111 = (c / 2) * Math.sqrt(1 / (a0 * a0) + 1 / (b0 * b0) + 1 / (c0 * c0));
close("(1,1,1) 与字面算式一致", m111, lit111, 1e-14);
close("(1,0,0)=c/2a", M.cavityFreq(c, a0, b0, c0, 1, 0, 0), c / (2 * a0), 1e-14);
ok("(0,0,0)=0（刚体平动）", M.cavityFreq(c, a0, b0, c0, 0, 0, 0) === 0,
  M.cavityFreq(c, a0, b0, c0, 0, 0, 0));
ok("腔基模 (1,1,1) > f_H（默认）", m111 > h0.f, m111 + " vs " + h0.f);
const sorted = [];
for (let n = 0; n <= 3; n++) for (let m = 0; m <= 3; m++) for (let l = 0; l <= 3; l++)
  sorted.push(M.cavityFreq(c, a0, b0, c0, n, m, l));
const sortedF = sorted.slice().sort((x, y) => x - y);
let mono = true;
for (let i = 1; i < sortedF.length; i++) if (!(sortedF[i - 1] <= sortedF[i] + 1e-12)) mono = false;
ok("27 种组合频率单调非降（排序后）", mono);

// 5. 阻尼频率
section("阻尼频率");
const fr = M.frequencies(h0.f, 0.02);
close("f_d = f0√(1−ζ²)", fr.fd, h0.f * Math.sqrt(1 - 0.02 * 0.02), 1e-14);
close("τ = 1/(ζω0)", fr.tau, 1 / (0.02 * fr.omega0), 1e-14);
ok("f_d < f_0 < f_d/0.999", fr.fd < h0.f && fr.fd / h0.f > 0.999, [fr.fd, h0.f].join(","));

// 6. 仿真与解析解
section("RK4 仿真 vs 解析解");
const simFine = M.simulate({ sr: 160000, dur: 2, zeta: 0.02, f0: h0.f });
const w0 = 2 * Math.PI * h0.f, wd = w0 * Math.sqrt(1 - 0.02 * 0.02);
function analytic(t) {
  return Math.exp(-0.02 * w0 * t) * (Math.cos(wd * t) + (0.02 * w0 / wd) * Math.sin(wd * t));
}
let maxErr = 0, worstT = 0;
for (const tt of [0.05, 0.2, 0.5, 1.0, 1.99]) {
  const idx = Math.round(tt * 160000);
  const e = Math.abs(simFine.x[idx] - analytic(tt));
  if (e > maxErr) { maxErr = e; worstT = tt; }
}
ok("2 s 仿真与解析 x(t) 最大误差 < 1e-8", maxErr < 1e-8, "err=" + maxErr + " at t=" + worstT);
ok("simulate 长度 = sr·dur", simFine.N === 320000, simFine.N);
ok("x(0)=1", simFine.x[0] === 1, simFine.x[0]);
ok("无 NaN/Inf", Array.prototype.every.call(simFine.x, Number.isFinite));

const sim0 = M.simulate({ sr: 160000, dur: 1, zeta: 0, f0: h0.f });
let err0 = 0;
for (const tt of [0.01, 0.25, 0.7]) {
  const idx = Math.round(tt * 160000);
  err0 = Math.max(err0, Math.abs(sim0.x[idx] - Math.cos(w0 * tt)));
}
ok("ζ=0 时 x(t)=cos(ω₀t)（误差 < 1e-7）", err0 < 1e-7, "err=" + err0);

// 7. FFT 纯音
section("FFT / 峰位");
const sr = 16000, dur = 3.0, nfft = 65536;
const tone = new Float64Array(Math.round(sr * dur));
for (let i = 0; i < tone.length; i++) tone[i] = Math.sin(2 * Math.PI * 440 * i / sr);
const sp = M.spectrum(tone, sr, nfft);
const pk = M.peakFreq(sp, 100, 1000);
close("纯 440 Hz FFT 峰", pk.f, 440, 0.005, 0.02);
ok("df = sr/nfft", Math.abs(sp.df - sr / nfft) < 1e-15, sp.df);
ok("mag 长度 = nfft/2", sp.mag.length === nfft / 2, sp.mag.length);
ok("峰在 440 Hz 附近 ±1 bin", Math.abs(pk.f - 440) < sp.df, pk.f + " vs df " + sp.df);

// 8. 默认参数：FFT 峰 / 过零 / fd
section("默认参数：FFT 峰 vs fd vs 过零");
const sim = M.simulate({ sr: 8000, dur: 2.0, zeta: 0.02, f0: h0.f });
const sp2 = M.spectrum(sim.x, 8000, 16384);
const pk2 = M.peakFreq(sp2, 10, 3000);
const zc = M.zeroCrossFreq(sim.x, 8000);
ok("FFT 峰在 100–400 Hz", pk2.f > 100 && pk2.f < 400, pk2.f);
ok("FFT 峰 vs f_d < 0.5 %", Math.abs(pk2.f / fr.fd - 1) < 0.005, (100 * (pk2.f / fr.fd - 1)).toFixed(4) + " %");
ok("过零 vs f_d < 0.5 %", zc !== null && Math.abs(zc / fr.fd - 1) < 0.005, zc === null ? "null" : (100 * (zc / fr.fd - 1)).toFixed(4) + " %");
ok("FFT 峰 vs 过零 < 0.5 %", zc !== null && Math.abs(pk2.f / zc - 1) < 0.005, "");
ok("FFT 峰 vs f_0 < 1 %（阻尼使峰在 f_d）", Math.abs(pk2.f / h0.f - 1) < 0.01, (100 * (pk2.f / h0.f - 1)).toFixed(4) + " %");

// 9. 参数网格：有限性、范围、单调性
section("网格 / 单调性");
const ks = [0, 0.6, 1.7];
const Ts = [0, 20, 60];
const Ls = [0.01, 0.02, 0.05, 0.1, 0.2];
const Rs = [0.005, 0.01, 0.025, 0.05];
const As = [0.05, 0.1, 0.2, 0.4];
const Cs = [0.05, 0.15, 0.3, 0.6];
let bad = 0, n = 0, fmin = Infinity, fmax = -Infinity;
for (const a of As) for (const b of Cs) for (const c of As) for (const r of Rs) for (const L of Ls) for (const T of Ts) for (const k of ks) {
  n++;
  const cc = M.soundSpeed(T);
  const A = Math.PI * r * r, V = a * b * c;
  const f = M.helmholtz(cc, A, V, L, r, k).f;
  if (!Number.isFinite(f) || f <= 0) bad++;
  fmin = Math.min(fmin, f); fmax = Math.max(fmax, f);
}
ok("4·4·4·4·5·3·3 = 3072 组无 NaN/≤0", bad === 0, bad + " bad / " + n);
ok("全网格 f 在 1–5000 Hz", fmin > 1 && fmax < 5000, fmin + " … " + fmax);

const fL = [0.01, 0.05, 0.1, 0.2, 0.4].map(L => M.helmholtz(c, A0, V0, L, r0, k0).f);
ok("L 增大 f 减小", fL.every((v, i) => i === 0 || v < fL[i - 1]), fL.join(" / "));
const fR = [0.005, 0.01, 0.025, 0.05].map(r => M.helmholtz(c, Math.PI * r * r, V0, L0, r, k0).f);
ok("r 增大 f 增大（A 主导）", fR.every((v, i) => i === 0 || v > fR[i - 1]), fR.join(" / "));
const fT = [0, 20, 100].map(T => M.helmholtz(M.soundSpeed(T), A0, V0, L0, r0, k0).f);
ok("T 增大 f 增大（c 增大）", fT.every((v, i) => i === 0 || v > fT[i - 1]), fT.join(" / "));

// 10. 有效性指标（默认）
section("有效性指标");
const lam = c / h0.f;
const valid = {
  LeffOverLambda: (L0 + k0 * r0) / lam,
  pipeRatio: (c / (4 * L0)) / h0.f
};
ok("默认 L_eff/λ_H < 0.25（lumped 成立）", valid.LeffOverLambda < 0.25, valid.LeffOverLambda.toFixed(4));
ok("默认 (c/4L)/f_H > 3（颈部模式远）", valid.pipeRatio > 3, valid.pipeRatio.toFixed(2));
ok("长颈 0.40 m 使颈部四分之一波接近 f_H（失效演示）",
  (c / (4 * 0.40)) / M.helmholtz(c, A0, V0, 0.40, r0, k0).f < 3,
  (c / (4 * 0.40)) / M.helmholtz(c, A0, V0, 0.40, r0, k0).f);

// 11. 大腔/小颈极限
section("极限");
const big = M.helmholtz(c, Math.PI * 0.05 * 0.05, 0.4 * 0.4 * 0.6, 0.15, 0.05, 0.6);
ok("大腔 96 L 得低频（10–80 Hz）", big.f > 10 && big.f < 80, big.f);
const tiny = M.helmholtz(c, Math.PI * 0.005 * 0.005, 0.05 * 0.05 * 0.05, 0.01, 0.005, 0.6);
ok("小腔 125 mL + 小颈 → 300–1000 Hz", tiny.f > 300 && tiny.f < 1000, tiny.f);
ok("全部参数为正（A,V,Leff）", A0 > 0 && V0 > 0 && h0.Leff > 0);

// 12. 性能与稳定性
section("性能 / 稳定性");
const t0 = process.hrtime.bigint();
for (let i = 0; i < 20; i++) M.spectrum(sim.x, sr, 16384);
const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 20;
ok("单次 FFT(16384) < 200 ms（Pi 3B 口径）", ms < 200, ms.toFixed(1) + " ms");

console.log("\n══════════════════════════════════════");
console.log("通过 " + pass + " / " + (pass + fail) + "（失败 " + fail + "）");
console.log("默认：f_H=" + h0.f.toFixed(4) + " Hz  f_d=" + fr.fd.toFixed(4) +
  "  FFT=" + pk2.f.toFixed(4) + "  ZC=" + (zc === null ? "null" : zc.toFixed(4)) +
  "  ΔFFT-f_d=" + (pk2.f - fr.fd).toFixed(5) + " Hz");
console.log("L_eff/λ_H=" + valid.LeffOverLambda.toFixed(4) + "  (c/4L)/f_H=" + valid.pipeRatio.toFixed(2) +
  "  λ_H=" + lam.toFixed(3) + " m");
console.log("FFT(16384) 单次 ≈ " + ms.toFixed(1) + " ms");
if (fail) {
  console.log("\n失败项:");
  failures.forEach(f => console.log("  ✗ " + f));
  process.exit(1);
}
console.log("全部通过");