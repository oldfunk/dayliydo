// 最小 DOM/Canvas 桩：执行 index.html 的脚本块，跑主要交互，捕获运行时错误。
// 用法：node _smoke_ui.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (blocks.length < 1) { console.error('未找到 script 块'); process.exit(1); }

function makeCtx(counter) {
  const ctx = {
    canvas: { width: 300, height: 150 },
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', globalAlpha: 1,
    textAlign: '', textBaseline: '',
    setTransform() {}, clearRect() {}, fillRect() { counter.fillRect++; },
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() { counter.stroke++; },
    fill() { counter.fill++; }, arc() { counter.arc++; }, fillText() { counter.text++; },
    setLineDash() {}, closePath() {}, save() {}, restore() {}, translate() {}, rotate() {}
  };
  return ctx;
}

function makeEl(id) {
  const listeners = {};
  const counter = { fillRect: 0, stroke: 0, fill: 0, arc: 0, text: 0 };
  const ctx = makeCtx(counter);
  const el = {
    id, width: 300, height: 150,
    clientWidth: (id === 'stage' || id === 'overlay') ? 820 : (id === 'conv' ? 520 : 520),
    clientHeight: (id === 'stage' || id === 'overlay') ? 400 : (id === 'conv' ? 170 : 220),
    textContent: '', className: '', value: '0', style: {}, children: [], dataset: {},
    _ctx: ctx, _counter: counter,
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener() {},
    dispatch(t, ev) { (listeners[t] || []).forEach(fn => fn(ev || { preventDefault() {}, target: el })); },
    click() { this.dispatch('click', { preventDefault() {}, target: el }); },
    appendChild(c) { this.children.push(c); return c; },
    getContext() { return ctx; }
  };
  let _text = '';
  Object.defineProperty(el, 'textContent', {
    get() { return _text; },
    set(v) { _text = String(v); if (v === '') el.children = []; }
  });
  return el;
}

const els = new Map();
const document = {
  getElementById(id) { if (!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
  createElement(tag) { return makeEl('el-' + tag); },
  addEventListener() {}, body: makeEl('body')
};
const window = { devicePixelRatio: 1, addEventListener() {} };
const rafQueue = [];
let clock = 0;
let rafErr = 0;
const sandbox = {
  document, window, console, Math, Date, JSON, String, Number, parseInt, parseFloat,
  Array, Object, Set, Map, isNaN, isFinite,
  setTimeout(fn) { fn(); return 0; }, clearTimeout() {},
  setInterval() { return 0; }, clearInterval() {},
  requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; },
  performance: { now() { return clock; } }
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

function runFrames(max) {
  let n = 0;
  while (rafQueue.length && n < (max || 300)) {
    const q = rafQueue.splice(0);
    const ts = clock;
    clock += 16;
    q.forEach(fn => { try { fn(ts); } catch (e) { rafErr++; console.log('  rAF 异常: ' + e.message); } });
    n++;
  }
  return n;
}
function E(id) { return document.getElementById(id); }
let pass = 0, fail = 0;
function ok(cond, name, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '  [' + detail + ']' : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
}

try {
  blocks.forEach((src, i) => vm.runInContext(src, sandbox, { filename: 'page' + i + '.js' }));
  ok(true, '脚本块执行无异常');
} catch (e) {
  ok(false, '脚本块执行无异常', e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e));
  process.exit(1);
}

ok(E('epsChips').children.length === 4, 'ε 档位 4 个', String(E('epsChips').children.length));
ok(E('epsChips').children[1].className === 'chip on', '默认 ε=1e−6 被选中', E('epsChips').children[1].className);
ok(E('epsChips').children[3].className === 'chip', '非默认档位未选中');
const epsLabels = E('epsChips').children.map(c => c.textContent).join(' ');
ok(epsLabels.indexOf('10⁻⁴') >= 0 && epsLabels.indexOf('10⁻¹⁰') >= 0, 'ε 档位标签正确', epsLabels);
ok(E('dVal').textContent === '—', '初始 D 占位（t<1 不显示 3.0000）', E('dVal').textContent);

const frames = runFrames(400);
ok(frames >= 399, '动画循环持续推进', frames + ' 帧');
ok(rafErr === 0, 'rAF 回调无异常', String(rafErr));

const tVal = parseFloat(E('timeVal').textContent);
ok(Number.isFinite(tVal) && tVal > 20, '模拟时间已推进', E('timeVal').textContent);
ok(E('dVal').textContent !== '—' && isFinite(parseFloat(E('dVal').textContent)), 'D 读数已生成', E('dVal').textContent);
const d = parseFloat(E('dVal').textContent);
ok(d > 2.0 && d < 2.1, 'D 在 2.0–2.1（Kaplan-Yorke）', E('dVal').textContent);
ok(isFinite(parseFloat(E('l1').textContent)) && parseFloat(E('l1').textContent) > 0.85, 'λ1 读数正常', E('l1').textContent);
ok(parseFloat(E('l3').textContent) < -14, 'λ3 读数正常', E('l3').textContent);
ok(E('sepVal').textContent !== '—' && E('sepVal').textContent.length > 0, 'δ 读数已刷新', E('sepVal').textContent);
ok(E('firstVal').textContent !== '—', '首次 δ≥1 已记录', E('firstVal').textContent);
ok(E('divBadge').textContent.indexOf('已分家') >= 0, '分家徽标已更新', E('divBadge').textContent);
ok(E('sepBar').style.width !== '0%', '分家进度条已更新', E('sepBar').style.width);
ok(E('gaugeFill').style.width !== '0%', '维数刻度已更新', E('gaugeFill').style.width);
ok(E('v1').textContent.indexOf('λ') < 0 && isFinite(parseFloat(E('v1').textContent)), '谱条 λ1 数值已刷新', E('v1').textContent);
ok(E('bar1').style.width !== '0%' && E('bar3').style.width !== '0%', 'λ1/λ3 谱条有长度');
ok(E('stage')._counter.fillRect > 100, '吸引子画布持续绘制', E('stage')._counter.fillRect + ' 次填充');
ok(E('divchart')._counter.stroke > 100, '分家图持续绘制', E('divchart')._counter.stroke + ' 次描边');
ok(E('conv')._counter.stroke > 100, '收敛图持续绘制', E('conv')._counter.stroke + ' 次描边');

// 暂停 / 继续
E('toggle').click();
ok(E('toggle').textContent === '继续' && E('runBadge').textContent === '已暂停', '暂停双状态切换');
runFrames(10);
const tPaused = parseFloat(E('timeVal').textContent);
runFrames(30);
ok(parseFloat(E('timeVal').textContent) === tPaused, '暂停后时间不再推进', E('timeVal').textContent);
E('toggle').click();
ok(E('toggle').textContent === '暂停' && E('runBadge').textContent === '运行中', '继续双状态切换');
runFrames(10);
ok(parseFloat(E('timeVal').textContent) > tPaused, '继续后时间重新推进');

// 重新归零
E('reset').click();
runFrames(2);
ok(parseFloat(E('timeVal').textContent) < 0.5, '重新归零把模拟时间清零', E('timeVal').textContent);
ok(E('sepVal').textContent.indexOf('10⁻⁶') >= 0, '归零后 δ 回到 ε', E('sepVal').textContent);
ok(E('firstVal').textContent === '—', '归零后首次分家时钟清零', E('firstVal').textContent);

// 切 ε 到 1e-10
E('epsChips').children[3].click();
ok(E('epsChips').children[3].className === 'chip on' && E('epsChips').children[1].className === 'chip', 'ε 档位高亮正确');
runFrames(2);
ok(E('sepVal').textContent.indexOf('10⁻¹⁰') >= 0, '换 ε 后 δ 跟随新档位', E('sepVal').textContent);
E('reset').click();
runFrames(2);

// 只重置 λ：时间不归零
const tBefore = parseFloat(E('timeVal').textContent);
E('remeasure').click();
runFrames(2);
ok(parseFloat(E('timeVal').textContent) >= tBefore - 0.01, '只重置 λ 不归零时间', E('timeVal').textContent);

// 清除拖尾
E('clearTrails').click();
runFrames(2);
ok(rafErr === 0, '清除拖尾后无异常');

// 视角切换
E('view').value = 'three';
E('view').dispatch('change');
runFrames(2);
ok(rafErr === 0, '切换视角后无异常');

// 滑杆：改 σ 会重置
E('sigma').value = '20';
E('sigma').dispatch('input');
ok(E('sigmaVal').textContent === '20.0', 'σ 标签联动', E('sigmaVal').textContent);
E('sigma').dispatch('change');
runFrames(2);
ok(parseFloat(E('timeVal').textContent) < 0.5, '改 σ 后重置模拟', E('timeVal').textContent);
ok(rafErr === 0, '全部交互后 rAF 队列无异常', String(rafErr));

console.log('');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);