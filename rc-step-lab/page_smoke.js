/* page_smoke.js — 桩 DOM/Canvas 冒烟：加载页面脚本，驱动三模式、滑块、预设、播放/停止/重置、resize、rAF。
   运行：node page_smoke.js */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const scriptBlocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (scriptBlocks.length !== 1) { console.error("script 块数 " + scriptBlocks.length + "（预期 1）"); process.exit(2); }

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, info) {
  if (cond) pass++;
  else { fail++; failures.push(name + (info ? "  → " + info : "")); }
}
function has(el, needle) {
  if (typeof el === "string") return el.indexOf(needle) >= 0;
  return String((el && el.textContent) || "").indexOf(needle) >= 0;
}

const drawCount = { beginPath: 0, arc: 0, fill: 0, stroke: 0, fillText: 0, fillRect: 0 };
function makeCtx2d() {
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === "string" && prop in drawCount) return () => { drawCount[prop]++; };
      if (typeof prop === "string") return () => {};
      return undefined;
    },
    set() { return true; }
  });
}
function makeEl(id) {
  const el = {
    id: id || "", value: "0", className: "", style: {}, children: [], listeners: {},
    clientWidth: 800, clientHeight: 300, width: 0, height: 0, _text: "", _attrs: {}
  };
  Object.defineProperty(el, "firstChild", { get() { return this.children[0] || null; } });
  Object.defineProperty(el, "textContent", {
    get() { return this._text || this.children.map(c => c.textContent).join(""); },
    set(v) { this._text = String(v); if (v === "") this.children.length = 0; }
  });
  el.addEventListener = function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); };
  el.fire = function (t, ev) { (this.listeners[t] || []).forEach(fn => fn.call(this, ev || { target: this })); };
  el.appendChild = function (c) { this.children.push(c); c.parent = this; return c; };
  el.removeChild = function (c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; };
  el.getContext = function () { return makeCtx2d(); };
  el.setAttribute = function (k, v) { this._attrs[k] = v; };
  el.getAttribute = function (k) { return this._attrs[k] || null; };
  return el;
}

const ids = ["inVs", "inR", "inC", "inV0", "inPeriod", "inDuty", "inRa", "inRb",
  "outVs", "outR", "outC", "outV0", "outPeriod", "outDuty", "outRa", "outRb",
  "rowVs", "rowR", "rowC", "rowV0", "rowPeriod", "rowDuty", "rowRa", "rowRb",
  "modeChips", "presets", "tauVal", "tauUnit", "tauSub", "agreeBadge", "mainStats",
  "formulaText", "readouts", "validStats", "validBadge", "validText",
  "scopeBadge", "scopeHint", "energyBadge", "energyHint", "circuitBadge", "circuitHint",
  "btnPlay", "btnStop", "btnReset", "circuit", "scope", "energy"];
const els = {};
for (const id of ids) els[id] = makeEl(id);
els.inVs.value = "12"; els.inR.value = "1000"; els.inC.value = "220"; els.inV0.value = "0";
els.inPeriod.value = "4"; els.inDuty.value = "0.5"; els.inRa.value = "1000"; els.inRb.value = "1000";

const chipModes = ["step", "square", "thevenin"];
const modeChips = chipModes.map(m => {
  const c = makeEl("chip-" + m);
  c.setAttribute("data-mode", m);
  c.className = m === "step" ? "chip on" : "chip";
  return c;
});
els.modeChips.getElementsByTagName = function (tag) { return tag === "button" ? modeChips : []; };

let rafCb = null;
const sandbox = {
  document: {
    getElementById: id => els[id] || null,
    createElement: tag => makeEl(tag),
    createTextNode: txt => ({ textContent: String(txt) })
  },
  devicePixelRatio: 1,
  console: console,
  requestAnimationFrame: fn => { rafCb = fn; return 1; },
  addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
  listeners: {}
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const s of scriptBlocks) vm.runInContext(s, sandbox);

// 1. 初始化默认（阶跃）
ok("MODEL 已导出", vm.runInContext("typeof MODEL", sandbox) === "object");
ok("默认 τ 读数 220.000 ms", has(els.tauVal, "220.000"), els.tauVal.textContent);
ok("默认单位含 τ = R·C", has(els.tauUnit, "R·C"));
ok("默认一致徽标", has(els.agreeBadge, "全吻合"), els.agreeBadge.textContent);
ok("默认主统计 4 项", els.mainStats.children.length === 4);
ok("默认有效性 4 项", els.validStats.children.length === 4);
ok("默认核对表 10 行", els.readouts.children.length === 10, els.readouts.children.length);
ok("默认预设 4 个", els.presets.children.length === 4);
ok("默认公式含初斜率", has(els.formulaText, "初斜率测 τ"));
ok("默认核对表含五点前向差分", has(els.readouts, "五点前向差分"));
ok("默认核对表含半衰实测", has(els.readouts, "半衰实测"));
ok("默认能量残差在 1e-9 内", !has(els.energyBadge, "偏大") &&
  Math.abs(parseFloat(els.energyBadge.textContent.replace(/[^\d.eE+-]/g, ""))) < 1e-9,
  els.energyBadge.textContent);
ok("默认绘制已发生", drawCount.beginPath > 20 && drawCount.arc > 20 && drawCount.fillText > 10,
  JSON.stringify(drawCount));
ok("三块 canvas 尺寸已按 DPR 设定", els.circuit.width === 800 && els.scope.width === 800 && els.energy.width === 800);
ok("默认隐藏方波与分压滑杆", els.rowPeriod.className === "hidden" && els.rowRa.className === "hidden");
ok("默认显示串联电阻", els.rowR.className === "");

// 2. 滑块：改变 R 与 C → τ 同步更新
els.inR.value = "2000"; els.inR.fire("input");
ok("R=2000 时 τ=440 ms", has(els.tauVal, "440.000"), els.tauVal.textContent);
ok("outR 同步", els.outR.textContent === "2000");
els.inC.value = "100"; els.inC.fire("input");
ok("C=100 时 τ=200 ms", has(els.tauVal, "200.000"), els.tauVal.textContent);
els.inV0.value = "6"; els.inV0.fire("input");
ok("V0=6 读数同步", parseFloat(els.outV0.textContent) === 6, els.outV0.textContent);
ok("带初压仍全吻合", has(els.agreeBadge, "全吻合"));
els.inVs.value = "18"; els.inVs.fire("input");
ok("Vs=18 读数同步", parseFloat(els.outVs.textContent) === 18, els.outVs.textContent);

// 3. 预设
els.presets.children[1].fire("click");
ok("预设「带初压放电」生效", els.outV0.textContent === "15.0" && els.outR.textContent === "2200");
ok("预设后 τ = 1034 ms", has(els.tauVal, "1034.000"), els.tauVal.textContent);

// 4. 切到方波模式
modeChips[1].fire("click");
ok("方波模式 chip 高亮", modeChips[1].className === "chip on" && modeChips[0].className === "chip");
ok("方波显示周期与占空比", els.rowPeriod.className === "" && els.rowDuty.className === "");
ok("方波仍显示串联电阻 R", els.rowR.className === "");
ok("方波预设 3 个", els.presets.children.length === 3);
ok("方波核对表含稳态均值", has(els.readouts, "稳态均值"));
ok("方波核对表含峰峰纹波", has(els.readouts, "峰峰纹波"));
ok("方波提示含电荷守恒", has(els.validText, "净电荷"));
ok("方波仍全吻合", has(els.agreeBadge, "全吻合"), els.agreeBadge.textContent);
const beforeSq = drawCount.fillRect;
els.inDuty.value = "0.25"; els.inDuty.fire("input");
ok("占空比读数同步", els.outDuty.textContent === "0.25");
ok("占空比变化触发重绘", drawCount.fillRect > beforeSq);
els.inPeriod.value = "2"; els.inPeriod.fire("input");
ok("周期读数同步", parseFloat(els.outPeriod.textContent) === 2, els.outPeriod.textContent);

// 5. 切到分压源模式
modeChips[2].fire("click");
ok("分压源 chip 高亮", modeChips[2].className === "chip on");
ok("分压源显示 Ra/Rb", els.rowRa.className === "" && els.rowRb.className === "");
ok("分压源隐藏周期与占空比", els.rowPeriod.className === "hidden" && els.rowDuty.className === "hidden");
ok("分压源预设 3 个", els.presets.children.length === 3);
ok("分压源公式含戴维南", has(els.formulaText, "Vₜₕ"));
ok("分压源读数单位更新", has(els.tauUnit, "Rₜₕ·C"));
ok("分压源仍全吻合", has(els.agreeBadge, "全吻合"), els.agreeBadge.textContent);
els.inRa.value = "4700"; els.inRa.fire("input");
ok("Ra 读数同步", els.outRa.textContent === "4700");
els.inRb.value = "220"; els.inRb.fire("input");
ok("Rb 读数同步", els.outRb.textContent === "220");
ok("重负载后 τ 下降", parseFloat(els.tauVal.textContent) < 220, els.tauVal.textContent);
els.presets.children[0].fire("click");
ok("等臂预设 τ = 110 ms", has(els.tauVal, "110.000"), els.tauVal.textContent);

// 6. 播放 / 停止 / 重置 / resize
els.btnPlay.fire("click");
ok("播放注册了 rAF", typeof rafCb === "function");
const badgeBefore = els.circuitBadge.textContent;
rafCb(1000);
ok("扫描徽标变化", els.circuitBadge.textContent !== badgeBefore, els.circuitBadge.textContent);
els.btnStop.fire("click");
ok("停止回到终态", has(els.circuitBadge, "终态"), els.circuitBadge.textContent);
els.btnReset.fire("click");
ok("恢复默认 τ=220 ms", has(els.tauVal, "220.000"), els.tauVal.textContent);
ok("恢复默认阶跃 chip", modeChips[0].className === "chip on");
ok("恢复默认预设 4 个", els.presets.children.length === 4);
els.circuit.clientWidth = 420;
sandbox.fireResize && sandbox.fireResize();
(sandbox.listeners.resize || []).forEach(fn => fn());
ok("resize 未抛错且重新绘制", els.circuit.width === 420 && drawCount.beginPath > 100);

console.log("\n" + (fail === 0 ? "PASS" : "FAIL") + "：" + pass + " 通过 / " + fail + " 失败");
if (fail) { failures.forEach(f => console.log("  ✗ " + f)); process.exit(1); }
