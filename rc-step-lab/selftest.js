/* selftest.js — 从 index.html 抽取 MODEL 块（不复制物理代码），用 node 跑数值断言。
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
vm.runInContext(src + "\n;globalThis.__MODEL_TEST__ = (typeof MODEL !== 'undefined') ? MODEL : null;", sandbox);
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

// 1. 单位与基本积分器
section("单位 / RK4 基本性质");
close("tauOf(1000, 220) = 0.22 s", M.tauOf(1000, 220), 0.22, 1e-15);
close("tauOf(100, 10) = 0.001 s", M.tauOf(100, 10), 0.001, 1e-15);
{
  // 线性 ODE dV/dt = -V/τ 的 RK4：单步放大因子应逼近 exp(-dt/τ)
  const tau = 0.22, dt = 0.001;
  const got = M.rk4Step(function (t, V) { return -V / tau; }, 0, 1, dt);
  close("RK4 单步放大因子 vs exp(-dt/tau)", got, Math.exp(-dt / tau), 1e-13);
  // 常数导数时 RK4 精确
  close("RK4 常导数精确", M.rk4Step(function () { return 3; }, 0, 2, 0.1), 2.3, 1e-15);
}

// 2. 阶跃：解析 vs RK4 网格、两条独立 τ 测量、能量账目
section("阶跃充电 / 放电（解析 vs RK4 vs 独立测 τ vs 能量）");
{
  const grid = [
    { Vs: 12, R: 1000, C: 220, V0: 0 },
    { Vs: 3, R: 2200, C: 470, V0: 15 },
    { Vs: 9, R: 6800, C: 680, V0: 0 },
    { Vs: 5, R: 100, C: 100, V0: 0 },
    { Vs: 24, R: 4700, C: 33, V0: 6 },
    { Vs: 1, R: 10000, C: 1000, V0: 0 }
  ];
  let worstErr = 0, worstSlope = 0, worstHalf = 0, worstEnergy = 0;
  for (const raw of grid) {
    const cfg = M.makeConfig(Object.assign({ mode: "step" }, raw));
    const tr = M.simulateTrace(cfg), st = M.steady(cfg);
    const err = M.maxAnalyticError(cfg, tr), meas = M.measureTau(cfg, tr, st);
    const eng = M.energyLedger(cfg, tr);
    close("稳态 Vinf (" + raw.R + "/" + raw.C + ")", st.Vinf, cfg.Vs, 1e-15);
    close("τ = R*C*1e-6", cfg.tau, raw.R * raw.C * 1e-6, 1e-15);
    ok("解析 vs RK4 < 1e-6 rel", err.rel < 1e-6, "rel=" + err.rel.toExponential(2));
    worstErr = Math.max(worstErr, err.rel);
    const eSlope = Math.abs(meas.slopeTau / cfg.tau - 1);
    ok("初斜率测 τ < 5e-4", eSlope < 5e-4, "rel=" + eSlope.toExponential(2));
    worstSlope = Math.max(worstSlope, eSlope);
    const eHalf = Math.abs(meas.halfTau / cfg.tau - 1);
    ok("半衰测 τ < 5e-5", eHalf < 5e-5, "rel=" + eHalf.toExponential(2));
    worstHalf = Math.max(worstHalf, eHalf);
    close("半衰时刻 = τ ln2", meas.halfTime, cfg.tau * M.LN2, 5e-5);
    ok("能量闭合 < 1e-7 rel", eng.relResid < 1e-7, "rel=" + eng.relResid.toExponential(2));
    worstEnergy = Math.max(worstEnergy, eng.relResid);
    close("闭式 W = 数值 W", eng.Wclosed, eng.W, 1e-6);
    close("闭式 E_R = 数值 E_R", eng.ERclosed, eng.ER, 1e-6);
    ok("放电时 ΔE_C < 0", raw.V0 > raw.Vs ? eng.dEC < 0 : eng.dEC > 0);
    ok("轨迹无 NaN", tr.v.every(function (v) { return isFinite(v); }) && isFinite(eng.W));
  }
  console.log("  网格最差：解析/RK4 rel=" + worstErr.toExponential(2) +
    "，初斜率 τ rel=" + worstSlope.toExponential(2) +
    "，半衰 τ rel=" + worstHalf.toExponential(2) +
    "，能量 rel=" + worstEnergy.toExponential(2));
  ok("最差解析偏差 < 1e-6", worstErr < 1e-6);
  ok("最差能量残差 < 1e-7", worstEnergy < 1e-7);
}

// 3. 半衰点/τ 点的电压值核对（63.213% 与 50%）
section("半衰点与 τ 点的电压分位");
{
  const cfg = M.makeConfig({ mode: "step", Vs: 12, R: 1000, C: 220, V0: 2 });
  const tr = M.simulateTrace(cfg), st = M.steady(cfg), meas = M.measureTau(cfg, tr, st);
  close("t½ 处走到总变化的 50%", M.analyticAt(cfg, meas.halfTime), 2 + (12 - 2) * 0.5, 1e-6);
  close("τ 处走到总变化的 1-1/e", M.analyticAt(cfg, cfg.tau), 2 + (12 - 2) * (1 - Math.exp(-1)), 1e-14);
}

// 4. 方波：分段点、解析递推 vs RK4、稳态纹波与平均电压
section("方波（事件对齐 RK4 / 闭式稳态 / 电荷守恒）");
{
  const grid = [
    { Vs: 10, R: 1000, C: 220, V0: 0, period: 4, duty: 0.5 },
    { Vs: 12, R: 1000, C: 220, V0: 0, period: 4, duty: 0.2 },
    { Vs: 5, R: 1000, C: 470, V0: 0, period: 0.8, duty: 0.5 },
    { Vs: 8, R: 2200, C: 100, V0: 3, period: 12, duty: 0.8 },
    { Vs: 9, R: 330, C: 330, V0: 0, period: 0.5, duty: 0.35 }
  ];
  let worstErr = 0, worstRipple = 0, worstAvg = 0, worstEnergy = 0;
  for (const raw of grid) {
    const cfg = M.makeConfig(Object.assign({ mode: "square" }, raw));
    const tr = M.simulateTrace(cfg), st = M.steady(cfg);
    const err = M.maxAnalyticError(cfg, tr), eng = M.energyLedger(cfg, tr), sq = M.squareChecks(cfg, tr, st);
    const bp = M.breakpoints(cfg);
    ok("分段点单调且覆盖 span", bp[0] === 0 && bp[bp.length - 1] === cfg.span &&
      bp.every(function (t, k) { return k === 0 || t > bp[k - 1]; }));
    ok("分段点全部落在开关时刻", bp.slice(0, -1).every(function (t) {
      const q = t / cfg.period, frac = q - Math.floor(q);
      return Math.abs(frac) < 1e-10 || Math.abs(frac - 1) < 1e-10 || Math.abs(frac - cfg.duty) < 1e-10;
    }));
    ok("积分分段与区间一一对应", tr.ranges.length === bp.length - 1 &&
      tr.ranges[0].from === 0 && tr.ranges[tr.ranges.length - 1].to === tr.t.length - 1);
    ok("解析递推 vs RK4 < 1e-5 rel", err.rel < 1e-5, "rel=" + err.rel.toExponential(2));
    worstErr = Math.max(worstErr, err.rel);
    const eRip = Math.abs(sq.rippleMeas / st.ripple - 1);
    ok("纹波实测 vs 闭式 < 2e-4", eRip < 2e-4, "rel=" + eRip.toExponential(2));
    worstRipple = Math.max(worstRipple, eRip);
    const eAvg = Math.abs(sq.avgV - sq.avgVs);
    ok("稳态 ⟨V⟩ = D·V_s < 2e-3 V", eAvg < 2e-3, "diff=" + eAvg.toExponential(2));
    worstAvg = Math.max(worstAvg, eAvg);
    ok("能量闭合 < 1e-6 rel", eng.relResid < 1e-6, "rel=" + eng.relResid.toExponential(2));
    worstEnergy = Math.max(worstEnergy, eng.relResid);
    ok("激励只取 0 或 V_s", tr.vs.every(function (v) { return v === 0 || v === cfg.Vs; }));
  }
  console.log("  网格最差：解析/RK4 rel=" + worstErr.toExponential(2) +
    "，纹波 rel=" + worstRipple.toExponential(2) +
    "，均值差=" + worstAvg.toExponential(2) + " V，能量 rel=" + worstEnergy.toExponential(2));
  ok("最差解析偏差 < 1e-5", worstErr < 1e-5);
  ok("最差能量残差 < 1e-6", worstEnergy < 1e-6);
  // 占空比极限：D→1 时纹波趋零、上限逼近 V_s
  {
    const cfg = M.makeConfig({ mode: "square", Vs: 12, R: 1000, C: 220, V0: 0, period: 4, duty: 0.999 });
    const half = M.makeConfig({ mode: "square", Vs: 12, R: 1000, C: 220, V0: 0, period: 4, duty: 0.5 });
    close("D=0.999 上限逼近 V_s", M.steady(cfg).Vhi, 12, 2e-3);
    ok("D=0.999 纹波远小于 D=0.5", M.steady(cfg).ripple < M.steady(half).ripple / 50);
    close("D=0.999 纹波 = 闭式", M.steady(cfg).ripple,
      12 * (1 - Math.exp(-0.999 * 4)) * (1 - Math.exp(-0.001 * 4)) / (1 - Math.exp(-4)), 1e-12);
  }
}

// 5. 分压源：戴维南等效 vs 全节点方程，三支路能量
section("分压源 · 戴维南等效与节点方程");
{
  const grid = [
    { Vs: 12, Ra: 1000, Rb: 1000, C: 220, V0: 0 },
    { Vs: 12, Ra: 1000, Rb: 220, C: 470, V0: 0 },
    { Vs: 9, Ra: 4700, Rb: 1000, C: 330, V0: 0 },
    { Vs: 15, Ra: 330, Rb: 4700, C: 100, V0: 10 }
  ];
  let worstErr = 0, worstEnergy = 0;
  for (const raw of grid) {
    const cfg = M.makeConfig(Object.assign({ mode: "thevenin" }, raw));
    const tr = M.simulateTrace(cfg), st = M.steady(cfg);
    const err = M.maxAnalyticError(cfg, tr), eng = M.energyLedger(cfg, tr), meas = M.measureTau(cfg, tr, st);
    close("V_th = Vs*Rb/(Ra+Rb)", cfg.Vth, raw.Vs * raw.Rb / (raw.Ra + raw.Rb), 1e-15);
    close("R_th = Ra||Rb", cfg.Rth, raw.Ra * raw.Rb / (raw.Ra + raw.Rb), 1e-15);
    close("τ = R_th*C", cfg.tauEff, cfg.Rth * raw.C * 1e-6, 1e-15);
    close("稳态终压 = V_th", st.Vinf, cfg.Vth, 1e-15);
    ok("全节点 RK4 vs 戴维南解析 < 1e-6 rel", err.rel < 1e-6, "rel=" + err.rel.toExponential(2));
    worstErr = Math.max(worstErr, err.rel);
    const eSlope = Math.abs(meas.slopeTau / cfg.tauEff - 1);
    ok("初斜率测 τ < 5e-4", eSlope < 5e-4, "rel=" + eSlope.toExponential(2));
    const eHalf = Math.abs(meas.halfTau / cfg.tauEff - 1);
    ok("半衰测 τ < 5e-5", eHalf < 5e-5, "rel=" + eHalf.toExponential(2));
    // 闭式电源做功 / 总耗散（解析积分 i_Ra = V_s/(Rₐ+R_b) + (V_th−V₀)e^(−t/τ)/Rₐ）
    close("闭式 W = 数值 W", eng.Wclosed, eng.W, 2e-6);
    close("闭式 E_R = 数值 E_R", eng.ERclosed, eng.ER, 2e-6);
    ok("三支路能量闭合 < 1e-6 rel", eng.relResid < 1e-6, "rel=" + eng.relResid.toExponential(2));
    worstEnergy = Math.max(worstEnergy, eng.relResid);
    ok("节点导数与戴维南导数一致", (function () {
      const V = (raw.V0 + cfg.Vth) / 2;
      const a = M.deriv(cfg, 0, V), b = (cfg.Vth - V) / cfg.tauEff;
      return Math.abs(a - b) <= 1e-13 * Math.max(Math.abs(a), 1);
    })());
  }
  console.log("  网格最差：节点/戴维南 rel=" + worstErr.toExponential(2) +
    "，能量 rel=" + worstEnergy.toExponential(2));
  ok("最差节点偏差 < 1e-6", worstErr < 1e-6);
  ok("最差能量残差 < 1e-6", worstEnergy < 1e-6);
}

// 6. 极限与数值稳健性
section("极限退化 / 稳健性");
{
  // Rb → 极大时，分压源退化为普通 RC 阶跃
  const a = M.makeConfig({ mode: "step", Vs: 12, R: 1000, C: 220, V0: 0 });
  const b = M.makeConfig({ mode: "thevenin", Vs: 12, Ra: 1000, Rb: 1e12, C: 220, V0: 0 });
  close("Rb 极大 → V_th = V_s", b.Vth, 12, 1e-9);
  close("Rb 极大 → τ 相同", b.tauEff, a.tau, 1e-9);
  const ta = M.simulateTrace(a), tb = M.simulateTrace(b);
  close("Rb 极大 → 终压相同", tb.v[tb.v.length - 1], ta.v[ta.v.length - 1], 1e-8);
  // Vs = V0 的平凡解
  const z = M.makeConfig({ mode: "step", Vs: 5, R: 1000, C: 220, V0: 5 });
  const tz = M.simulateTrace(z);
  ok("Vs=V0 全轨迹恒为 5 V", tz.v.every(function (v) { return Math.abs(v - 5) < 1e-12; }));
  ok("Vs=V0 能量全为 0", Math.abs(M.energyLedger(z, tz).W) < 1e-12);
  // 极小/极大时间常数都不产生 NaN
  for (const p of [{ R: 100, C: 10 }, { R: 10000, C: 1000 }]) {
    for (const mode of ["step", "square", "thevenin"]) {
      const cfg = M.makeConfig(Object.assign({ mode: mode }, p));
      const tr = M.simulateTrace(cfg), eng = M.energyLedger(cfg, tr);
      ok(mode + " " + p.R + "/" + p.C + " 无 NaN",
        tr.v.every(function (v) { return isFinite(v); }) && isFinite(eng.W) && isFinite(eng.relResid));
      ok(mode + " " + p.R + "/" + p.C + " 能量闭合", eng.relResid < 1e-5,
        "rel=" + eng.relResid.toExponential(2));
    }
  }
}

console.log("\n" + (fail === 0 ? "PASS" : "FAIL") + "：" + pass + " 通过 / " + fail + " 失败");
if (fail) { failures.forEach(function (f) { console.log("  ✗ " + f); }); process.exit(1); }
