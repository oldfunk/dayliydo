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
  if (cond) pass++;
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

const c20 = M.soundSpeed(20);

// 1. 声速与二次方程
section("声速 / 二次方程");
close("v(0)=331.3", M.soundSpeed(0), 331.3, 1e-14);
close("v(20)=343.215 (1e-3)", c20, 343.215, 1e-3);
ok("v(40) > v(20) > v(0)", M.soundSpeed(40) > c20 && c20 > M.soundSpeed(0));
{
  const rs = M.quadRoots(1, -3, 2);
  close("quadRoots 1,2", rs[0], 1, 1e-14);
  close("quadRoots 2", rs[1], 2, 1e-14);
  // 稳定求根：a 极小时不该溢出
  const rr = M.quadRoots(1e-18, 1, -1);
  close("quadRoots 病态 a", rr[rr.length - 1], 1, 1e-12);
}

// 2. 延迟时刻求解：正/反解互逆 + 球面不变量
section("延迟时刻求解（正/反互逆 + 球面不变量）");
{
  const cfg = M.directCfg({ vs: 30, vo: 10, D: 120 });
  for (const tau of [-0.5, -0.1, 0, 0.05, 0.3]) {
    const t = M.solveArrival(cfg.S0, cfg.uS, cfg.O0, cfg.uO, c20, tau);
    ok("t>=tau (tau=" + tau + ")", t !== null && t >= tau - 1e-12);
    const back = M.solveEmit(cfg.S0, cfg.uS, cfg.O0, cfg.uO, c20, t);
    close("solveEmit(solveArrival(tau))", back, tau, 1e-10, 1e-10);
    const g = M.geomRay(cfg, tau, t);
    close("球面不变量 c(t-tau)=|O-S|", c20 * (t - tau), g.r, 1e-12);
  }
  const fcfg = M.flybyCfg({ D: 40, u: 60 });
  for (const t of [-0.4, -0.1, 0, 0.12, 0.5]) {
    const tau = M.solveEmit(fcfg.S0, fcfg.uS, fcfg.O0, fcfg.uO, c20, t);
    const back = M.solveArrival(fcfg.S0, fcfg.uS, fcfg.O0, fcfg.uO, c20, tau);
    close("flyby solveArrival(solveEmit(t))", back, t, 1e-10, 1e-10);
  }
  // 共线闭式核对：源以 vs 朝固定观测者运动，初始距离 D
  // 波前从 x=vs*tau 出发，到达 t 时到 D：c(t-tau)=D-vs*tau
  const cfg2 = M.directCfg({ vs: 40, vo: 0, D: 100 });
  const tau2 = -0.123456;
  const t2 = M.solveArrival(cfg2.S0, cfg2.uS, cfg2.O0, cfg2.uO, c20, tau2);
  close("共线闭式 t=(D+(c-vs)tau)/c", t2, (100 + (c20 - 40) * tau2) / c20, 1e-13);
}

// 3. 直达波：波前计数 vs 精确公式（网格）
section("直达波 · 波前计数 vs 公式");
{
  const f0 = 440;
  const wf0 = M.wavefronts(M.directCfg({ vs: 30, vo: 0, D: 120 }), c20, f0, 64, 0, -120 / c20 - 12 / f0);
  const fArr0 = M.meanRate(wf0.t);
  const fForm0 = M.formulaDirect(c20, f0, 30, 0);
  close("默认公式 = 440c/(c-30)", fForm0, 440 * c20 / (c20 - 30), 1e-14);
  close("默认波前计数 vs 公式", fArr0, fForm0, 1e-9);
  ok("默认波前残差 <1e-11 m", wf0.maxRes < 1e-11, "maxRes=" + wf0.maxRes);
  ok("到达时刻严格递增", wf0.t.every((t, i) => i === 0 || t > wf0.t[i - 1]));

  let worst = 0, worstCase = "";
  for (const vs of [-120, -60, -10, 0, 20, 60, 120]) {
    for (const vo of [-120, -40, 0, 35, 100]) {
      for (const D of [20, 120, 300]) {
        // 从 tRef=0 起算，保证窗口内源不追上观测者（否则 n̂ 反向，公式分支改变）
        const cfg = M.directCfg({ vs, vo, D });
        const wf = M.wavefronts(cfg, c20, f0, 24, 0, 0);
        const fa = M.meanRate(wf.t), ff = M.formulaDirect(c20, f0, vs, vo);
        const rel = Math.abs(fa - ff) / ff;
        if (rel > worst) { worst = rel; worstCase = "vs=" + vs + " vo=" + vo + " D=" + D; }
        ok("网格 " + worstCase, isFinite(fa) && isFinite(ff) && rel < 1e-8, "rel=" + rel.toExponential(2));
      }
    }
  }
  console.log("   直达 105 组最大相对差 = " + worst.toExponential(3) + " (" + worstCase + ")");
}

// 4. 直达波：波形过零 / FFT / 线性近似
section("直达波 · 信号域测量");
{
  const p = { mode: "direct", f0: 440, T: 20, D: 120, vs: 30, vo: 0, sr: M.SR, N: M.NFFT };
  const r = M.computeAll(p);
  close("默认 f_formula", r.fForm, 440 * c20 / (c20 - 30), 1e-14);
  ok("f_zero 与公式差 <0.02 Hz", Math.abs(r.fZero - r.fForm) < 0.02, "fZero=" + r.fZero + " fForm=" + r.fForm);
  ok("f_fft 与公式差 <0.05 Hz", Math.abs(r.fFFT - r.fForm) < 0.05, "fFFT=" + r.fFFT + " fForm=" + r.fForm);
  ok("f_arr 与公式差 <1e-6 Hz", Math.abs(r.fArr - r.fForm) < 1e-6);
  const linErr = (r.fLin - r.fForm) / r.fForm;
  ok("低速线性近似误差 2%-10%", linErr > -0.1 && linErr < 0, "err=" + linErr);
  // 高速时线性近似显著失准
  const hi = M.computeAll({ mode: "direct", f0: 440, T: 20, D: 120, vs: 140, vo: 0, sr: M.SR, N: M.NFFT });
  ok("高速 vs=140 线性近似低估 >15%", (hi.fForm - hi.fLin) / hi.fForm > 0.15,
    "fForm=" + hi.fForm + " fLin=" + hi.fLin);
  ok("高速 f_arr 仍逐位等于公式", Math.abs(hi.fArr - hi.fForm) / hi.fForm < 1e-9);
  ok("高速 f_zero 仍 <0.05 Hz", Math.abs(hi.fZero - hi.fForm) < 0.05, "d=" + (hi.fZero - hi.fForm));
  // fft 纯音标定
  const tone = new Float64Array(M.NFFT);
  for (let i = 0; i < M.NFFT; i++) tone[i] = Math.sin(M.TAU * 523.25 * i / M.SR);
  const tp = M.peakFreq(M.hannFFT(tone), M.SR, 10, M.SR / 2 - 10);
  ok("523.25 Hz 纯音 FFT 峰 <0.05 Hz", Math.abs(tp - 523.25) < 0.05, "peak=" + tp);
  // 零速度退化
  const z = M.computeAll({ mode: "direct", f0: 440, T: 20, D: 120, vs: 0, vo: 0, sr: M.SR, N: M.NFFT });
  close("v_s=v_o=0 时 f=f0", z.fArr, 440, 1e-9);
  ok("零速度过零 <0.02 Hz", Math.abs(z.fZero - 440) < 0.02);
  // 单调性
  const m1 = M.formulaDirect(c20, 440, 10, 0), m2 = M.formulaDirect(c20, 440, 30, 0);
  const m3 = M.formulaDirect(c20, 440, 30, 10), m4 = M.formulaDirect(c20, 440, 30, -10);
  ok("v_s↑→f↑, v_o↑→f↑", m2 > m1 && m3 > m2 && m2 > m4);
}

// 5. 掠过：瞬时频率、过零延迟 b/c
section("掠过 · 扫频与 b/c 延迟");
{
  const p = { mode: "flyby", f0: 440, T: 20, D: 40, u: 60, sr: M.SR, N: M.NFFT };
  const r = M.computeAll(p);
  ok("掠过曲线最大差 <0.01 Hz", r.maxDiff < 0.01, "maxDiff=" + r.maxDiff);
  close("实测过零时刻 = b/c", r.tCross, r.b / r.c, 1e-4, 1e-5);
  const tauA = M.solveEmit(r.cfg.S0, r.cfg.uS, r.cfg.O0, r.cfg.uO, c20, r.tA);
  const tauB = M.solveEmit(r.cfg.S0, r.cfg.uS, r.cfg.O0, r.cfg.uO, c20, r.tB);
  close("窗口起点 f_max = 解析端点值", r.fMax, M.formulaGeneral(c20, r.f0, r.cfg, tauA, r.tA), 1e-6);
  close("窗口终点 f_min = 解析端点值", r.fMin, M.formulaGeneral(c20, r.f0, r.cfg, tauB, r.tB), 1e-6);
  ok("接近端 f>f0，远离端 f<f0", r.fMax > r.f0 && r.fMin < r.f0);
  ok("几何最近点 t=0 与频移过零不同", r.tCross > 0.1, "tCross=" + r.tCross);
  // 多组网格
  let worst = 0, worstCross = 0;
  for (const b of [15, 40, 100]) {
    for (const u of [20, 60, 130]) {
      for (const f0 of [220, 440, 800]) {
        const q = M.computeAll({ mode: "flyby", f0, T: 20, D: b, u, sr: M.SR, N: M.NFFT });
        worst = Math.max(worst, q.maxDiff);
        worstCross = Math.max(worstCross, Math.abs(q.tCross - q.b / q.c));
        ok("掠过网格 b=" + b + " u=" + u + " f0=" + f0,
          q.maxDiff < 0.02 && Math.abs(q.tCross - q.b / q.c) < 1e-3 && q.fMax > f0 && q.fMin < f0,
          "maxDiff=" + q.maxDiff + " dCross=" + (q.tCross - q.b / q.c));
      }
    }
  }
  console.log("   掠过 27 组：maxDiff 最大 " + worst.toExponential(3) + " Hz，|tCross-b/c| 最大 " + worstCross.toExponential(3) + " s");
}

// 6. 回声：双程公式、波前计数、拍频、速度反演
section("回声 · 双程公式 / 拍频 / 速度反演");
{
  const p = { mode: "echo", f0: 440, T: 20, D: 120, vr: 30, sr: M.SR, N: M.NFFT };
  const r = M.computeAll(p);
  close("默认 f_echo = 440(c+30)/(c-30)", r.fForm, 440 * (c20 + 30) / (c20 - 30), 1e-14);
  close("回波波前计数 vs 公式", r.fArr, r.fForm, 1e-9);
  ok("出射/返回球面残差 <1e-10 m", r.wf.maxRes < 1e-10, "maxRes=" + r.wf.maxRes);
  ok("回波 f_zero <0.03 Hz", Math.abs(r.fZero - r.fForm) < 0.03, "d=" + (r.fZero - r.fForm));
  ok("回波 f_fft <0.05 Hz", Math.abs(r.fFFT - r.fForm) < 0.05, "d=" + (r.fFFT - r.fForm));
  ok("拍频 vs 公式差 <0.3 Hz", Math.abs(r.fBeat - (r.fForm - r.f0)) < 0.3,
    "fBeat=" + r.fBeat + " theory=" + (r.fForm - r.f0));
  ok("拍频反算频率 <0.4 Hz", Math.abs(r.fFromBeat - r.fForm) < 0.4);
  close("波前反演速度 = 30 m/s", r.vInv, 30, 1e-8);
  ok("拍频反演速度误差 <0.5 m/s", Math.abs(r.vBeat - 30) < 0.5, "vBeat=" + r.vBeat);
  ok("朴素速度 v≈cΔf/(2f0) 偏大", r.vNaive > 30 && r.vNaive < 35, "vNaive=" + r.vNaive);
  close("朴素误差 = v/(c-v)", (r.vNaive - 30) / 30, 30 / (c20 - 30), 1e-8);

  let worstBeat = 0;
  for (const vr of [-120, -60, -20, -5, 5, 20, 60, 120]) {
    for (const f0 of [220, 440, 700]) {
      const q = M.computeAll({ mode: "echo", f0, T: 20, D: 120, vr, sr: M.SR, N: M.NFFT });
      const theoryBeat = Math.abs(q.fForm - f0);
      const rel = Math.abs(q.fBeat - theoryBeat) / theoryBeat;
      worstBeat = Math.max(worstBeat, rel);
      ok("回声网格 vr=" + vr + " f0=" + f0,
        Math.abs(q.fArr - q.fForm) / q.fForm < 1e-8 &&
        Math.abs(q.vInv - vr) < 1e-5 &&
        rel < 0.03,
        "relBeat=" + rel.toExponential(2) + " vInv=" + q.vInv);
    }
  }
  console.log("   回声 24 组：拍频最大相对误差 " + worstBeat.toExponential(3));
  const z = M.computeAll({ mode: "echo", f0: 440, T: 20, D: 120, vr: 0, sr: M.SR, N: M.NFFT });
  close("vr=0 时 f_echo=f0", z.fArr, 440, 1e-9);
  close("vr=0 时反演速度=0", z.vInv, 0, 1e-9, 1e-9);
}

// 7. 边界与性能
section("边界 / 性能");
{
  const hi = M.computeAll({ mode: "direct", f0: 1000, T: 0, D: 20, vs: 150, vo: 150, sr: M.SR, N: M.NFFT });
  ok("极端组合无 NaN / 有限", isFinite(hi.fForm) && isFinite(hi.fArr) && isFinite(hi.fZero) && isFinite(hi.fFFT));
  ok("极端组合最高频 < 奈奎斯特", hi.fForm < hi.nyq, "fForm=" + hi.fForm + " nyq=" + hi.nyq);
  const t0 = Date.now();
  for (let i = 0; i < 5; i++) M.computeAll({ mode: "direct", f0: 440, T: 20, D: 120, vs: 30, vo: 0, sr: M.SR, N: M.NFFT });
  console.log("   computeAll(direct) 单次约 " + ((Date.now() - t0) / 5).toFixed(1) + " ms");
}

console.log("\n=== selftest: " + pass + " 通过 / " + fail + " 失败 ===");
if (fail) { failures.forEach(f => console.log("  FAIL: " + f)); process.exit(1); }
