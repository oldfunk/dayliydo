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
    strokeRect() { counter.stroke++; },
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
    clientWidth: (id === 'stage') ? 760 : (id === 'chart') ? 620 : 300,
    clientHeight: (id === 'stage') ? 452 : (id === 'chart') ? 290 : 150,
    textContent: '', className: '', value: (Object.prototype.hasOwnProperty.call(inputDefaults, id) ? inputDefaults[id] : '0'), checked: true, style: {}, children: [], dataset: {},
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
const inputDefaults = {};
{
  const re = /<input\b[^>]*>/g;
  let m;
  while ((m = re.exec(html))) {
    const id = /id="([^"]+)"/.exec(m[0]);
    const val = /value="([^"]*)"/.exec(m[0]);
    if (id) inputDefaults[id[1]] = val ? val[1] : '0';
  }
}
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
    q.forEach(fn => { try { fn(ts); } catch (e) { rafErr++; console.log('  rAF 异常: ' + (e.stack || e.message)); } });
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

ok(E('eChips').children.length === 3, 'e 预设 3 个', String(E('eChips').children.length));
ok(E('eChips').children[0].className === 'chip on', '默认 e=1.000 被选中', E('eChips').children[0].className);
ok(E('eChips').children[1].className === 'chip', '0.9999 默认未选中');
ok(E('eChips').children[2].className === 'chip', '0.900 默认未选中');
ok(E('eChips').children[1].textContent.indexOf('0.9999') >= 0, '第二个预设是 0.9999', E('eChips').children[1].textContent);
ok(E('rmsVal').textContent === '—' || E('rmsVal').textContent.length > 0, 'RMS 读数存在', E('rmsVal').textContent);

const frames = runFrames(120);
ok(frames >= 119, '动画循环持续推进', frames + ' 帧');
ok(rafErr === 0, 'rAF 回调无异常', String(rafErr));

const tVal = parseFloat(E('timeVal').textContent);
ok(Number.isFinite(tVal) && tVal > 1, '模拟时间已推进', E('timeVal').textContent);
ok(parseInt(E('collVal').textContent, 10) > 0, '碰撞计数已增加', E('collVal').textContent);
ok(isFinite(parseFloat(E('eVal').textContent)) && parseFloat(E('eVal').textContent) > 0, '总动能已读数', E('eVal').textContent);
ok(E('e0Val').textContent !== '—' && E('e0Val').textContent !== '0.0000', '初始能量已记录', E('e0Val').textContent);
ok(E('lossD').textContent.indexOf('✓') >= 0, 'e=1 时账目差为 0 并打勾', E('lossD').textContent);
ok(['混匀', '倒放'].indexOf(E('phaseVal').textContent) >= 0, '相位标签有效', E('phaseVal').textContent);
ok(E('rmsSub').textContent.length > 0, 'RMS 说明已填充', E('rmsSub').textContent.slice(0, 12));
ok(E('repBadge').className.indexOf('badge') === 0, '复原徽标有样式类', E('repBadge').className);
ok(E('rmsBar').style.width !== '0%' || E('rmsVal').textContent === '0', 'RMS 刻度已更新', E('rmsBar').style.width);
ok(E('chart')._counter.text > 100, '时间轴已绘制（文本 ' + E('chart')._counter.text + '）', E('chart')._counter.text + ' 个标签');
ok(E('stage')._counter.arc > 50, '舞台已画出粒子（arc 计数 ' + E('stage')._counter.arc + '）');

// 手动反转（DOM 读数在下一帧才更新）
E('reverse').click();
runFrames(3);
ok(E('phaseVal').textContent === '倒放', '点击「反转速度」后进入倒放相', E('phaseVal').textContent);
ok(E('phaseBadge').textContent.indexOf('倒放') >= 0, '顶部徽标同步', E('phaseBadge').textContent);
runFrames(20);
const rmsMid = E('rmsVal').textContent;
ok(rmsMid.length > 0, '倒放后仍有 RMS 读数', rmsMid);

E('reverse').click();
runFrames(3);
ok(E('phaseVal').textContent === '混匀', '再次反转回到混匀相', E('phaseVal').textContent);

// 暂停
E('toggle').click();
ok(E('toggle').textContent === '继续', '暂停按钮文案', E('toggle').textContent);
const tPaused = E('timeVal').textContent;
runFrames(30);
ok(E('timeVal').textContent === tPaused, '暂停后时间不推进', E('timeVal').textContent);
E('toggle').click();
ok(E('toggle').textContent === '暂停', '继续后按钮文案恢复', E('toggle').textContent);
const tBefore = E('timeVal').textContent;
runFrames(20);
ok(E('timeVal').textContent !== tBefore, '继续后时间再次推进', tBefore + ' → ' + E('timeVal').textContent);

// 重置
E('reset').click();
ok(E('timeVal').textContent.indexOf('0.0') === 0, '重新归零后时间归零', E('timeVal').textContent);
ok(E('rmsVal').textContent === '0', '归零后 RMS 为 0', E('rmsVal').textContent);

// 拖动恢复系数
E('e').value = '0.9';
E('e').dispatch('input', {});
ok(E('eVal2').textContent === '0.900', 'e 滑杆更新标签', E('eVal2').textContent);
ok(E('eChips').children[2].className === 'chip on', '0.900 预设被高亮', E('eChips').children[2].className);
E('eChips').children[1].click();
ok(E('eVal2').textContent === '0.9999', '点击 0.9999 预设', E('eVal2').textContent);
ok(E('eChips').children[1].className === 'chip on', '0.9999 预设被高亮');

// 改粒子数
E('n').value = '140';
E('n').dispatch('change', {});
ok(E('timeVal').textContent.indexOf('0.0') === 0, '改粒子数后重新初始化', E('timeVal').textContent);
runFrames(5);
ok(parseInt(E('collVal').textContent, 10) >= 0, '重置后仍可运行', E('collVal').textContent);

// 清空记录
E('clear').click();
ok(true, '清空记录不报错');

console.log('\n' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail === 0 ? 0 : 1);