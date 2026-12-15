// 页面冒烟测试（无浏览器）：用桩 DOM/Canvas 载入 index.html 的内联脚本，
// 模拟初始化、滑块输入、预设点击、点击取点，检查是否抛错及关键读数是否更新。
// 用法：node page_smoke.js（与 index.html 同目录）。纯桩，不替代真实浏览器渲染。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const m = html.match(/<script>([\s\S]*)<\/script>/);
if (!m) { console.error('未找到内联 script'); process.exit(1); }

function makeCtx() {
  const grad = { addColorStop() {} };
  const target = {};
  return new Proxy(target, {
    get(t, prop) {
      if (prop === 'createLinearGradient') return () => grad;
      if (prop === 'measureText') return () => ({ width: 10 });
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
function el(id) {
  if (!elements[id]) {
    if (id === 'stage' || id === 'inset') { elements[id] = makeCanvas(id); return elements[id]; }
    const node = { id: id, value: '0', textContent: '', className: '', min: '0', max: '100', _l: {} };
    node.addEventListener = (ev, fn) => { node._l[ev] = fn; };
    node.listeners = (ev) => node._l[ev] || null;
    elements[id] = node;
  }
  return elements[id];
}

const documentStub = {
  readyState: 'interactive',
  getElementById: (id) => el(id),
  querySelectorAll: (sel) => {
    if (sel.indexOf('data-preset') >= 0) {
      return ['single', 'double', 'triple', 'five', 'far', 'near'].map((p) => ({
        getAttribute: () => p,
        addEventListener: (ev, fn) => { (el._presetL = el._presetL || {})[p] = fn; }
      }));
    }
    return [];
  },
  addEventListener: () => {}
};

const context = {
  document: documentStub,
  console: console,
  Math: Math,
  Float64Array: Float64Array,
  Uint8Array: Uint8Array,
  isFinite: isFinite,
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  devicePixelRatio: 1,
  ResizeObserver: class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} }
};
context.globalThis = context;
context.window = context;
context.addEventListener = () => {}; // 页面 window.addEventListener('resize', ...)
vm.createContext(context);

const errors = [];
const origError = console.error;
console.error = (...a) => { errors.push(a.join(' ')); origError.apply(console, a); };

vm.runInContext(m[1], context, { filename: 'index.html' });

function setVal(id, v) {
  const e = el(id);
  e.value = String(v);
  const fn = e.listeners('input');
  if (fn) fn.call(e, {});
}
function clickPreset(name) {
  const fn = el._presetL && el._presetL[name];
  if (!fn) throw new Error('预设处理器不存在: ' + name);
  fn();
}
function clickCanvas() {
  const fn = elements.stage._listeners.click && elements.stage._listeners.click[0];
  if (!fn) throw new Error('canvas 点击处理器不存在');
  fn({ clientX: 400, clientY: 300 });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (cond, name, extra) => {
  results.push(!!cond);
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  [' + extra + ']' : ''));
};

(async () => {
  await wait(200);
  const txt = (id) => el(id).textContent;
  check(txt('modeBadge').length > 0, '初始化后模式徽章有文本', txt('modeBadge'));
  check(txt('diffVal') !== '—', '初始形状差已计算', txt('diffVal'));
  check(txt('rangeCalc').indexOf('±') === 0, '屏幕范围已显示', txt('rangeCalc'));
  check(txt('checkText').length > 10, '核对文案已生成');
  check(txt('fCalc2') !== '—', '全光圈菲涅耳数已显示', txt('fCalc2'));

  // 近场
  setVal('LRange', '0.05');
  await wait(200);
  check(parseFloat(txt('diffVal')) > 1e-2, '近场 L=0.05 形状差很大', txt('diffVal'));
  check(txt('regVal') === '强近场', '近场判为强近场', txt('regVal'));

  // 远场：N=2 d=200 L=20（F=0.0145）
  setVal('aRange', '100');
  setVal('dRange', '200');
  setVal('nRange', '2');
  setVal('LRange', '20');
  await wait(250);
  check(parseFloat(txt('diffVal')) < 1e-2, '远场 L=20 形状差很小', txt('diffVal'));
  check(txt('regVal') === '远场', '远场判为远场（N=2 d=200 L=20）', txt('regVal') + ' F=' + txt('fVal'));

  // 默认孔径 L=100 也到远场（F=0.026）
  setVal('dRange', '400');
  setVal('nRange', '3');
  setVal('LRange', '100');
  await wait(250);
  check(txt('regVal') === '远场', '默认孔径 L=100 判为远场', txt('regVal') + ' F=' + txt('fVal'));
  check(txt('rangeCalc').indexOf('±1430.00') === 0, 'L=100 范围 ±1430.00 mm（2.6·λL/a）', txt('rangeCalc'));
  check(txt('rangeCalc').indexOf('±85.80') === 0, '默认 L=6 范围 ±85.80 mm（非 µm×1000 倍）', txt('rangeCalc'));

  // 缺级：d=2a
  setVal('aRange', '100');
  setVal('dRange', '200');
  setVal('nRange', '2');
  await wait(250);
  check(txt('missVal').indexOf('第 2 级') === 0, 'd=2a 显示第 2 级缺级', txt('missVal'));
  check(txt('missCalc').indexOf('m=2') === 0, '缺级核对行含 m=2', txt('missCalc'));

  // 五缝 d=3a
  clickPreset('five');
  await wait(250);
  check(txt('missVal').indexOf('第 3 级') === 0, '五缝 d=3a 显示第 3 级缺级', txt('missVal'));
  check(el('nVal').textContent === '5', '预设五缝把 N 设为 5', el('nVal').textContent);

  // 单缝
  clickPreset('single');
  await wait(250);
  check(el('nVal').textContent === '1', '预设单缝把 N 设为 1', el('nVal').textContent);
  check(txt('missVal').indexOf('无') === 0, '单缝无缺级（N=1 不适用）', txt('missVal'));

  // 探针
  clickCanvas();
  await wait(150);
  check(txt('probeText').indexOf('探针') === 0, '点击后显示探针', txt('probeText').slice(0, 40));

  // 预设远场
  clickPreset('far');
  await wait(250);
  check(el('LVal').textContent.indexOf('100') === 0, '预设远场设 L=100', el('LVal').textContent);

  // 边界：a 最大、N 最大、d 最小
  setVal('aRange', '400');
  setVal('nRange', '9');
  setVal('dRange', '420');
  setVal('LRange', '0.05');
  await wait(300);
  check(txt('diffVal') !== '—' && txt('diffVal').length > 0, '边界参数不崩', txt('diffVal'));
  check(txt('checkText').length > 10, '边界参数下核对文案仍在');

  await wait(1200); // 给收敛小图（450ms 延迟）时间完成，避免其异步报错

  const failed = results.filter((r) => !r).length;
  console.log('\n' + (failed.length ? 'FAIL ' + failed.length + '/' + results.length : 'ALL PASS') + ' 共 ' + results.length + ' 项');
  if (errors.length) {
    console.log('脚本报错:');
    errors.slice(0, 5).forEach((e) => console.log('  ' + e));
  }
  process.exit(failed.length || errors.length ? 1 : 0);
})();