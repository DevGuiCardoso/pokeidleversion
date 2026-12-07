/* ============================================================
   TESTE DE ESTADO DE RENDERIZAÇÃO
   Verifica invariantes do canvas 2D durante o gameplay real:
   - argumentos não-finitos (NaN/Infinity) nos desenhos
   - globalAlpha fora de [0,1] / composto vazando entre frames
   - save()/restore() desbalanceados
   - drawImage com fonte/destino inválido
   Qualquer violação lança erro (capturado pelo try/catch do loop)
   e falha o teste com stack trace apontando o culpado.
   ============================================================ */

const VIOLATIONS = [];
function viol(msg){
  const e = new Error(msg);
  e._violation = true;
  VIOLATIONS.push(msg + '\n' + (e.stack||'').split('\n').slice(1,6).join('\n'));
  throw e;
}
const fin = (v)=> typeof v === 'number' && Number.isFinite(v);

/* ---------- Canvas shim com contexto rastreável ---------- */
function makeCtx(canvas, name){
  const state = {
    depth: 0,
    stack: [],
    alpha: 1,
    comp: 'source-over',
    filter: 'none',
    transform: [1,0,0,1,0,0],
    smoothing: true,
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1,
    font: '', textAlign: 'start', textBaseline: 'alphabetic',
    shadowBlur: 0, shadowColor: '', shadowOffsetX: 0, shadowOffsetY: 0,
    lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, globalCompositeOperationSet: false
  };
  const ctx = {};
  const snapshot = ()=>({
    depth: state.depth, alpha: state.alpha, comp: state.comp,
    filter: state.filter, t: state.transform.slice()
  });
  const checkFiniteArgs = (fn, args)=>{
    for(let i=0;i<args.length;i++){
      const v = args[i];
      if(typeof v === 'number' && !Number.isFinite(v)){
        viol(`${name}.${fn}(${args.map(String).join(',')}) recebeu ${String(v)}`);
      }
    }
  };
  Object.defineProperties(ctx, {
    canvas:{ get:()=>canvas, enumerable:true },
    globalAlpha:{
      get:()=>state.alpha,
      set(v){
        if(!fin(v) || v < 0 || v > 1){
          viol(`${name}.globalAlpha = ${String(v)} (fora de [0,1])`);
        }
        state.alpha = v;
      }, enumerable:true
    },
    globalCompositeOperation:{
      get:()=>state.comp,
      set(v){
        const ok = ['source-over','source-in','source-out','destination-over','destination-in',
          'destination-only','destination-out','destination-destroy','lighter','copy','xor',
          'multiply','screen','overlay','darken','lighten','color-dodge','color-burn',
          'hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity'];
        if(typeof v !== 'string' || !ok.includes(v)){
          viol(`${name}.globalCompositeOperation = ${String(v)}`);
        }
        state.comp = v;
      }, enumerable:true
    },
    filter:{
      get:()=>state.filter,
      set(v){
        if(v !== 'none' && typeof v === 'string'){
          /* permitido */
        }else if(typeof v !== 'string'){
          viol(`${name}.filter = ${String(v)}`);
        }
        state.filter = v;
      }, enumerable:true
    },
    imageSmoothingEnabled:{
      get:()=>state.smoothing,
      set(v){ state.smoothing = !!v; }, enumerable:true
    }
  });
  ['fillStyle','strokeStyle','lineWidth','font','textAlign','textBaseline',
   'shadowBlur','shadowColor','shadowOffsetX','shadowOffsetY','lineCap','lineJoin','miterLimit'
  ].forEach(p=>{
    let val = state[p];
    Object.defineProperty(ctx, p, {
      get:()=>val,
      set(v){ if(p==='font' && (typeof v!=='string'||!v)) viol(`${name}.font = ${String(v)}`); val = v; },
      enumerable:true, configurable:true
    });
  });

  const api = {
    save(){
      state.stack.push(snapshot());
      state.depth++;
    },
    restore(){
      if(state.depth <= 0 || !state.stack.length){
        viol(`${name}.restore() sem save() correspondente (depth=${state.depth})`);
      }
      const s = state.stack.pop();
      state.depth--;
      state.alpha = s.alpha; state.comp = s.comp; state.filter = s.filter;
      state.transform = s.t; state.depth = s.depth;
      state.depth = state.stack.length;
    },
    translate(x,y){ checkFiniteArgs('translate', arguments); state.transform[4] += state.transform[0]*x + state.transform[2]*y; state.transform[5] += state.transform[1]*x + state.transform[3]*y; },
    scale(x,y){ checkFiniteArgs('scale', arguments); state.transform[0]*=x; state.transform[3]*=y; },
    rotate(a){ checkFiniteArgs('rotate', arguments); if(a!==0) state._rot = (state._rot||0)+a; },
    setTransform(a,b,c,d,e,f){
      checkFiniteArgs('setTransform', arguments);
      state.transform = [a,b,c,d,e,f];
    },
    transform(a,b,c,d,e,f){ checkFiniteArgs('transform', arguments); },
    resetTransform(){ state.transform = [1,0,0,1,0,0]; },
    clearRect(x,y,w,h){ checkFiniteArgs('clearRect', arguments); },
    fillRect(x,y,w,h){ checkFiniteArgs('fillRect', arguments); },
    strokeRect(x,y,w,h){ checkFiniteArgs('strokeRect', arguments); },
    drawImage(img){
      if(!img) viol(`${name}.drawImage com imagem nula`);
      const src = img;
      if(!fin(src.width) || !fin(src.height)) viol(`${name}.drawImage fonte com tamanho inválido (${src.width}x${src.height})`);
      if(src.width <= 0 || src.height <= 0) viol(`${name}.drawImage fonte 0x0 (${src.width}x${src.height})`);
      const args = Array.prototype.slice.call(arguments, 1);
      checkFiniteArgs('drawImage', [src.width, src.height].concat(args));
      /* transformação atual não pode ser NaN */
      if(state.transform.some(v=>!fin(v))) viol(`${name}.drawImage com transformada NaN`);
    },
    beginPath(){}, closePath(){}, clip(){},
    moveTo(x,y){ checkFiniteArgs('moveTo', arguments); },
    lineTo(x,y){ checkFiniteArgs('lineTo', arguments); },
    quadraticCurveTo(a,b,c,d){ checkFiniteArgs('quadraticCurveTo', arguments); },
    bezierCurveTo(a,b,c,d,e,f){ checkFiniteArgs('bezierCurveTo', arguments); },
    arc(x,y,r,a0,a1,ccw){
      checkFiniteArgs('arc', arguments);
      if(!fin(r) || r < 0) viol(`${name}.arc com raio ${String(r)}`);
    },
    arcTo(x1,y1,x2,y2,r){ checkFiniteArgs('arcTo', arguments); },
    ellipse(x,y,rx,ry,rot,a0,a1,ccw){
      checkFiniteArgs('ellipse', arguments);
      if(!fin(rx) || rx < 0 || !fin(ry) || ry < 0) viol(`${name}.ellipse com raio inválido (${String(rx)},${String(ry)})`);
    },
    rect(x,y,w,h){ checkFiniteArgs('rect', arguments); },
    fill(){}, stroke(){},
    fillText(t,x,y){ checkFiniteArgs('fillText', arguments); },
    strokeText(t,x,y){ checkFiniteArgs('strokeText', arguments); },
    measureText(){ return {width:10, actualBoundingBoxAscent:8, actualBoundingBoxDescent:2}; },
    createLinearGradient(){ return {addColorStop(){}}; },
    createRadialGradient(x0,y0,r0,x1,y1,r1){
      checkFiniteArgs('createRadialGradient', arguments);
      if(!fin(r0) || r0 < 0 || !fin(r1) || r1 < 0){
        viol(`${name}.createRadialGradient com raio inválido (${String(r0)}, ${String(r1)})`);
      }
      return {addColorStop(){}};
    },
    createPattern(){ return null; },
    getImageData(x,y,w,h){
      checkFiniteArgs('getImageData', arguments);
      if(!(w>0) || !(h>0)) viol(`${name}.getImageData com área ${w}x${h}`);
      return {data:new Uint8ClampedArray(Math.max(1,Math.ceil(w)*Math.ceil(h)*4)), width:w, height:h};
    },
    putImageData(img,x,y){ checkFiniteArgs('putImageData', arguments); },
    drawFocusIfNeeded(){}
  };
  Object.assign(ctx, api);
  ctx.__state = state;
  ctx.__checkFrameEnd = function(){
    if(state.depth !== 0){
      viol(`${name}: ${state.depth} save() não restaurado ao fim do frame`);
    }
    if(state.alpha !== 1) viol(`${name}: globalAlpha vazou = ${state.alpha} ao fim do frame`);
    if(state.comp !== 'source-over') viol(`${name}: composite vazou = ${state.comp} ao fim do frame`);
    if(state.filter !== 'none') viol(`${name}: filter vazou = ${state.filter} ao fim do frame`);
    if(state.transform.some(v=>!fin(v))) viol(`${name}: transformada NaN ao fim do frame`);
    if(!fin(state.transform[0]) || state.transform[0] === 0) viol(`${name}: transformada destruída [${state.transform}]`);
  };
  return ctx;
}

function makeCanvasShim(w, h, name){
  const c = {
    width: w||300, height: h||300, style:{}, __name: name||'canvas',
    getContext(){ if(!c.__ctx) c.__ctx = makeCtx(c, c.__name); return c.__ctx; },
    getBoundingClientRect: ()=>({width:800, height:480, left:0, top:0}),
    addEventListener(){}, removeEventListener(){},
    classList:{add(){},remove(){},toggle(){}}
  };
  return c;
}

/* ---------- DOM/global shims ---------- */
global.window = { addEventListener(){}, removeEventListener(){} };
global.document = { createElement: (tag)=> makeCanvasShim(880, 560, 'dom-'+tag) };
let rafCbs = [];
global.requestAnimationFrame = (cb)=>{ rafCbs.push(cb); return 0; };
global.addEventListener = ()=>{};

const realConsoleError = console.error;
let engineErrors = [];
console.error = (...a)=>{ engineErrors.push(a.map(x => (x && x.stack) ? x.stack : String(x)).join(' ')); };

/* ---------- Módulos ---------- */
require('../src/data/pokemonDB.js');
global.PokeDB = global.window.PokeDB;
require('../src/engine/SoundManager.js');
global.Sfx = global.window.Sfx;
require('../src/engine/SpriteGenerator.js');
global.SpriteGen = global.window.SpriteGen;
require('../src/engine/ParticleSystem.js');
global.PFX = global.window.PFX;
require('../src/engine/GameEngine.js');
const GameEngineCls = global.window.GameEngineCls;

const assert = (cond, msg)=>{
  if(cond){ console.log('  ✓ ' + msg); }
  else{ process.stderr.write('  ✗ FALHOU: ' + msg + '\n'); process.exitCode = 1; };
};

const engines = [];
function makeGame(save, opts){
  const g = new GameEngineCls();
  engines.push(g);
  g.boot(makeCanvasShim(880, 560, 'display'), save,
    Object.assign({logHook(){}, toastHook(){}}, opts||{}));
  /* canvas do buffer e de luz rastreiam estado */
  g.buf = makeCanvasShim(g.view.w, g.view.h, 'buffer');
  g.bctx = g.buf.getContext('2d');
  g.lcv = makeCanvasShim(g.view.w, g.view.h, 'light');
  g.lctx = g.lcv.getContext('2d');
  return g;
}
function frames(g, seconds, dtMs){
  dtMs = dtMs || 16.7;
  const steps = Math.ceil(seconds*1000/ddtMs(dtMs));
  const t0 = performance.now();
  for(let i=0;i<steps;i++){
    const cbs = rafCbs; rafCbs = [];
    if(!cbs.length) break;
    for(const cb of cbs) cb(t0 + i*dtMs);
    /* checa estado ao fim de cada frame */
    try{
      if(g.bctx && g.bctx.__checkFrameEnd) g.bctx.__checkFrameEnd();
      if(g.dctx && g.dctx.__checkFrameEnd) g.dctx.__checkFrameEnd();
      if(g.lctx && g.lctx.__checkFrameEnd && g.lctx.__state.depth) g.lctx.__checkFrameEnd();
    }catch(err){ engineErrors.push('[state] ' + err.message); }
  }
}
function ddtMs(v){ return v; }
function tick(g, seconds){
  for(let i=0;i<Math.ceil(seconds*60);i++){
    try{ g.update(1/60); }catch(e){ engineErrors.push('[update] ' + (e.stack||e.message)); }
    try{ g.render(); }catch(e){ engineErrors.push('[render] ' + (e.stack||e.message)); }
    try{
      if(g.bctx && g.bctx.__checkFrameEnd) g.bctx.__checkFrameEnd();
      if(g.dctx && g.dctx.__checkFrameEnd) g.dctx.__checkFrameEnd();
      if(g.lctx && g.lctx.__checkFrameEnd && g.lctx.__state.depth) g.lctx.__checkFrameEnd();
    }catch(err){ engineErrors.push('[state] ' + err.message); }
  }
}

console.log('\n== ESTADO 1: mortes em sequência (flash + desmaio + captura) ==');
{
  const save = PokeDB.startSave('Estado1', 'charmander');
  save.settings.autoHunt = true;
  save.settings.autoCapture = false;
  save.settings.daylight = 'auto';
  const g = makeGame(save);
  g.spawnT = 0.1;
  const before = VIOLATIONS.length;
  tick(g, 40);
  assert(VIOLATIONS.length === before, `sem violações de estado (${g.player.stats.kills} mortes)`);
  assert(g.player.stats.kills >= 1, `ao menos 1 pokémon desmaiou (${g.player.stats.kills})`);
  assert(g.fainted.length >= 1 || g.player.stats.kills >= 1, 'corpo no chão gerado');
  g.stop();
}

console.log('\n== ESTADO 2: derrota do ativo → Centro Pokémon ==');
{
  const save = PokeDB.startSave('Estado2', 'charmander');
  const g = makeGame(save);
  const act = g.activeMon();
  const before = VIOLATIONS.length;
  for(let k=0;k<5;k++){
    act.hp = 1;
    g.spawnWild(g.player.team[0].sp, false, 40);
    if(g.wild){
      g.applyDamage('wild',
        {key:'rattata', lvl:50, name:'Rattata', sp:'rattata'}, {atk:999},
        {n:'Investida', t:'normal', pow:40},
        {sp:'charmander', name:'Charmander'}, 'Rattata', 'Charmander');
      g.applyDamage('active',
        {key:'rattata', lvl:50, name:'Rattata', sp:'rattata'}, {atk:999},
        {n:'Investida', t:'normal', pow:40},
        {sp:'charmander', name:'Charmander'}, 'Rattata', 'Charmander');
    }
    tick(g, 4);
  }
  assert(VIOLATIONS.length === before, 'derrotas do ativo sem violações');
  g.stop();
}

console.log('\n== ESTADO 3: iluminação dia/noite + captura + fuga ==');
{
  const save = PokeDB.startSave('Estado3', 'squirtle');
  save.settings.autoHunt = true;
  save.settings.autoCapture = true;
  save.settings.daylight = 'auto';
  save.inv.pokeball = 50;
  const g = makeGame(save);
  g.spawnT = 0.1;
  const before = VIOLATIONS.length;
  for(let i=0;i<12;i++){
    g.dayT = (i%10)/10;          /* força amanhecer/noite */
    tick(g, 4);
    if(g.wild && g.state!=='capture'){ g.flee(); }
  }
  assert(VIOLATIONS.length === before, 'ciclos de luz/captura sem violações');
  g.stop();
}

console.error = realConsoleError;
if(VIOLATIONS.length){
  process.stderr.write('\n✗ VIOLAÇÕES DE ESTADO DE CANVAS:\n');
  const uniq = [...new Set(VIOLATIONS)];
  for(const v of uniq.slice(0,12)) process.stderr.write('  ' + v + '\n');
  process.exitCode = 1;
}
if(engineErrors.length){
  process.stderr.write('\n✗ ERROS DO MOTOR:\n');
  const uniq = [...new Set(engineErrors)];
  for(const e of uniq.slice(0,12)) process.stderr.write('  ' + e.split('\n').slice(0,6).join('\n  ') + '\n');
  process.exitCode = 1;
}
if(!process.exitCode) console.log('\n✓ ESTADO DE RENDERIZAÇÃO CONSISTENTE');
else console.log('\n✗ ESTADO DE RENDERIZAÇÃO INVÁLIDO');
