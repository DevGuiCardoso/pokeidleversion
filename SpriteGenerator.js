/* ============================================================
   POKÉ-IDLE RPG — SPRITE GENERATOR
   1) Integração automática com a PokeAPI (sprites animados B/W
      via ImageDecoder, PNG estático de fallback, cache IndexedDB)
   2) Recortador automático (remove bordas transparentes, escala
      pixel-perfect, OffscreenCanvas)
   3) Gerador procedural de pixel art: tilesets por bioma,
      treinador animado, pokéballs, cenário e fallback offline
   ============================================================ */
(function(){
'use strict';

/* ---------------- Utilidades básicas ---------------- */
function makeCanvas(w,h){
  if(typeof OffscreenCanvas !== 'undefined'){
    try{ return new OffscreenCanvas(w,h); }catch(e){}
  }
  const c = document.createElement('canvas'); c.width=w; c.height=h; return c;
}
function ctx2d(c){ const x = c.getContext('2d'); x.imageSmoothingEnabled=false; return x; }
function mulberry32(seed){
  let a = seed>>>0;
  return function(){
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a>>>15), 1 | a);
    t = (t + Math.imul(t ^ (t>>>7), 61 | t)) ^ t;
    return ((t ^ (t>>>14)) >>> 0) / 4294967296;
  };
}
function hashStr(s){ let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return h>>>0; }

/* ---------------- URLs da PokeAPI ---------------- */
const SPRITES_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
function animatedURL(dex, shiny){
  return SPRITES_BASE + '/versions/generation-v/black-white/animated/' + (shiny?'shiny/':'') + dex + '.gif';
}
function staticURL(dex){
  return SPRITES_BASE + '/' + dex + '.png';
}
function iconURL(dex){
  return SPRITES_BASE + '/versions/generation-vii/icons/' + dex + '.png';
}

/* ---------------- IndexedDB (cache de sprites) ---------------- */
let _idb = null;
function idbOpen(){
  if(_idb) return _idb;
  _idb = new Promise((resolve)=>{
    try{
      const req = indexedDB.open('pokeidle-assets', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('sprites');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    }catch(e){ resolve(null); }
  });
  return _idb;
}
async function idbGet(key){
  const db = await idbOpen(); if(!db) return null;
  return new Promise((resolve)=>{
    try{
      const tx = db.transaction('sprites','readonly');
      const rq = tx.objectStore('sprites').get(key);
      rq.onsuccess = () => resolve(rq.result || null);
      rq.onerror = () => resolve(null);
    }catch(e){ resolve(null); }
  });
}
async function idbSet(key, val){
  const db = await idbOpen(); if(!db) return;
  try{
    const tx = db.transaction('sprites','readwrite');
    tx.objectStore('sprites').put(val, key);
  }catch(e){}
}
function fetchTimeout(url, ms){
  const ctl = ('AbortController' in window) ? new AbortController() : null;
  const timer = ctl ? setTimeout(()=>ctl.abort(), ms) : null;
  return fetch(url, ctl?{signal:ctl.signal}:{})
    .finally(()=>{ if(timer) clearTimeout(timer); });
}

/* ---------------- Recortador / processador ---------------- */
/* Decodifica um buffer de imagem em frames (GIFs animados viram
   arrays de canvases quando o navegador suporta ImageDecoder) */
async function bufferToFrames(buf, mime){
  const bytes = new Uint8Array(buf);
  const isGif = bytes[0]===0x47 && bytes[1]===0x49 && bytes[2]===0x46;
  if(isGif && 'ImageDecoder' in window){
    try{
      const dec = new ImageDecoder({data:buf, type:'image/gif'});
      await dec.tracks.ready;
      let n = 1;
      try{ n = (dec.tracks.selectedTrack && dec.tracks.selectedTrack.frameCount) || 1; }catch(e){}
      n = Math.min(n, 60);
      const frames = [];
      for(let i=0;i<n;i++){
        const {image} = await dec.decode({frameIndex:i, completeFramesOnly:true});
        const c = makeCanvas(image.displayWidth || image.width, image.displayHeight || image.height);
        const x = ctx2d(c);
        x.imageSmoothingEnabled = false;
        x.drawImage(image, 0, 0);
        if(image.close) image.close();
        frames.push(c);
      }
      if(frames.length) return {frames, animated:frames.length>1};
    }catch(e){ /* cai no fallback estático */ }
  }
  /* Fallback: decodifica primeiro frame via <img> */
  const blob = new Blob([buf], {type: mime || (isGif?'image/gif':'image/png')});
  const url = URL.createObjectURL(blob);
  try{
    const img = await new Promise((res, rej)=>{
      const i = new Image();
      i.onload = ()=>res(i); i.onerror = rej; i.src = url;
    });
    const c = makeCanvas(img.naturalWidth || 96, img.naturalHeight || 96);
    ctx2d(c).drawImage(img, 0, 0);
    return {frames:[c], animated:false};
  }catch(e){ return null; }
  finally{ URL.revokeObjectURL(url); }
}

/* Remove bordas transparentes vazias (bounding box da união dos frames) */
function trimFrames(frames){
  try{
    let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity;
    const f0 = frames[0];
    const data = ctx2d(f0).getImageData(0,0,f0.width,f0.height).data;
    const W = f0.width;
    for(let y=0;y<f0.height;y+=1){
      for(let x=0;x<W;x+=1){
        if(data[(y*W+x)*4+3] > 8){
          if(x<x0)x0=x; if(x>x1)x1=x;
          if(y<y0)y0=y; if(y>y1)y1=y;
        }
      }
    }
    if(x1 < 0) return frames;
    const pad = 1;
    x0 = Math.max(0, x0-pad); y0 = Math.max(0, y0-pad);
    x1 = Math.min(W-1, x1+pad); y1 = Math.min(f0.height-1, y1+pad);
    const w = x1-x0+1, h = y1-y0+1;
    return frames.map(f=>{
      const c = makeCanvas(w,h); const x = ctx2d(c);
      x.imageSmoothingEnabled = false;
      x.drawImage(f, -x0, -y0);
      return c;
    });
  }catch(e){ return frames; }
}

/* Limite de tamanho (mantém pixel-perfect) */
function capFrames(frames, maxDim){
  const f0 = frames[0];
  const m = Math.max(f0.width, f0.height);
  if(m <= maxDim) return frames;
  const s = maxDim / m;
  const w = Math.max(1, Math.round(f0.width*s)), h = Math.max(1, Math.round(f0.height*s));
  return frames.map(f=>{
    const c = makeCanvas(w,h); const x = ctx2d(c);
    x.imageSmoothingEnabled = false;
    x.drawImage(f, 0, 0, w, h);
    return c;
  });
}

/* Redução genérica nearest-neighbor (mantém o traço pixelado) */
function scaleFrames(frames, factor){
  const f0 = frames[0];
  const w = Math.max(1, Math.round(f0.width*factor));
  const h = Math.max(1, Math.round(f0.height*factor));
  return frames.map(f=>{
    const c = makeCanvas(w,h); const x = ctx2d(c);
    x.imageSmoothingEnabled = false;
    x.drawImage(f, 0, 0, w, h);
    return c;
  });
}

/* Escala de mundo: no mapa, o Pokémon fica SEMPRE menor que o
   treinador (17px). Alvo entre 10 e 15px de dimensão máxima —
   espécies pequenas ~10px, médias ~13px, grandes ~15px. */
const MON_WORLD_MIN = 10, MON_WORLD_MAX = 15;
function worldScaleFrames(frames){
  const f0 = frames[0];
  const m = Math.max(f0.width, f0.height);
  const target = Math.min(MON_WORLD_MAX, Math.max(MON_WORLD_MIN, m*0.35));
  const s = target / m;
  if(s >= 1) return frames;
  return scaleFrames(frames, s);
}

async function processBuffer(buf){
  const res = await bufferToFrames(buf);
  if(!res) return null;
  let frames = trimFrames(res.frames);
  frames = capFrames(frames, 128);       // segurança p/ fontes gigantes
  frames = worldScaleFrames(frames);     // escala final de mundo
  return {frames, w:frames[0].width, h:frames[0].height, fps:res.animated?12:0, kind:res.animated?'animated':'static'};
}

/* ---------------- Fallback procedural (offline) ---------------- */
const _procCache = new Map();
function proceduralSprite(key, shiny){
  const ck = key + (shiny?':s':'');
  if(_procCache.has(ck)) return _procCache.get(ck);
  const spc = window.PokeDB.sp(key);
  const dex = spc ? spc.dex : 25;
  const rng = mulberry32(hashStr(key||'mon'));
  const hue = (dex*47)%360;
  const body = `hsl(${hue} 62% 55%)`;
  const bodyD = `hsl(${hue} 62% 38%)`;
  const belly = `hsl(${hue} 45% 78%)`;
  const S = 26;
  const c = makeCanvas(S,S); const x = ctx2d(c);
  const px = (cx,cy,w,h,col)=>{ x.fillStyle=col; x.fillRect(cx,cy,w,h); };
  /* silhueta blob pixelada */
  const cx = 13, cy = 15;
  for(let yy=-8; yy<=8; yy++){
    const ww = Math.round(8*Math.sqrt(Math.max(0,1-(yy*yy)/81)));
    if(ww<=0) continue;
    px(cx-ww, cy+yy, ww*2, 1, yy<0?body:bodyD);
  }
  px(cx-5, cy+2, 10, 5, belly);
  /* orelhas / chifres */
  px(cx-7, cy-10, 3, 4, bodyD); px(cx+4, cy-10, 3, 4, bodyD);
  /* olhos */
  px(cx-4, cy-3, 3, 3, '#fff'); px(cx+1, cy-3, 3, 3, '#fff');
  px(cx-3, cy-2, 1, 2, '#1a1a2e'); px(cx+2, cy-2, 1, 2, '#1a1a2e');
  /* boca */
  px(cx-1, cy+1, 2, 1, '#1a1a2e');
  /* pés */
  px(cx-6, cy+8, 4, 2, bodyD); px(cx+2, cy+8, 4, 2, bodyD);
  if(shiny){
    x.fillStyle = '#ffe08a';
    x.fillRect(2,3,2,2); x.fillRect(21,5,2,2); x.fillRect(5,20,2,2);
  }
  /* mesma escala de mundo dos sprites da PokeAPI (menor que o treinador) */
  const small = scaleFrames([c], 0.5)[0];
  const spr = {frames:[small], w:small.width, h:small.height, fps:0, kind:'procedural'};
  _procCache.set(ck, spr);
  return spr;
}

/* ---------------- Cache + carga de sprites de Pokémon ---------------- */
const _pokeCache = new Map(); // key -> {promise, sprite|null}
function loadPokemon(key, shiny){
  const spc = window.PokeDB.sp(key);
  if(!spc) return Promise.resolve(proceduralSprite(key, shiny));
  const ck = key + (shiny?':s':'');
  const hit = _pokeCache.get(ck);
  if(hit) return hit.promise;
  const entry = {promise:null, sprite:null};
  entry.promise = (async ()=>{
    let buf = null;
    try{ buf = await idbGet(spc.dex + ':' + (shiny?1:0)); }catch(e){}
    if(!buf){
      const urls = [animatedURL(spc.dex, shiny), staticURL(spc.dex)];
      for(const u of urls){
        try{
          const res = await fetchTimeout(u, 9000);
          if(!res.ok) continue;
          const b = await res.arrayBuffer();
          if(b.byteLength < 100) continue;
          buf = b;
          idbSet(spc.dex + ':' + (shiny?1:0), b);
          break;
        }catch(e){ /* tenta próxima URL */ }
      }
    }
    if(buf){
      try{
        const spr = await processBuffer(buf);
        if(spr){ entry.sprite = spr; return spr; }
      }catch(e){}
    }
    entry.sprite = proceduralSprite(key, shiny);
    return entry.sprite;
  })();
  _pokeCache.set(ck, entry);
  return entry.promise;
}
function getMonSprite(key, shiny){
  const hit = _pokeCache.get(key + (shiny?':s':''));
  return (hit && hit.sprite) ? hit.sprite : null;
}
function requestMon(key, shiny){ loadPokemon(key, shiny); }

/* ---------------- Desenho genérico de sprite ---------------- */
const _scratch = makeCanvas(160,160);
const _scratchCtx = ctx2d(_scratch);
function drawSprite(ctx, spr, x, y, o){
  o = o || {};
  const scale = o.scale || 1;
  const frameIdx = (spr.frames.length>1)
    ? Math.floor((performance.now()/1000) * (spr.fps||12)) % spr.frames.length
    : 0;
  const frame = spr.frames[frameIdx];
  if(!frame || !frame.width || !frame.height) return;
  let img = frame;
  let sw = frame.width, sh = frame.height;
  let flashSrc = false;
  if(o.flash > 0){
    /* hit-flash: silhueta branca no MESMO tamanho do frame.
       Antes o canvas inteiro de 160x160 era comprimido para a caixa
       do sprite (~13px), fazendo o pokémon sumir na hora do golpe. */
    if(sw <= _scratch.width && sh <= _scratch.height){
      const sc = _scratchCtx;
      sc.globalCompositeOperation = 'source-over';
      sc.globalAlpha = 1;
      sc.clearRect(0,0,_scratch.width,_scratch.height);
      sc.drawImage(frame, 0, 0);
      sc.globalCompositeOperation = 'source-in';
      sc.globalAlpha = Math.min(1, o.flash);
      sc.fillStyle = '#ffffff';
      sc.fillRect(0, 0, sw, sh);
      sc.globalAlpha = 1;
      sc.globalCompositeOperation = 'source-over';
      img = _scratch;
      flashSrc = true;
    }
  }
  const w = spr.w*scale, h = spr.h*scale;
  const bob = o.bobT ? Math.sin(o.bobT)*1.6 : 0;
  ctx.save();
  try{
    ctx.translate(Math.round(x), Math.round(y) - Math.round(h) - bob);
    if(o.rot) ctx.rotate(o.rot);
    if(o.flip) ctx.scale(-1,1);
    if(o.alpha !== undefined && o.alpha < 1) ctx.globalAlpha = Math.max(0, o.alpha);
    if(o.gray) ctx.filter = `grayscale(${o.gray}) brightness(${1-0.25*o.gray})`;
    const dx = -Math.round(w/2), dy = 0, dw = Math.round(w), dh = Math.round(h);
    if(flashSrc) ctx.drawImage(img, 0, 0, sw, sh, dx, dy, dw, dh);
    else ctx.drawImage(img, dx, dy, dw, dh);
  }finally{
    ctx.filter = 'none';
    ctx.restore();
  }
}
function drawShadow(ctx, x, y, w, alpha){
  ctx.save();
  ctx.globalAlpha = alpha===undefined ? 0.28 : alpha;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.ellipse(x, y, w/2, Math.max(2, w/5), 0, 0, Math.PI*2);
  ctx.fill();
  ctx.restore();
}

/* ============================================================
   TILESET PROCEDURAL (estilo Tibia/GBA)
   ============================================================ */
const TILE = 16;
const BIOME_GROUND = {
  town:       {a:'#79b850', b:'#6ca848', c:'#8cc463', d:'#5c9840'},
  forest:     {a:'#6fb04c', b:'#63a442', c:'#83c25e', d:'#549238'},
  darkforest: {a:'#588a48', b:'#4c7c3e', c:'#6c9a58', d:'#3e6c34'},
  mountain:   {a:'#8a9a6a', b:'#7d8c5e', c:'#9caa78', d:'#6e7c50'},
  volcano:    {a:'#5c4c4c', b:'#504040', c:'#6a5656', d:'#423434'},
  beach:      {a:'#e8d8a0', b:'#dccd90', c:'#f2e4b4', d:'#c8b878'},
  desert:     {a:'#e0c078', b:'#d4b46c', c:'#eccf8c', d:'#c0a05c'},
  cave:       {a:'#5c5566', b:'#504a5a', c:'#6a6376', d:'#443e4e'},
  lake:       {a:'#6fb04c', b:'#63a442', c:'#83c25e', d:'#549238'}
};
const BIOME_WATER = { beach:'#3a8ac8', lake:'#2a7ab8' };

const _tileCache = new Map();
function tileCanvas(key, w, h, painter){
  if(_tileCache.has(key)) return _tileCache.get(key);
  const c = makeCanvas(w,h);
  painter(ctx2d(c), mulberry32(hashStr(key)));
  _tileCache.set(key, c);
  return c;
}

function groundTile(biome, variant){
  const p = BIOME_GROUND[biome] || BIOME_GROUND.forest;
  return tileCanvas(`g:${biome}:${variant}`, TILE, TILE, (x, rng)=>{
    x.fillStyle = p.a; x.fillRect(0,0,TILE,TILE);
    for(let i=0;i<26;i++){
      const px = (rng()*TILE)|0, py = (rng()*TILE)|0;
      x.fillStyle = rng()<0.5 ? p.b : p.c;
      x.fillRect(px,py,1,1);
    }
    for(let i=0;i<5;i++){
      x.fillStyle = p.d;
      x.fillRect((rng()*TILE)|0, (rng()*TILE)|0, 2, 1);
    }
    if(variant===3){ /* tufinho de grama */
      const gx = 3+((rng()*9)|0), gy = 3+((rng()*9)|0);
      x.fillStyle = p.d;
      x.fillRect(gx,gy,1,3); x.fillRect(gx+2,gy+1,1,2); x.fillRect(gx+1,gy,1,4);
      x.fillStyle = p.c; x.fillRect(gx+1,gy+1,1,2);
    }
  });
}
function sandTile(biome, variant){
  const p = BIOME_GROUND[biome] || BIOME_GROUND.beach;
  return tileCanvas(`s:${biome}:${variant}`, TILE, TILE, (x, rng)=>{
    x.fillStyle = p.a; x.fillRect(0,0,TILE,TILE);
    for(let i=0;i<22;i++){
      x.fillStyle = rng()<0.5?p.b:p.c;
      x.fillRect((rng()*TILE)|0,(rng()*TILE)|0,1,1);
    }
    /* ondulações de areia */
    x.fillStyle = p.d;
    const oy = variant*3;
    for(let i=0;i<TILE;i+=2) x.fillRect(i, (4+oy)%TILE, 1, 1);
  });
}
function caveFloorTile(variant){
  return tileCanvas(`cf:${variant}`, TILE, TILE, (x, rng)=>{
    x.fillStyle = '#554e60'; x.fillRect(0,0,TILE,TILE);
    for(let i=0;i<24;i++){
      x.fillStyle = rng()<0.5?'#4a4454':'#645d72';
      x.fillRect((rng()*TILE)|0,(rng()*TILE)|0,1,1);
    }
    if(variant===2){ /* rachadura */
      x.fillStyle = '#3a3446';
      let cx=2, cy=(rng()*10)|0;
      for(let i=0;i<7;i++){ x.fillRect(cx,cy,2,1); cx+=2; cy+=(rng()*3|0)-1; if(cy<0)cy=0; if(cy>14)cy=14; }
    }
    if(variant===3){ x.fillStyle='#6e687c'; x.fillRect(4,4,3,2); x.fillRect(10,9,3,2); }
  });
}
function caveWallTile(){
  return tileCanvas('cw', TILE, TILE, (x, rng)=>{
    x.fillStyle = '#37324a'; x.fillRect(0,0,TILE,TILE);
    x.fillStyle = '#2c283c';
    x.fillRect(0,5,TILE,1); x.fillRect(0,11,TILE,1);
    x.fillRect(7,0,1,5); x.fillRect(3,6,1,5); x.fillRect(11,12,1,4);
    for(let i=0;i<10;i++){
      x.fillStyle = rng()<0.5?'#443e58':'#241f34';
      x.fillRect((rng()*TILE)|0,(rng()*TILE)|0,1,1);
    }
  });
}
function lavaTile(frame){
  return tileCanvas('lv:'+frame, TILE, TILE, (x, rng)=>{
    x.fillStyle = '#4e3f3f'; x.fillRect(0,0,TILE,TILE);
    for(let i=0;i<18;i++){ x.fillStyle='#5c4a4a'; x.fillRect((rng()*TILE)|0,(rng()*TILE)|0,2,1); }
    /* veios de lava brilhantes */
    x.fillStyle = '#e86a20';
    x.fillRect(2,3,9,2); x.fillRect(8,9,6,2); x.fillRect(1,11,5,2);
    x.fillStyle = frame ? '#ffc840' : '#ff9a30';
    x.fillRect(4,3,4,1); x.fillRect(9,9,3,1); x.fillRect(2,11,2,1);
    x.fillStyle = frame ? '#ffe080' : '#ffc840';
    x.fillRect(5,3,2,1); x.fillRect(10,9,1,1);
  });
}
function waterTile(biome, frame){
  const col = BIOME_WATER[biome] || '#2a7ab8';
  return tileCanvas(`w:${biome}:${frame}`, TILE, TILE, (x)=>{
    x.fillStyle = col; x.fillRect(0,0,TILE,TILE);
    x.fillStyle = '#5aaede';
    const oy = frame*3;
    x.fillRect(1,(2+oy)%TILE,5,1); x.fillRect(9,(6+oy)%TILE,5,1); x.fillRect(4,(11+oy)%TILE,6,1);
    x.fillStyle = '#8ad0f2';
    x.fillRect(2,(2+oy)%TILE,2,1); x.fillRect(10,(6+oy)%TILE,2,1);
    x.fillStyle = '#1e5a94';
    x.fillRect(6,(9+oy)%TILE,4,1); x.fillRect(0,(13+oy)%TILE,4,1);
  });
}
function pathTile(){
  return tileCanvas('path', TILE, TILE, (x, rng)=>{
    x.fillStyle = '#b0905c'; x.fillRect(0,0,TILE,TILE);
    for(let i=0;i<24;i++){
      x.fillStyle = rng()<0.5?'#a2824e':'#c0a070';
      x.fillRect((rng()*TILE)|0,(rng()*TILE)|0,2,1);
    }
    x.fillStyle = '#8a6c40';
    x.fillRect(3,4,2,2); x.fillRect(11,10,2,2);
  });
}

/* ---------------- Decorativos (árvores, pedras, etc) ---------------- */
function treeSprite(biome){
  const dark = biome==='darkforest';
  const dk = dark?'#2c3a44':(biome==='mountain'?'#3a6a3a':'#2e6a2e');
  const md = dark?'#3c5a50':(biome==='mountain'?'#4e8a48':'#3f8a3a');
  const lt = dark?'#4e7a5c':'#57a84a';
  return tileCanvas(`tree:${biome}`, 22, 30, (x, rng)=>{
    /* tronco */
    x.fillStyle = '#6a4a28'; x.fillRect(9,20,4,9);
    x.fillStyle = '#573c1e'; x.fillRect(12,20,1,9);
    /* copa em camadas */
    const blob=(cx,cy,r,col)=>{
      x.fillStyle = col;
      for(let yy=-r; yy<=r; yy++){
        const ww = Math.round(r*Math.sqrt(Math.max(0,1-(yy*yy)/(r*r))));
        if(ww>0) x.fillRect(cx-ww, cy+yy, ww*2, 1);
      }
    };
    blob(11,12,10,dk); blob(11,10,8,md); blob(9,7,5,lt);
    /* textura */
    for(let i=0;i<14;i++){
      x.fillStyle = rng()<0.5?dk:lt;
      x.fillRect(3+((rng()*16)|0), 4+((rng()*14)|0), 2, 1);
    }
  });
}
function rockSprite(biome){
  return tileCanvas(`rock:${biome}`, 16, 12, (x, rng)=>{
    x.fillStyle = biome==='volcano'?'#4a3c3c':'#8a8a96';
    x.beginPath();
    x.moveTo(2,11); x.lineTo(4,5); x.lineTo(8,2); x.lineTo(13,5); x.lineTo(14,11);
    x.closePath(); x.fill();
    x.fillStyle = biome==='volcano'?'#5c4a4a':'#b0b0bc';
    x.fillRect(5,4,5,3); x.fillRect(4,7,3,2);
    x.fillStyle = '#3a3a46';
    x.fillRect(2,10,12,1); x.fillRect(8,6,1,4);
  });
}
function cactusSprite(){
  return tileCanvas('cactus', 14, 24, (x)=>{
    x.fillStyle = '#4a9a4a';
    x.fillRect(5,4,4,19);
    x.fillRect(1,8,4,3); x.fillRect(1,6,2,5);
    x.fillRect(9,12,4,3); x.fillRect(11,10,2,5);
    x.fillStyle = '#3a7c3a';
    x.fillRect(8,4,1,19); x.fillRect(4,8,1,3);
    x.fillStyle = '#d8e8b0';
    x.fillRect(6,1,2,3);
    for(let i=0;i<6;i++){ x.fillStyle='#e8f0c8'; x.fillRect(4+((i*3)%7), 6+i*2, 1, 1); }
  });
}
function flowerSprite(variant){
  return tileCanvas('fl:'+variant, 10, 8, (x)=>{
    const col = variant===0 ? '#e04848' : '#f078b0';
    /* florzinha 1 */
    x.fillStyle='#3f8a3a'; x.fillRect(2,4,1,4);
    x.fillStyle=col; x.fillRect(1,2,3,2); x.fillRect(2,1,1,4);
    x.fillStyle='#ffe08a'; x.fillRect(2,2,1,1);
    /* florzinha 2 */
    x.fillStyle='#3f8a3a'; x.fillRect(7,5,1,3);
    x.fillStyle=col; x.fillRect(6,3,3,2); x.fillRect(7,2,1,3);
    x.fillStyle='#fff'; x.fillRect(7,3,1,1);
  });
}
function tallgrassSprite(frame){
  return tileCanvas('tg:'+frame, TILE, TILE, (x)=>{
    const sway = frame ? 1 : 0;
    x.fillStyle = '#3e7c30';
    for(let i=0;i<6;i++){
      const bx = 1 + i*2 + (i%2 ? sway : -sway*0);
      x.fillRect(bx, 6+(i%3)*2, 1, 10-(i%3)*2);
    }
    x.fillStyle = '#57a84a';
    for(let i=0;i<5;i++){
      const bx = 2 + i*2 + (i%2 ? -sway : sway);
      x.fillRect(bx, 8+(i%2)*3, 1, 8-(i%2)*3);
    }
  });
}
function bushSprite(frame){
  return tileCanvas('bush:'+frame, 18, 14, (x, rng)=>{
    const sway = frame?1:0;
    x.fillStyle = '#2e6a2e';
    x.beginPath(); x.ellipse(9+sway,8,8,5,0,0,Math.PI*2); x.fill();
    x.fillStyle = '#3f8a3a';
    x.beginPath(); x.ellipse(8+sway,7,6,4,0,0,Math.PI*2); x.fill();
    x.fillStyle = '#57a84a';
    x.fillRect(4+sway,5,3,2); x.fillRect(9+sway,4,2,2);
  });
}

/* Centro Pokémon (construção) */
function buildingSprite(){
  return tileCanvas('building', 56, 46, (x)=>{
    /* sombra base */
    x.fillStyle='rgba(0,0,0,.25)'; x.fillRect(4,42,50,4);
    /* paredes */
    x.fillStyle = '#e8d8b0'; x.fillRect(6,18,44,24);
    x.fillStyle = '#d0c098'; x.fillRect(6,18,44,2); x.fillRect(46,18,4,24);
    /* telhado */
    x.fillStyle = '#c23838'; x.fillRect(2,6,52,14);
    x.fillStyle = '#a02828'; x.fillRect(2,6,52,3); x.fillRect(2,17,52,3);
    x.fillStyle = '#e06060'; x.fillRect(2,10,52,2);
    /* porta */
    x.fillStyle = '#6a4a28'; x.fillRect(24,28,9,14);
    x.fillStyle = '#573c1e'; x.fillRect(24,28,9,2);
    x.fillStyle = '#ffe08a'; x.fillRect(30,34,2,2);
    /* janelas */
    x.fillStyle = '#5ad0e0'; x.fillRect(11,24,8,7); x.fillRect(37,24,8,7);
    x.fillStyle = '#3898b0'; x.fillRect(11,27,8,1); x.fillRect(14,24,1,7); x.fillRect(37,27,8,1); x.fillRect(40,24,1,7);
    x.fillStyle = '#fff'; x.fillRect(11,24,8,1);
    /* placa com cruz (Centro Pokémon) */
    x.fillStyle = '#fff'; x.fillRect(24,8,9,9);
    x.fillStyle = '#c23838'; x.fillRect(27,10,3,5); x.fillRect(25,12,7,1);
  });
}

function getTile(biome, kind, variant){
  variant = variant|0;
  switch(kind){
    case 'grass':    return groundTile(biome, variant);
    case 'sand':     return sandTile(biome, variant);
    case 'cavefloor':return caveFloorTile(variant);
    case 'cavewall': return caveWallTile();
    case 'lava':     return lavaTile(variant);
    case 'water':    return waterTile(biome, variant);
    case 'path':     return pathTile();
    default:         return groundTile(biome, 0);
  }
}
function getDecor(biome, kind, variant){
  switch(kind){
    case 'tree':     return treeSprite(biome);
    case 'rock':     return rockSprite(biome);
    case 'cactus':   return cactusSprite();
    case 'flower':   return flowerSprite(variant|0);
    case 'tallgrass':return tallgrassSprite(variant|0);
    case 'bush':     return bushSprite(variant|0);
    case 'building': return buildingSprite();
    default:         return groundTile(biome, 0);
  }
}
function tileSpriteSize(biome, kind){
  if(kind==='tree') return {w:22,h:30};
  if(kind==='cactus') return {w:14,h:24};
  if(kind==='building') return {w:56,h:46};
  if(kind==='rock') return {w:16,h:12};
  return {w:TILE,h:TILE};
}

/* ============================================================
   TREINADOR (pixel art 12x17, 4 direções + animações)
   Paleta: R cap vermelho, S pele, B camisa azul, P calça, k sapato
   ============================================================ */
const TPAL = {
  o:'#2a1e16', R:'#d84040', r:'#a02828', S:'#f0c8a0', s:'#c89868',
  B:'#3868c8', b:'#27488c', P:'#7a4a28', k:'#302018', E:'#1a1a2e', h:'#6a4020'
};
function gridCanvas(rows){
  const w = rows[0].length, h = rows.length;
  const c = makeCanvas(w,h); const x = ctx2d(c);
  for(let y=0;y<h;y++){
    for(let x2=0;x2<w;x2++){
      const ch = rows[y][x2];
      if(ch !== '.' && TPAL[ch]){ x.fillStyle = TPAL[ch]; x.fillRect(x2,y,1,1); }
    }
  }
  return c;
}
const LEGS_IDLE = ['...oP..Po...','...oP..Po...','..okko.okko.'];
const LEGS_W0   = ['..oPP..Po...','..okk..Po...','......okko..'];
const LEGS_W2   = ['...oP..PPo..','...oP..okko.','..okko......'];
const LEGS_S_IDLE = ['...oP.Po....','...oP.Po....','..okk.okko..'];
const LEGS_S_W0   = ['..oP...Po...','..oP...Po...','.okko..okko.'];

const DOWN_BODY = [
  '....oooo....',
  '...oRRRRo...',
  '..oRRRRRRo..',
  '..orrrrrro..',
  '..oSSSSSSo..',
  '..oSESSESo..',
  '..oSSssSSo..',
  '...oSSSSo...',
  '..oBBBBBBo..',
  '.oBSBBBBsBo.',
  '.oBSBBBBsBo.',
  '.oosBBBBsoo.',
  '...oPPPPo...',
  '...oPPPPo...'
];
const UP_BODY = [
  '....oooo....',
  '...oRRRRo...',
  '..oRRRRRRo..',
  '..oRRRRRRo..',
  '..ohhhhhho..',
  '..ohhhhhho..',
  '..ohhhhhho..',
  '...ohhhho...',
  '..oBBBBBBo..',
  '.oBbBBBBbBo.',
  '.oBbBBBBbBo.',
  '.oobBBBBoo..',
  '...oPPPPo...',
  '...oPPPPo...'
];
const SIDE_BODY = [
  '....oooo....',
  '...oRRRRo...',
  '..oRRRRRRo..',
  '..oRRRRrrr..',
  '..oSSSSSSo..',
  '..oSSSSESo..',
  '..oSSssSSo..',
  '...oSSSSo...',
  '..oBBBBBBo..',
  '..oBBBBsBo..',
  '..oBBBBsBo..',
  '..oBBBBBBo..',
  '...oPPPPo...',
  '...oPPPPo...'
];
/* braços erguidos (arremesso, de frente) */
const DOWN_THROW_BODY = DOWN_BODY.slice();
DOWN_THROW_BODY[9]  = '.SoBBBBBBoS.';
DOWN_THROW_BODY[10] = '.SoBBBBBBoS.';
/* braço estendido (arremesso, de lado — para a direita) */
const SIDE_THROW_BODY = SIDE_BODY.slice();
SIDE_THROW_BODY[9]  = '..oBBBBBBSsS';
SIDE_THROW_BODY[10] = '..oBBBBBBo..';

const _trainerCache = new Map();
function trainerFrame(dir, name, bodyRows, legRows){
  const key = dir+':'+name;
  if(_trainerCache.has(key)) return _trainerCache.get(key);
  const c = gridCanvas(bodyRows.concat(legRows));
  _trainerCache.set(key, c);
  return c;
}
function squash(base){
  const key = 'sq:'+base.width+':'+base.height+':'+(base.__id||Math.random());
  if(_trainerCache.has(key)) return _trainerCache.get(key);
  const c = makeCanvas(base.width, base.height);
  const x = ctx2d(c);
  x.drawImage(base, 0, 0, base.width, Math.floor(base.height*0.7), 0, 1, base.width, Math.floor(base.height*0.7));
  x.drawImage(base, 0, Math.floor(base.height*0.7), base.width, base.height-Math.floor(base.height*0.7),
              0, Math.floor(base.height*0.7), base.width, base.height-Math.floor(base.height*0.7));
  c.__sq = true;
  _trainerCache.set(key, c);
  return c;
}
/* Frames por direção: idle[2], walk[4], throw[3] */
function buildTrainer(){
  const out = {};
  const mk = (dir, body)=>{
    const frames = { idle:[], walk:[], throw:[] };
    const legsIdle = dir==='side' ? LEGS_S_IDLE : LEGS_IDLE;
    const legsW0   = dir==='side' ? LEGS_S_W0   : LEGS_W0;
    const legsW2   = dir==='side' ? LEGS_S_IDLE : LEGS_W2;
    frames.idle[0] = trainerFrame(dir,'i0',body,legsIdle);
    frames.idle[1] = squash(frames.idle[0]);
    frames.walk[0] = trainerFrame(dir,'w0',body,legsW0);
    frames.walk[1] = frames.idle[0];
    frames.walk[2] = trainerFrame(dir,'w2',body,legsW2);
    frames.walk[3] = frames.idle[0];
    if(dir==='down' || dir==='side'){
      const tbody = dir==='down' ? DOWN_THROW_BODY : SIDE_THROW_BODY;
      frames.throw[0] = trainerFrame(dir,'t0',tbody,legsIdle);
      frames.throw[1] = frames.idle[0];
      frames.throw[2] = frames.idle[0];
    }else{
      frames.throw[0] = frames.idle[0];
      frames.throw[1] = frames.idle[0];
      frames.throw[2] = frames.idle[0];
    }
    out[dir] = frames;
  };
  mk('down', DOWN_BODY);
  mk('up', UP_BODY);
  mk('side', SIDE_BODY);
  return out;
}
let TRAINER = null;
function getTrainer(dir, anim, frame){
  if(!TRAINER) TRAINER = buildTrainer();
  const d = TRAINER[dir] ? dir : 'down';
  const a = TRAINER[d][anim] ? anim : 'idle';
  const arr = TRAINER[d][a];
  return arr[((frame|0) % arr.length + arr.length) % arr.length];
}

/* ============================================================
   POKÉBALLS (pixel art com rotação + frame aberto)
   frames 0..7 = rotação do brilho | frame 8 = aberta
   ============================================================ */
const BALL_STYLE = {
  pokeball:   {top:'#e04848', accent:'#a02828'},
  greatball:  {top:'#4a68d8', accent:'#e04848'},
  ultraball:  {top:'#2c2c3c', accent:'#f2c14e'},
  masterball: {top:'#a050c8', accent:'#f070d0'},
  night_ball: {top:'#252052', accent:'#a89cff'},
  garden_ball:{top:'#4f9b48', accent:'#d8e85a'}
};
function getBall(type, frame){
  const st = BALL_STYLE[type] || BALL_STYLE.pokeball;
  const open = frame >= 8;
  return tileCanvas(`ball:${type}:${frame}`, 14, 14, (x)=>{
    const cx = 7, cy = open ? 8 : 7, r = 5;
    if(open){
      /* metade de cima erguida + feixe */
      x.fillStyle = '#ffffff';
      x.fillRect(cx-4, 1, 8, 3);
      x.fillStyle = '#ffe8a0'; x.fillRect(cx-2, 3, 4, 2);
      /* tampa voando */
      x.fillStyle = st.top; x.fillRect(cx-3, 0, 6, 2);
      x.fillStyle = st.accent; x.fillRect(cx-3, 0, 2, 2);
      /* base */
      x.fillStyle = '#f0f0f0'; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI); x.fill();
      x.fillStyle = '#222'; x.fillRect(cx-r, cy-1, r*2, 2);
      x.fillStyle = '#fff'; x.beginPath(); x.arc(cx, cy, 2, 0, Math.PI*2); x.fill();
      x.fillStyle = '#222'; x.beginPath(); x.arc(cx, cy, 1, 0, Math.PI*2); x.fill();
      return;
    }
    const rot = (frame%8)/8 * Math.PI*2;
    const sq = 1 + 0.06*Math.cos(rot);
    /* metade de cima (cor da bola) */
    x.save();
    x.translate(cx, cy);
    x.scale(sq, 1);
    x.fillStyle = st.top;
    x.beginPath(); x.arc(0, 0, r, Math.PI, 0); x.fill();
    /* detalhes por tipo */
    if(type==='greatball'){
      x.fillStyle = st.accent;
      x.fillRect(-4,-4,2,2); x.fillRect(2,-4,2,2);
    }else if(type==='ultraball'){
      x.fillStyle = st.accent; x.fillRect(-r,-2,r*2,1);
      x.fillStyle = '#f8f8f8'; x.fillRect(-r,-4,r*2,1);
    }else if(type==='masterball'){
      x.fillStyle = st.accent; x.fillRect(-1,-4,2,2); x.fillRect(-3,-3,1,1); x.fillRect(2,-3,1,1);
    }else if(type==='night_ball'){
      x.fillStyle = st.accent; x.fillRect(-1,-4,2,2); x.fillRect(1,-3,1,1); x.fillRect(0,-2,1,1); x.fillRect(-1,-1,1,1);
    }else if(type==='garden_ball'){
      x.fillStyle = st.accent; x.fillRect(-3,-3,2,1); x.fillRect(-2,-2,1,1); x.fillRect(2,-3,2,1);
    }else{
      x.fillStyle = st.accent; x.fillRect(-r,-1,r*2,1);
    }
    /* brilho rotativo */
    const hx = Math.cos(rot)*2.4, hy = -Math.sin(rot)*2.4 - 1;
    x.fillStyle = '#ffffff';
    x.fillRect(Math.round(hx)-1, Math.round(hy)-1, 2, 2);
    x.fillRect(Math.round(hx*1.4)-0, Math.round(hy*1.4)-0, 1, 1);
    x.restore();
    /* metade de baixo (branca) */
    x.fillStyle = '#f0f0f0';
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI); x.fill();
    /* faixa central */
    x.fillStyle = '#222'; x.fillRect(cx-r, cy-1, r*2, 2);
    /* botão */
    x.fillStyle = '#fff'; x.beginPath(); x.arc(cx, cy, 2, 0, Math.PI*2); x.fill();
    x.fillStyle = '#888'; x.beginPath(); x.arc(cx, cy, 1, 0, Math.PI*2); x.fill();
    /* sombreado */
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(cx-r, cy+r-1, r*2, 1);
  });
}

/* ============================================================
   EXPORT
   ============================================================ */
window.SpriteGen = {
  loadPokemon, getMonSprite, requestMon, proceduralSprite,
  drawSprite, drawShadow,
  getTile, getDecor, tileSpriteSize,
  getTrainer, getBall,
  iconURL, staticURL, animatedURL,
  makeCanvas, ctx2d, mulberry32, hashStr,
  TILE:16
};
})();
