// 最小 DOM/Canvas 桩：执行 index.html 的两个脚本块，跑主要交互，捕获运行时错误。
// 用法：node _smoke_ui.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (blocks.length < 1) { console.error('未找到 script 块'); process.exit(1); }

function ctx2d(){
  return {
    fillStyle:'', strokeStyle:'', lineWidth:1, font:'', globalAlpha:1,
    textAlign:'', shadowColor:'', shadowBlur:0,
    setTransform(){}, clearRect(){}, fillRect(){}, beginPath(){}, moveTo(){}, lineTo(){},
    stroke(){}, fill(){}, arc(){}, fillText(){}, setLineDash(){}, closePath(){}, save(){}, restore(){}
  };
}
function makeEl(id){
  const listeners = {};
  const el = {
    id, width:960, height:560,
    clientWidth:(id==='stage')?820:(id==='conv')?360:960,
    clientHeight:(id==='stage')?400:(id==='conv')?190:200,
    textContent:'', className:'', value:'0', style:{}, children:[], dataset:{},
    classList:{ toggle(){}, add(){}, remove(){} },
    addEventListener(t,fn){ (listeners[t]=listeners[t]||[]).push(fn); },
    removeEventListener(){},
    dispatch(t,ev){ (listeners[t]||[]).forEach(fn=>fn(ev||{preventDefault(){},target:el})); },
    appendChild(c){ this.children.push(c); },
    getContext(){ return ctx2d(); },
    click(){ this.dispatch('click',{preventDefault(){},target:el}); }
  };
  let _text = '';
  Object.defineProperty(el, 'textContent', {
    get(){ return _text; },
    set(v){ _text = String(v); if (v === '') el.children = []; }
  });
  return el;
}
const els = new Map();
const document = {
  getElementById(id){ if(!els.has(id)) els.set(id, makeEl(id)); return els.get(id); },
  createElement(tag){ return makeEl('el-' + tag); },
  addEventListener(){}, body: makeEl('body')
};
const window = { devicePixelRatio:1, addEventListener(){} };
const rafQueue = [];
const sandbox = {
  document, window, console, Math, Date, JSON, String, Number, parseInt, parseFloat,
  Array, Object, Set, Map, isNaN, isFinite,
  setTimeout(fn){ fn(); return 0; }, clearTimeout(){},
  setInterval(){ return 0; }, clearInterval(){},
  requestAnimationFrame(fn){ rafQueue.push(fn); return rafQueue.length; },
  performance:{ now(){ return Date.now(); } }
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

let pass = 0, fail = 0;
function ok(c,n,d){ if(c){pass++;console.log('  ok   '+n+(d?'  ['+d+']':''));} else {fail++;console.log('  FAIL '+n+(d?'  ['+d+']':''));} }
let rafErr = 0;
function runFrames(max){
  let n=0;
  while(rafQueue.length && n < (max||300)){
    const q=rafQueue.splice(0);
    q.forEach(fn=>{ try{ fn(); }catch(e){ rafErr++; console.log('  rAF 异常: '+e.message); } });
    n++;
  }
  return n;
}
function E(id){ return document.getElementById(id); }

try {
  blocks.forEach((src,i)=>vm.runInContext(src, sandbox, {filename:'page'+i+'.js'}));
  ok(true, '脚本块执行无异常');
} catch(e){
  ok(false, '脚本块执行无异常', e && e.stack ? e.stack.split('\n').slice(0,3).join(' | ') : String(e));
}

try {
  const frames = runFrames(300);
  ok(frames >= 299, '动画循环持续推进', frames + ' 帧');
  ok(rafErr === 0, 'rAF 回调无异常', String(rafErr));
  ok(E('sampBadge').textContent.includes('次采样'), '采样徽标已刷新', E('sampBadge').textContent);
  ok(Number.isFinite(parseFloat(E('lamVal').textContent)), 'λ 读数已生成', E('lamVal').textContent);
  ok(E('sepVal').textContent.includes('rad'), '间距读数已刷新', E('sepVal').textContent);
  ok(E('timeVal').textContent.includes('s'), '模拟时间读数已刷新', E('timeVal').textContent);
  ok(E('energyVal').textContent !== '—', '能量自检读数已刷新', E('energyVal').textContent);
  ok(E('dblVal').textContent.includes('s'), '倍增时间读数已刷新', E('dblVal').textContent);
  ok(E('epsChips').children.length === 5, 'ε 档位 5 个', String(E('epsChips').children.length));
  ok(E('epsChips').children[2].className === 'chip on', '默认 ε=1e−6 被选中');

  const t1 = E('t1'); t1.value='2.50'; t1.dispatch('input');
  ok(E('t1lab').textContent === '2.50', 'θ₁ 滑杆标签联动', E('t1lab').textContent);
  const sp = E('spd'); sp.value='8'; sp.dispatch('input');
  ok(E('spdlab').textContent === '8.0', '速度滑杆标签联动', E('spdlab').textContent);

  E('toggle').click();
  ok(E('toggle').textContent === '继续' && E('runBadge').textContent === '已暂停', '暂停按钮双状态切换');
  E('toggle').click();
  ok(E('toggle').textContent === '暂停' && E('runBadge').textContent === '运行中', '继续按钮双状态切换');

  E('reset').click();
  runFrames(2);
  ok(parseFloat(E('timeVal').textContent) < 0.5, '重新归零把模拟时间清零',
     E('timeVal').textContent);
  ok(E('sepVal').textContent.includes('10⁻⁶'), '归零后间距回到 ε', E('sepVal').textContent);

  E('epsChips').children[4].click();
  ok(E('epsChips').children[4].className === 'chip on' && E('epsChips').children[2].className === 'chip',
     '切换 ε 档位高亮正确');
  E('reset').click();
  runFrames(300);
  ok(Number.isFinite(parseFloat(E('lamVal').textContent)), '换 ε 后 λ 仍正常生成', E('lamVal').textContent);

  E('remeasure').click();
  runFrames(1);
  ok(E('sampBadge').textContent === '0 次采样', '只重置测量：采样数归零', E('sampBadge').textContent);
  ok(parseFloat(E('timeVal').textContent) > 0, '只重置测量：模拟时间未归零', E('timeVal').textContent);
  runFrames(300);
  ok(rafErr === 0, '全部交互后 rAF 队列无异常', String(rafErr));
} catch(e){
  ok(false, '交互冒烟', e && e.stack ? e.stack.split('\n').slice(0,4).join(' | ') : String(e));
}

console.log('');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
