// 页面冒烟测试（无浏览器）：用桩 DOM/Canvas 载入 index.html 的内联脚本，
// 模拟初始化、滑块输入、端部 chip、预设、播放/停止、重置、探点、resize 与 rAF  tick，
// 检查是否抛错及关键读数（f 公式/测得、表格、比较面板）是否更新。
// 用法：node page_smoke.js（与 index.html 同目录）。纯桩，不替代真实浏览器渲染。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const src = scripts.map((m) => m[1]).find((s) => s.indexOf('pipeMode') >= 0);
if (!src) { console.error('未找到内联脚本（含 pipeMode）'); process.exit(1); }

const CANVASES = new Set(['stage', 'compare', 'spectrum']);

function makeCtx() {
  const grad = { addColorStop() {} };
  const target = {};
  return new Proxy(target, {
    get(t, prop) {
      if (prop === 'createLinearGradient') return () => grad;
      if (prop === 'createRadialGradient') return () => grad;
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'canvas') return null;
      if (prop in t) return t[prop];
      return () => {};
    },
    set(t, prop, v) { t[prop] = v; return true; }
  });
}

function makeCanvas(id) {
  const listeners = {};
  return {
    id: id,
    width: 300,
    height: 150,
    clientWidth: 760,
    clientHeight: 470,
    style: {},
    getContext: () => makeCtx(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 760, height: 470 }),
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    _listeners: listeners
  };
}

const elements = {};
function makeEl(id) {
  const node = {
    id: id,
    tagName: 'DIV',
    value: '0',
    textContent: '',
    className: '',
    min: '0',
    max: '100',
    step: '1',
    children: [],
    _text: null,
    _listeners: {}
  };
  Object.defineProperty(node, 'textContent', {
    get() {
      if (this._text != null && this.children.length === 0) return this._text;
      let s = this._text || '';
      for (const c of this.children) s += (c.textContent != null ? c.textContent : '');
      return s;
    },
    set(v) { this._text = String(v); this.children = []; }
  });
  node.appendChild = (c) => { node.children.push(c); if (c && c.id) elements[c.id] = c; c.parentNode = node; return c; };
  node.removeChild = (c) => { const i = node.children.indexOf(c); if (i >= 0) node.children.splice(i, 1); return c; };
  Object.defineProperty(node, 'firstChild', { get() { return this.children[0] || null; } });
  Object.defineProperty(node, 'childElementCount', { get() { return this.children.length; } });
  node.addEventListener = (ev, fn) => { (node._listeners[ev] = node._listeners[ev] || []).push(fn); };
  node.dispatch = (ev, arg) => { (node._listeners[ev] || []).forEach((fn) => fn.call(node, arg || {})); };
  return node;
}

function el(id) {
  if (!elements[id]) {
    elements[id] = CANVASES.has(id) ? makeCanvas(id) : makeEl(id);
  }
  return elements[id];
}

const listeners = {};
const documentStub = {
  readyState: 'interactive',
  createElement: (tag) => { const e = makeEl('dyn-' + tag); e.tagName = tag.toUpperCase(); return e; },
  createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
  getElementById: (id) => el(id),
  querySelectorAll: () => [],
  addEventListener: () => {}
};

const raf = { cb: null };
const sandbox = {
  document: documentStub,
  console: console,
  Math: Math,
  Float64Array: Float64Array,
  Uint8Array: Uint8Array,
  isFinite: isFinite,
  parseInt: parseInt,
  parseFloat: parseFloat,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  devicePixelRatio: 1,
  requestAnimationFrame: (cb) => { raf.cb = cb; return 1; },
  cancelAnimationFrame: () => { raf.cb = null; }
};
sandbox.globalThis = sandbox;
sandbox.window = sandbox;
const winListeners = {};
sandbox.addEventListener = (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); };
sandbox.dispatchEvent = (ev, arg) => { (winListeners[ev] || []).forEach((fn) => fn.call(sandbox, arg || {})); };
sandbox.AudioContext = class {
  constructor() { this.currentTime = 0; this.destination = {}; }
  createOscillator() { return { type: 'sine', frequency: { value: 0 }, connect() {}, start() {}, stop() {} }; }
  createGain() {
    const g = {
      gain: { value: 0, connect() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} },
      connect() {}
    };
    return g;
  }
};
sandbox.webkitAudioContext = sandbox.AudioContext;
vm.createContext(sandbox);

const errors = [];
const origError = console.error;
console.error = (...a) => { errors.push(a.join(' ')); origError.apply(console, a); };

vm.runInContext(src, sandbox, { filename: 'index.html' });

function setVal(id, v) {
  const e = el(id);
  e.value = String(v);
  e.dispatch('input');
}
function click(id) { el(id).dispatch('click'); }
function clickPreset(idx) { click('preset-' + idx); }
function clickChip(b) { click('chip-' + b); }
function tick(t) { if (raf.cb) { const cb = raf.cb; raf.cb = null; cb(t); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const txt = (id) => el(id).textContent;
const num = (id) => parseFloat(txt(id));

const results = [];
const check = (cond, name, extra) => {
  results.push(!!cond);
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
};

(async () => {
  await wait(50);
  // 初始：1.0 m / 20 °C / 开-开 / n=1 → f = v/(2L) = 171.607 Hz
  check(txt('modeBadge').indexOf('开-开') === 0 && txt('modeBadge').indexOf('第 1 模式') >= 0, '初始徽章：开-开 · 第 1 模式', txt('modeBadge'));
  check(Math.abs(num('fFormula') - 171.607) < 0.01, 'fFormula = v/(2L) = 171.607 Hz（L=1,T=20,n=1）', String(num('fFormula')));
  check(Math.abs(num('fMeas') - num('fFormula')) < 1, 'fMeas 与公式差 < 1 Hz（FFT 峰 + 投影精修）', 'Δ=' + (num('fMeas') - num('fFormula')).toFixed(4));
  check(txt('fDiff').indexOf('Δ =') === 0 && txt('fDiff').indexOf('Hz') > 0, 'fDiff 显示 Δ 与 Hz', txt('fDiff').slice(0, 40));
  check(txt('measureStats').indexOf('节 / 腹（含端）') >= 0 && txt('measureStats').indexOf('1 / 2') >= 0, '测频面板含 1 节 / 2 腹（含端）');
  check(txt('formulaBox').indexOf('f = m·v / (2L)') >= 0 && txt('formulaBox').indexOf('331.3') >= 0, '公式框含 f=m·v/(2L) 与 v=331.3 基准');
  check(el('modeRows').childElementCount === 8, '模式表 8 行（n=1..8）', String(el('modeRows').childElementCount));
  check(el('compareReadouts').childElementCount === 4, '比较面板 3 案例 + 1 汇总行', String(el('compareReadouts').childElementCount));
  check(txt('compareReadouts').indexOf('由传播波位移反推声速') >= 0, '比较面板含 Δx/Δt 反推声速行');

  // L=0.5：f 翻倍
  setVal('inL', '0.5');
  await wait(60);
  check(Math.abs(num('fFormula') - 343.215) < 0.05, 'L=0.5 → f≈343.215 Hz（f∝1/L）', String(num('fFormula')));
  check(el('compareReadouts').childElementCount === 4, '改 L 后比较面板重建为 4 块');

  // 开-闭 n=1（先回到 L=1，否则 f = v/(4·0.5)=171.607）
  setVal('inL', '1');
  clickChip('open-closed');
  await wait(60);
  check(Math.abs(num('fFormula') - 85.804) < 0.05, '开-闭 n=1 → f≈85.804 Hz（v/(4L)）', String(num('fFormula')));
  check(txt('modeBadge').indexOf('开-闭') === 0 && txt('modeBadge').indexOf('m = 1') >= 0, '徽章更新为开-闭 · m = 1', txt('modeBadge'));
  check(txt('tableHint').indexOf('奇数') >= 0, '核对提示说明只取奇数谐波');

  // 开-开 n=3：f=3v/(2L)=514.82
  clickChip('open-open');
  setVal('inN', '3');
  await wait(60);
  check(Math.abs(num('fFormula') - 514.82) < 0.1, '开-开 n=3 → f≈514.82 Hz（3v/2L）', String(num('fFormula')));
  check(txt('modeBadge').indexOf('第 3 模式') >= 0 && txt('modeBadge').indexOf('m = 3') >= 0, '徽章更新为第 3 模式（m = 3）');

  // 0 °C：v=331.3，n=1, L=1 → 165.65
  clickPreset(0);
  setVal('inT', '0');
  await wait(60);
  check(Math.abs(num('fFormula') - 165.65) < 0.1, '0 °C、L=1、n=1 → f≈165.65 Hz（331.3/2）', String(num('fFormula')));

  // 预设：闭-闭 1 m n=2 → f=2v/(2L)=343.215
  clickPreset(4);
  await wait(60);
  check(Math.abs(num('fFormula') - 343.215) < 0.05, '预设闭-闭 1 m n=2 → f≈343.215 Hz', String(num('fFormula')));
  check(txt('modeBadge').indexOf('闭-闭') === 0, '预设更新端部为闭-闭', txt('modeBadge'));

  // 高阶/极端参数不崩
  setVal('inN', '8');
  setVal('inL', '3');
  await wait(80);
  check(el('modeRows').childElementCount === 8, 'n=8/L=3 时模式表仍 8 行');
  check(isFinite(num('fFormula')) && num('fFormula') > 0, 'n=8/L=3 公式频率为正有限', String(num('fFormula')));

  // 播放/停止（AudioContext 桩）
  click('playBtn');
  await wait(30);
  check(txt('playBtn') === '停止', '播放按钮切为“停止”（AudioContext 桩可用）', txt('playBtn'));
  click('playBtn');
  await wait(30);
  check(txt('playBtn') === '播放当前模式', '再点击停止为“播放当前模式”', txt('playBtn'));

  // 重置回默认
  click('resetBtn');
  await wait(60);
  check(txt('outL') === '1.00 m' && txt('outN') === '1', '重置后 L=1.00 m / n=1', txt('outL') + ' / ' + txt('outN'));
  check(Math.abs(num('fFormula') - 171.607) < 0.01, '重置后 fFormula 回到 171.607 Hz', String(num('fFormula')));

  // 探点 0.25（开-开 n=1 该处为腹，探点不应被改到别处）
  setVal('inProbe', '0.25');
  await wait(60);
  tick(16); // 让 stageHint（由绘制更新）跟到新探点
  check(txt('outProbe') === '0.250', '探点滑块 0.25 → outProbe 0.250', txt('outProbe'));
  check(txt('stageHint').indexOf('0.250') >= 0, 'stageHint 显示探点 0.250', txt('stageHint').slice(0, 80));

  // 响应式：缩小画布并 resize
  el('stage').clientWidth = 400;
  el('stage').clientHeight = 300;
  sandbox.dispatchEvent('resize');
  await wait(60);
  check(isFinite(num('fFormula')) && Math.abs(num('fFormula') - 171.607) < 0.01, 'resize/变小画布后公式频率不变');

  // 驱动 rAF tick 几帧（绘制路径）
  let t = 0;
  for (let i = 0; i < 5; i++) { t += 16; tick(t); await wait(10); }
  check(Math.abs(num('fMeas') - num('fFormula')) < 1, '5 帧 tick 后 fMeas 仍接近公式（绘制不污染测量）', 'Δ=' + (num('fMeas') - num('fFormula')).toFixed(4));

  // 极端：n=8 + 闭-开 + L=0.5
  clickChip('closed-open');
  setVal('inN', '8');
  setVal('inL', '0.5');
  await wait(80);
  check(isFinite(num('fFormula')) && num('fFormula') > 1000, '闭-开 n=8/L=0.5 公式频率 > 1000 Hz（无 NaN/无穷）', String(num('fFormula')));
  check(txt('measureStats').indexOf('节 / 腹') >= 0, '极端参数下测频统计仍在');

  const failed = results.filter((r) => !r).length;
  console.log('\n' + (failed ? 'FAIL ' + failed + '/' + results.length : 'ALL PASS') + ' 共 ' + results.length + ' 项');
  if (errors.length) {
    console.log('脚本报错:');
    errors.slice(0, 5).forEach((e) => console.log('  ' + e));
  }
  process.exit(failed || errors.length ? 1 : 0);
})();