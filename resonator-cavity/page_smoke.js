/* page_smoke.js — 桩 DOM/Canvas 冒烟：加载页面两个 <script>，驱动 init、滑块、预设、播放/停止/重置、resize。
   运行：node page_smoke.js */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
const scriptBlocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (scriptBlocks.length !== 2) { console.error("script 块数 " + scriptBlocks.length + "（预期 2）"); process.exit(2); }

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
    clientHeight: 400,
    width: 0,
    height: 0,
    _text: ""
  };
  Object.defineProperty(el, "textContent", {
    get() { return this._text || this.children.map(c => c.textContent).join(""); },
    set(v) { this._text = v; if (v === "") this.children.length = 0; }
  });
  el.addEventListener = function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); };
  el.appendChild = function (c) { this.children.push(c); c.parent = this; return c; };
  el.querySelectorAll = function () { return []; };
  el.closest = function () { return null; };
  el.getContext = function () { return makeCtx2d(); };
  el.setAttribute = function () {};
  el.removeAttribute = function () {};
  el.focus = function () {};
  return el;
}

const ids = ["inA", "inB", "inC", "inR", "inL", "inT", "inZ", "inK",
  "presets", "btnPlay", "btnStop", "btnReset", "fBig", "fSub", "readouts",
  "formulaText", "validStats", "validText", "validBadge", "modeBody",
  "modeTableBadge", "simBadge", "durHint", "srHint", "modeBadge",
  "stage", "spectrum", "audioHint", "outA", "outB", "outC", "outR", "outL", "outT", "outZ"];
const els = {};
for (const id of ids) els[id] = makeEl(id);
els.inA.value = "0.14"; els.inB.value = "0.10"; els.inC.value = "0.18";
els.inR.value = "0.025"; els.inL.value = "0.05"; els.inT.value = "20";
els.inZ.value = "0.02"; els.inK.value = "0.6";

const winListeners = {};
const sandbox = {
  console: console,
  Math: Math,
  JSON: JSON,
  performance: { now: () => 12345 },
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  document: {
    readyState: "complete",
    getElementById: id => els[id] || (els[id] = makeEl(id)),
    createElement: tag => makeEl(tag),
    createTextNode: t => { const e = makeEl("#text"); e.textContent = t; return e; },
    addEventListener: () => {},
    querySelector: () => null
  },
  addEventListener: (t, fn) => { (winListeners[t] = winListeners[t] || []).push(fn); }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.devicePixelRatio = 1;

vm.createContext(sandbox);
vm.runInContext(scriptBlocks[0], sandbox, { filename: "model.js" });
vm.runInContext(scriptBlocks[1], sandbox, { filename: "page.js" });

let pass = 0, fail = 0;
const failures = [];
function ok(name, cond, info) {
  if (cond) pass++; else { fail++; failures.push(name + (info ? "  → " + info : "")); }
}
function txt(el) { return el.children.map(c => c.textContent).join(""); }
function fire(el, type) { (el.listeners[type] || []).forEach(fn => fn({})); }

// 1. init 后的初始状态
ok("fBig 显示默认 f_H", txt(els.fBig).startsWith("189.12"), txt(els.fBig));
ok("fSub 含 L_eff", /L_eff=0\.06500/.test(els.fSub.textContent), els.fSub.textContent);
ok("readouts 18 行", els.readouts.children.length === 18, els.readouts.children.length);
ok("modeBody 12 行", els.modeBody.children.length === 12, els.modeBody.children.length);
ok("validStats 4 项", els.validStats.children.length === 4, els.validStats.children.length);
ok("stage 画布已设置宽高", els.stage.width > 0 && els.stage.height > 0, els.stage.width + "x" + els.stage.height);
ok("spectrum 画布已设置宽高", els.spectrum.width > 0 && els.spectrum.height > 0, els.spectrum.width + "x" + els.spectrum.height);
ok("simBadge 含 FFT 16384", /FFT 16384/.test(els.simBadge.textContent), els.simBadge.textContent);
ok("modeBadge 含 f_H", /f_H 189\.12/.test(els.modeBadge.textContent), els.modeBadge.textContent);
ok("validText 有判定", /有效|失效|临界/.test(els.validText.textContent), els.validText.textContent);
ok("formulaText 含公式", /L_eff/.test(els.formulaText.textContent), els.formulaText.textContent.slice(0, 40));
ok("标签 outA=0.140", els.outA.textContent === "0.140", els.outA.textContent);

// 2. 拖动 a：腔体变大 → f 降低，标签更新
const before = txt(els.fBig);
els.inA.value = "0.20";
fire(els.inA, "input");
const after = txt(els.fBig);
ok("拖动 a=0.20 后 f 变化", before !== after, before + " → " + after);
ok("拖动 a=0.20 后 f < 189.12", parseFloat(after) < 189.12, after);
ok("outA 标签更新为 0.200", els.outA.textContent === "0.200", els.outA.textContent);

// 3. 长颈 0.40 → 失效判定（有效性逻辑端到端）
els.inA.value = "0.14"; fire(els.inA, "input");
els.inL.value = "0.40";
fire(els.inL, "input");
ok("长颈 0.40 后 f 显著下降（< 100 Hz）", parseFloat(txt(els.fBig)) < 100, txt(els.fBig));
ok("长颈后判定为 失效/临界", /失效|临界/.test(els.validText.textContent), els.validText.textContent);
ok("长颈后 validBadge 为 warn", /warn/.test(els.validBadge.className), els.validBadge.className);

// 4. 预设 can（120 mL 罐头）
els.presets.listeners.click[0]({ target: { closest: () => ({ getAttribute: () => "can" }) } });
ok("预设 can 后 f 变化", txt(els.fBig) !== before, txt(els.fBig));
ok("预设 can 后 modeBody 仍 12 行", els.modeBody.children.length === 12);
ok("预设 can 后 validStats 仍 4 项", els.validStats.children.length === 4);
ok("预设 can 后 L 标签=0.030", els.outL.textContent === "0.030", els.outL.textContent);

// 4b. 预设 longneck（L=0.40）应触发失效/临界
els.presets.listeners.click[0]({ target: { closest: () => ({ getAttribute: () => "longneck" }) } });
ok("预设 longneck 触发 失效/临界", /失效|临界/.test(els.validText.textContent), els.validText.textContent);
ok("预设 longneck 后 f < 100 Hz", parseFloat(txt(els.fBig)) < 100, txt(els.fBig));

// 5. 播放（无 AudioContext → 提示，不崩）
els.btnPlay.listeners.click[0]();
ok("播放无 AudioContext 时给提示", /WebAudio/.test(els.audioHint.textContent), els.audioHint.textContent);

// 6. 停止 / 重置
els.btnStop.listeners.click[0]();
ok("停止后提示已停止", /已停止/.test(els.audioHint.textContent), els.audioHint.textContent);
els.btnReset.listeners.click[0]();
ok("重置后回到默认 f", txt(els.fBig) === before, txt(els.fBig));
ok("重置后 inL 回到 0.05", Number(els.inL.value) === 0.05, els.inL.value);

// 7. resize 重绘
ok("注册了 resize 监听", (winListeners.resize || []).length === 1);
winListeners.resize[0]();
ok("resize 无异常且画布仍有效", els.stage.width > 0 && els.spectrum.width > 0);

// 8. 极端参数（f_H < 20 Hz，谱图超出显示范围）不崩
els.inA.value = "0.6"; fire(els.inA, "input");
els.inB.value = "0.6"; fire(els.inB, "input");
els.inC.value = "0.6"; fire(els.inC, "input");
els.inR.value = "0.005"; fire(els.inR, "input");
els.inL.value = "0.40"; fire(els.inL, "input");
ok("极端小颈大腔后 f < 20 Hz", parseFloat(txt(els.fBig)) < 20, txt(els.fBig));
ok("极端参数后 readouts 仍 18 行", els.readouts.children.length === 18, els.readouts.children.length);
ok("极端参数后 validStats 仍 4 项", els.validStats.children.length === 4);

console.log("\n══════════════════════════════════════");
console.log("通过 " + pass + " / " + (pass + fail) + "（失败 " + fail + "）");
if (fail) {
  console.log("\n失败项:");
  failures.forEach(f => console.log("  ✗ " + f));
  process.exit(1);
}
console.log("全部通过");