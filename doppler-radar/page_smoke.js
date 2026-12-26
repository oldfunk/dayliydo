/* page_smoke.js — 桩 DOM/Canvas 冒烟：加载页面两个 <script>，驱动三模式、滑块、预设、播放/停止/重置、resize、rAF。
   运行：node page_smoke.js */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const scriptBlocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (scriptBlocks.length !== 2) { console.error("script 块数 " + scriptBlocks.length + "（预期 2）"); process.exit(2); }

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

function makeCtx2d() {
  const noop = () => {};
  return new Proxy({}, {
    get(t, prop) {
      if (typeof prop === "string") return noop;
      return undefined;
    },
    set() { return true; }
  });
}
function makeEl(id) {
  const el = {
    id: id || "",
    value: "0",
    className: "",
    style: {},
    children: [],
    listeners: {},
    clientWidth: 800,
    clientHeight: 360,
    width: 0,
    height: 0,
    _text: "",
    _attrs: {}
  };
  const firstChild = { nodeValue: "" };
  Object.defineProperty(el, "firstChild", { get() { return firstChild; } });
  Object.defineProperty(el, "textContent", {
    get() { return this._text || this.children.map(c => c.textContent).join(""); },
    set(v) { this._text = String(v); if (v === "") this.children.length = 0; if (typeof v === "string") firstChild.nodeValue = v; }
  });
  el.addEventListener = function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); };
  el.fire = function (t) { (this.listeners[t] || []).forEach(fn => fn.call(this, { target: this })); };
  el.appendChild = function (c) { this.children.push(c); c.parent = this; return c; };
  el.querySelectorAll = function () { return []; };
  el.closest = function () { return null; };
  el.getContext = function () { return makeCtx2d(); };
  el.setAttribute = function (k, v) { this._attrs[k] = v; };
  el.getAttribute = function (k) { return this._attrs[k] || null; };
  el.removeAttribute = function (k) { delete this._attrs[k]; };
  el.focus = function () {};
  return el;
}

const ids = ["inF0", "inT", "inD", "inVs", "inVo", "inVr", "presets", "btnPlay", "btnStop", "btnReset",
  "fBig", "fSub", "agreeBadge", "readouts", "formulaText", "mainStats", "validStats", "validText",
  "validBadge", "sceneBadge", "sigBadge", "plotBadge", "stageHead", "waveHead", "plotHead",
  "stageHint", "plotHint", "stageLegend", "waveLegend", "plotLegend", "checkBody", "audioHint",
  "outF0", "outT", "outD", "outVs", "outVo", "outVr", "labD", "labVs", "rowVs", "rowVo", "rowVr",
  "stage", "wave", "plot", "foot", "modeChips"];
const els = {};
for (const id of ids) els[id] = makeEl(id);
els.inF0.value = "440"; els.inT.value = "20"; els.inD.value = "120";
els.inVs.value = "30"; els.inVo.value = "0"; els.inVr.value = "30";

const modeChips = ["direct", "flyby", "echo"].map(m => {
  const c = makeEl("chip-" + m);
  c.setAttribute("data-mode", m);
  c.className = m === "direct" ? "chip on" : "chip";
  return c;
});
els.modeChips.querySelectorAll = function () { return modeChips; };

let rafCb = null;
const sandbox = {
  document: {
    getElementById: id => els[id] || null,
    querySelectorAll: sel => sel === "#modeChips .chip" ? modeChips : [],
    createElement: tag => makeEl(tag),
    createTextNode: txt => ({ textContent: String(txt) })
  },
  performance: { now: () => 1000 },
  requestAnimationFrame: fn => { rafCb = fn; return 1; },
  devicePixelRatio: 1,
  console: console,
  addEventListener: function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
  listeners: {}
};
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const s of scriptBlocks) vm.runInContext(s, sandbox);
const M = sandbox.__MODEL__;

// 1. 初始化默认（直达）
ok("MODEL 已导出", !!M);
ok("默认大读数 482.144 Hz", has(els.fBig, "482.144"), els.fBig.textContent);
ok("默认场景徽标", has(els.sceneBadge, "球面扩张"));
ok("默认一致徽标", has(els.agreeBadge, "逐位吻合"));
ok("默认核对表 5 行", els.checkBody.children.length === 5, els.checkBody.children.length);
ok("默认主统计 4 项", els.mainStats.children.length === 4);
ok("默认有效性 4 项", els.validStats.children.length === 4);
ok("默认提示含公式", has(els.formulaText, "(c+v_o)/(c−v_s)"));
ok("默认预设 4 个", els.presets.children.length === 4);
ok("默认 outF0", els.outF0.textContent === "440");
ok("默认 outVs", els.outVs.textContent === "30");
ok("默认 outD", els.outD.textContent === "120");
ok("波前不变量读数", has(els.readouts, "max|cΔt"));
ok("画布已按 dpr 设宽", els.wave.width === 800 && els.plot.width === 800);
ok("rAF 已注册", typeof rafCb === "function");
rafCb(1500);
ok("rAF 回调可绘制无异常", true);
ok("stage 画布已按 dpr 设宽", els.stage.width === 800);

// 2. 直达滑块：源速度提高 → 频率升高
els.inVs.value = "80"; els.inVs.fire("input");
ok("v_s=80 频率升高", has(els.fBig, "591.") || Number(els.fBig.children[0].textContent) > 560, els.fBig.textContent);
ok("v_s 标签同步", els.outVs.textContent === "80");
els.inVo.value = "20"; els.inVo.fire("input");
ok("v_o=20 再升高", Number(els.fBig.children[0].textContent) > 591, els.fBig.textContent);
els.inF0.value = "220"; els.inF0.fire("input");
ok("f0=220 频率约为一半", Number(els.fBig.children[0].textContent) < 330, els.fBig.textContent);
els.inT.value = "35"; els.inT.fire("input");
ok("气温标签同步", els.outT.textContent === "35");
els.inD.value = "250"; els.inD.fire("input");
ok("距离标签同步", els.outD.textContent === "250");

// 3. 直达预设
els.presets.children[3].fire("click"); // 高速逼近（近似失准）
ok("高速预设 vs=140", els.outVs.textContent === "140");
ok("高速预设仍逐位吻合", has(els.agreeBadge, "逐位吻合"), els.agreeBadge.textContent);
ok("高速预设表仍有线性近似", has(els.checkBody.children[4].textContent, "线性近似"));

// 4. 切换到掠过
modeChips[1].fire("click");
ok("掠过场景徽标", has(els.sceneBadge, "掠过"));
ok("掠过隐藏 vo", els.rowVo.style.display === "none");
ok("掠过隐藏 vr", els.rowVr.style.display === "none");
ok("掠过标签改为 u", has(els.labVs, "掠过速度 u"));
ok("掠过距离标签改为 b", has(els.labD, "最近距离 b"));
ok("掠过主读数接近时最高", has(els.fBig, "接近时最高"));
ok("掠过最大差徽标", has(els.plotBadge, "最大差"));
ok("掠过核对表 4 行", els.checkBody.children.length === 4);
ok("掠过预设 3 个", els.presets.children.length === 3);
ok("掠过过零读数", has(els.mainStats.children[2].textContent, "实测过零"));
rafCb(2500);
ok("掠过 rAF 绘制无异常", true);
els.inVs.value = "100"; els.inVs.fire("input");
ok("掠过 u 滑块同步", els.outVs.textContent === "100");
ok("掠过 u 生效于公式", has(els.formulaText, "u²τ"));
els.presets.children[1].fire("click");
ok("掠过预设 u=120", els.outVs.textContent === "120");

// 5. 切换到回声
modeChips[2].fire("click");
ok("回声场景徽标", has(els.sceneBadge, "双程反射"));
ok("回声隐藏 vs", els.rowVs.style.display === "none");
ok("回声显示 vr", els.rowVr.style.display === "none" ? false : true);
ok("回声主读数拍频", has(els.fSub, "拍频"));
ok("回声核对表 5 行", els.checkBody.children.length === 5);
ok("回声预设 4 个", els.presets.children.length === 4);
ok("回声一致徽标", has(els.agreeBadge, "双程逐位吻合"), els.agreeBadge.textContent);
ok("回声含拍频路径", has(els.checkBody.children[4].textContent, "拍频反算"));
ok("回声含反演速度", has(els.readouts, "拍频→速度"));
rafCb(3500);
ok("回声 rAF 绘制无异常", true);
els.inVr.value = "-40"; els.inVr.fire("input");
ok("远离目标 vr=-40", els.outVr.textContent === "-40");
ok("远离时回波频率 <440", Number(els.fBig.children[0].textContent) < 440, els.fBig.textContent);
els.presets.children[0].fire("click");
ok("声呐预设 vr=30", els.outVr.textContent === "30");
ok("声呐预设反演速度 30", has(els.mainStats.children[2].textContent, "30.000"), els.mainStats.children[2].textContent);

// 6. 播放 / 停止 / 重置 / resize（无 AudioContext 分支）
els.btnPlay.fire("click");
ok("无 AudioContext 提示", has(els.audioHint, "不支持 WebAudio"), els.audioHint.textContent);
els.btnStop.fire("click");
ok("停止恢复提示", has(els.audioHint, "需点击按钮激活"));
els.btnReset.fire("click");
ok("重置回到直达默认", has(els.sceneBadge, "球面扩张") && els.outVs.textContent === "30");
ok("重置频率回 482.144", has(els.fBig, "482.144"));
els.wave.clientWidth = 520;
sandbox.window.dispatchEvent = null;
ok("resize 监听注册", (els.stage.listeners || {}).resize === undefined);
// resize 挂在 window 上
ok("window resize 可触发", (sandbox.window.listeners && sandbox.window.listeners.resize) ? true : false);
if (sandbox.window.listeners && sandbox.window.listeners.resize) sandbox.window.listeners.resize.forEach(fn => fn());

console.log("\n=== page_smoke: " + pass + " 通过 / " + fail + " 失败 ===");
if (fail) { failures.forEach(f => console.log("  FAIL: " + f)); process.exit(1); }
