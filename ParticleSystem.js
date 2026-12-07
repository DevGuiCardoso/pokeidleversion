/* ============================================================
   POKÉ-IDLE RPG — PARTICLE SYSTEM
   Ataques elementais, clima ambiente, floating combat text,
   confetes/fumaça, tremor de tela e luzes dinâmicas.
   Todas as partículas vivem em COORDENADAS DE MUNDO.
   ============================================================ */
(function(){
'use strict';

const TYPE_COLORS = () => window.PokeDB.TYPE_COLORS;
const rnd = (a,b)=>a+Math.random()*(b-a);
const pick = arr => arr[(Math.random()*arr.length)|0];

/* Configuração visual por tipo de ataque */
const TYPE_FX = {
  normal:  {melee:true,  colors:['#ffffff','#fff2c0'], n:14, size:2},
  fighting:{melee:true,  colors:['#ffd76a','#ffffff'], n:16, size:2},
  fire:    {jet:true, dur:0.42, kind:'flame', colors:['#ff9a30','#ffd040','#ff5a20'], smoke:true, add:true, size:3},
  dragon:  {jet:true, dur:0.42, kind:'flame', colors:['#7038f8','#a890f0','#4a2ac8'], add:true, size:3},
  water:   {jet:true, dur:0.42, kind:'drop',  colors:['#5aaede','#8ad0f2','#2a7ab8'], splash:true, size:2},
  grass:   {jet:true, dur:0.5,  kind:'leaf',  colors:['#57a84a','#7ec850','#3f8a3a'], size:3},
  bug:     {jet:true, dur:0.4,  kind:'leaf',  colors:['#a8b820','#d0e050'], size:2},
  ice:     {jet:true, dur:0.4,  kind:'shard', colors:['#a8e8f0','#d8f8ff','#78c8d8'], size:2},
  rock:    {jet:true, dur:0.4,  kind:'chunk', colors:['#b8a038','#8a7a30','#c8b868'], grav:220, size:3},
  ground:  {jet:true, dur:0.4,  kind:'chunk', colors:['#e0c068','#b09040'], grav:200, size:3},
  psychic: {jet:true, dur:0.45, kind:'orb',   colors:['#f85888','#c040a0'], swirl:true, add:true, size:3},
  fairy:   {jet:true, dur:0.45, kind:'star',  colors:['#f8a8d0','#ffd0e8','#f070b8'], add:true, size:2},
  ghost:   {jet:true, dur:0.5,  kind:'orb',   colors:['#705898','#a890d0','#382860'], add:true, size:4},
  dark:    {jet:true, dur:0.5,  kind:'orb',   colors:['#705848','#4a3828','#a89078'], size:3},
  electric:{bolt:true, colors:['#ffe040','#ffffff']},
  steel:   {bolt:true, colors:['#e0e0f0','#b8b8d0']},
  flying:  {jet:true, dur:0.4, kind:'wind',  colors:['#ffffff','#d8e8f8'], size:2},
  poison:  {jet:true, dur:0.45, kind:'bubble',colors:['#a040a0','#c070c8'], size:3}
};

const PFX = {
  parts:[], texts:[], jets:[], bolts:[], lights:[],
  shakeT:0, shakeMag:0, ambientT:0, _ambCap:0,
  textsEnabled:true,

  clear(){ this.parts.length=0; this.texts.length=0; this.jets.length=0; this.bolts.length=0; this.lights.length=0; },

  /* ---------------- Tremor de tela ---------------- */
  shake(mag){ this.shakeT = Math.max(this.shakeT, 0.28); this.shakeMag = Math.max(this.shakeMag, mag); },
  getShake(){
    if(this.shakeT <= 0) return {x:0, y:0};
    const k = this.shakeT / 0.28;
    return { x:(Math.random()*2-1)*this.shakeMag*k, y:(Math.random()*2-1)*this.shakeMag*k };
  },

  /* ---------------- Luzes dinâmicas (consumidas pelo motor) ---------------- */
  addLight(x, y, r, color, intensity, ttl){
    if(this.lights.length > 40) this.lights.shift();
    this.lights.push({x, y, r, color, intensity, ttl:ttl||0.4, maxTtl:ttl||0.4});
  },

  /* ---------------- Spawn de partícula genérico ---------------- */
  part(p){
    if(this.parts.length > 700) return;
    p.t = 0;
    p.max = p.max || 0.6;
    p.size = p.size || 2;
    p.g = p.g || 0;
    p.drag = p.drag || 0;
    p.rot = p.rot || 0;
    p.vr = p.vr || 0;
    p.kind = p.kind || 'px';
    p.comp = p.comp || 'source-over';
    this.parts.push(p);
  },

  burst(x, y, o){
    o = o || {};
    const colors = o.colors || ['#ffffff'];
    const n = o.n || 12;
    const spd = o.spd || 70;
    for(let i=0;i<n;i++){
      const a = Math.random()*Math.PI*2;
      const v = rnd(spd*0.35, spd);
      this.part({
        x, y, vx:Math.cos(a)*v, vy:Math.sin(a)*v - (o.up||0),
        colors:colors, color:pick(colors),
        size:o.size||2, max:rnd(0.3,o.max||0.6), g:o.g!==undefined?o.g:120,
        kind:o.kind||'px', comp:o.comp||'source-over', vr:rnd(-8,8)
      });
    }
    if(o.ring){
      this.part({x, y, kind:'ring', color:o.ringColor||'#ffffff', size:4, max:0.3, comp:'lighter'});
    }
    if(o.light){ this.addLight(x, y, o.lightR||40, o.light||'#ffcf60', 0.7, 0.35); }
  },

  smokePuff(x, y, n, col){
    for(let i=0;i<(n||8);i++){
      this.part({
        x:x+rnd(-6,6), y:y+rnd(-8,2),
        vx:rnd(-22,22), vy:rnd(-45,-15), g:-14,
        color:col || pick(['#c8c4d8','#a8a4bc','#8888a0']),
        size:rnd(3,6), max:rnd(0.5,0.9), kind:'smoke'
      });
    }
  },
  confetti(x, y){
    const cols = ['#ffd76a','#ff8ab0','#7ee0f0','#8aff8a','#c8a0ff','#ffffff'];
    for(let i=0;i<36;i++){
      const a = rnd(-Math.PI, 0);
      const v = rnd(60, 170);
      this.part({
        x, y, vx:Math.cos(a)*v, vy:Math.sin(a)*v,
        color:pick(cols), size:rnd(2,3.5), max:rnd(0.9,1.5),
        g:190, drag:1.4, kind:'conf', vr:rnd(-12,12), rot:rnd(0,6)
      });
    }
    this.addLight(x, y, 46, '#ffd76a', 0.7, 0.5);
  },
  stars(x, y, n){
    for(let i=0;i<(n||5);i++){
      this.part({
        x:x+rnd(-7,7), y:y+rnd(-7,5), vx:rnd(-16,16), vy:rnd(-30,-8),
        color:pick(['#ffe08a','#fff8d0']), size:rnd(2,3.5), max:rnd(0.4,0.7),
        kind:'star', comp:'lighter', vr:rnd(-6,6)
      });
    }
  },
  sparkle(x, y, color){
    this.part({x, y, vx:rnd(-10,10), vy:rnd(-24,-6), color:color||'#ffe08a',
      size:rnd(1.5,3), max:rnd(0.3,0.6), kind:'star', comp:'lighter'});
  },

  /* ---------------- Texto flutuante ---------------- */
  floatText(x, y, text, kind, big){
    if(this.textsEnabled === false) return;
    if(this.texts.length > 40) this.texts.shift();
    this.texts.push({
      x, y, text, kind:kind||'dmg', big:!!big,
      vy:-52, g:120, t:0, max: big?1.25:1.0
    });
  },

  /* ---------------- Ataque por tipo ---------------- */
  typeAttack(type, from, to, onImpact){
    const cfg = TYPE_FX[type] || TYPE_FX.normal;
    if(cfg.melee){
      /* físico: riscos de impacto + estouro no alvo */
      const ang = Math.atan2(to.y-from.y, to.x-from.x);
      for(let i=0;i<3;i++){
        const off = (i-1)*6;
        this.part({
          x:to.x - Math.cos(ang)*8, y:to.y - Math.sin(ang)*8 + off,
          vx:Math.cos(ang)*130, vy:Math.sin(ang)*130,
          color:'#ffffff', size:1.5, max:0.14, kind:'spark', comp:'lighter'
        });
      }
      setTimeout(()=>{ if(onImpact) onImpact(); }, 60);
      this.burst(to.x, to.y, {colors:cfg.colors, n:cfg.n, spd:90, size:cfg.size, light:true, lightColor:'#fff2c0'});
      return;
    }
    if(cfg.bolt){
      /* elétrico: raio em zigue-zague */
      const pts = [];
      const segs = 7;
      for(let i=0;i<=segs;i++){
        const p = i/segs;
        const jitter = (i===0 || i===segs) ? 0 : rnd(-9,9);
        const nx = -(to.y-from.y), ny = (to.x-from.x);
        const nl = Math.hypot(nx,ny)||1;
        pts.push({
          x: from.x+(to.x-from.x)*p + (nx/nl)*jitter,
          y: from.y+(to.y-from.y)*p + (ny/nl)*jitter
        });
      }
      this.bolts.push({pts, t:0, max:0.18, color:cfg.colors[0]});
      this.addLight(to.x, to.y, 55, '#ffe040', 0.9, 0.25);
      this.burst(to.x, to.y, {colors:cfg.colors, n:14, spd:110, comp:'lighter', max:0.4});
      setTimeout(()=>{ if(onImpact) onImpact(); }, 140);
      return;
    }
    /* projétil/jato com partículas contínuas */
    this.jets.push({
      cfg, from:{x:from.x, y:from.y-8}, to:{x:to.x, y:to.y-8},
      t:0, dur:cfg.dur, onImpact
    });
  },

  /* ---------------- Atualização ---------------- */
  update(dt, world){
    /* jets */
    for(let i=this.jets.length-1;i>=0;i--){
      const j = this.jets[i];
      j.t += dt;
      const p = Math.min(1, j.t/j.dur);
      const cx = j.from.x + (j.to.x-j.from.x)*p;
      const cy = j.from.y + (j.to.y-j.from.y)*p - Math.sin(p*Math.PI)*14;
      const ang = Math.atan2(j.to.y-cy, j.to.x-cx);
      const c = j.cfg;
      for(let k=0;k<3;k++){
        const spread = rnd(-0.45,0.45);
        const v = rnd(50,110);
        this.part({
          x:cx+rnd(-2,2), y:cy+rnd(-2,2),
          vx:Math.cos(ang+spread)*v, vy:Math.sin(ang+spread)*v,
          color:pick(c.colors), size:rnd(c.size*0.6, c.size),
          max:rnd(0.25,0.45), kind:c.kind, comp:c.add?'lighter':'source-over',
          g:c.grav||0, vr:rnd(-10,10), swirl:c.swirl, cx0:j.from.x
        });
        if(c.smoke && Math.random()<0.3){
          this.part({x:cx, y:cy, vx:rnd(-8,8), vy:rnd(-20,-6), g:-16,
            color:'#8a8898', size:rnd(2,4), max:0.55, kind:'smoke'});
        }
      }
      if(c.kind==='flame' || c.kind==='orb'){
        this.addLight(cx, cy, 34, c.colors[0], 0.5, 0.15);
      }
      if(p >= 1){
        this.jets.splice(i,1);
        this.burst(j.to.x, j.to.y, {
          colors:c.colors, n:16, spd:100, size:c.size,
          splash:c.splash, g:c.splash?160:120, max:0.5,
          light:true, lightColor:c.colors[0]
        });
        if(c.splash){
          for(let k=0;k<8;k++){
            this.part({x:j.to.x+rnd(-8,8), y:j.to.y, vx:rnd(-40,40), vy:rnd(-90,-30),
              g:280, color:'#8ad0f2', size:1.5, max:0.5, kind:'px'});
          }
        }
        if(j.onImpact) j.onImpact();
      }
    }
    /* bolts */
    for(let i=this.bolts.length-1;i>=0;i--){
      const b = this.bolts[i]; b.t += dt;
      if(b.t >= b.max) this.bolts.splice(i,1);
    }
    /* luzes */
    for(let i=this.lights.length-1;i>=0;i--){
      const l = this.lights[i]; l.ttl -= dt;
      if(l.ttl <= 0) this.lights.splice(i,1);
    }
    /* partículas */
    for(let i=this.parts.length-1;i>=0;i--){
      const p = this.parts[i];
      p.t += dt;
      if(p.t >= p.max){ this.parts.splice(i,1); continue; }
      if(p.swirl){ p.vx = Math.cos((p.t*14)+(p.x0||0))*60; }
      p.vy += p.g*dt;
      if(p.drag){ p.vx -= p.vx*p.drag*dt; p.vy -= p.vy*p.drag*dt*0.6; }
      p.x += p.vx*dt; p.y += p.vy*dt;
      p.rot += p.vr*dt;
      if(p.kind==='leaf' && !p.vr) p.rot = Math.sin(p.t*9)*0.8;
    }
    /* textos */
    for(let i=this.texts.length-1;i>=0;i--){
      const t = this.texts[i];
      t.t += dt;
      if(t.t >= t.max){ this.texts.splice(i,1); continue; }
      t.vy += t.g*dt;
      t.y += t.vy*dt;
      t.x += Math.sin(t.t*7)*10*dt;
    }
    /* tremor */
    if(this.shakeT > 0) this.shakeT -= dt;
    /* ambiente */
    if(world) this.updateAmbient(dt, world);
  },

  updateAmbient(dt, world){
    this.ambientT -= dt;
    if(this.ambientT > 0) return;
    this.ambientT = rnd(0.12, 0.4);
    const b = world.biome, night = world.night;
    const vx = world.view;
    const rx = ()=>vx.x + Math.random()*vx.w;
    const ry = ()=>vx.y + Math.random()*vx.h;
    if(this.parts.length > 620) return;
    switch(b){
      case 'forest':
        if(night){ this.part({x:rx(), y:ry(), vx:rnd(-8,8), vy:rnd(-6,6), color:'#d8f880', size:1.6, max:rnd(1.5,3), kind:'firefly', comp:'lighter'}); }
        else if(Math.random()<0.7) this.part({x:rx(), y:vx.y-4, vx:rnd(-14,14), vy:rnd(18,34), color:pick(['#57a84a','#7ec850','#c8e060']), size:2, max:rnd(2,4), kind:'leaf', vr:rnd(-4,4)});
        break;
      case 'darkforest':
        this.part({x:rx(), y:ry(), vx:rnd(-6,6), vy:rnd(-10,10), color:night?'#b0a0e8':'#8878b8', size:1.6, max:rnd(1.5,3), kind:'firefly', comp:'lighter'});
        if(Math.random()<0.4) this.part({x:rx(), y:vx.y-4, vx:rnd(-10,10), vy:rnd(14,26), color:'#4e7a5c', size:2, max:3, kind:'leaf', vr:rnd(-3,3)});
        break;
      case 'volcano':
        this.part({x:rx(), y:vx.y+vx.h+4, vx:rnd(-8,8), vy:rnd(-40,-16), color:pick(['#ff9a30','#ffd040','#ff5a20']), size:rnd(1.5,2.5), max:rnd(1,2.2), kind:'px', comp:'lighter'});
        break;
      case 'beach':
        if(Math.random()<0.5) this.part({x:rx(), y:ry(), vx:rnd(-4,4), vy:rnd(-4,-1), color:'#d8f0ff', size:1.4, max:rnd(0.6,1.4), kind:'px', comp:'lighter'});
        break;
      case 'desert':
        this.part({x:vx.x-4, y:ry(), vx:rnd(30,70), vy:rnd(-3,3), color:'#e8d0a0', size:1.4, max:rnd(1,2), kind:'px'});
        break;
      case 'cave':
        this.part({x:rx(), y:ry(), vx:rnd(-4,4), vy:rnd(-8,-2), color:'#9a94ac', size:1.2, max:rnd(1.5,3), kind:'px'});
        break;
      case 'lake':
        this.part({x:rx(), y:vx.y+vx.h-6, vx:rnd(-6,6), vy:rnd(-8,-3), color:'#bfe0f0', size:rnd(3,5), max:rnd(1,2), kind:'smoke'});
        break;
      case 'town':
        if(!night && Math.random()<0.6) this.part({x:rx(), y:vx.y-4, vx:rnd(-12,12), vy:rnd(16,28), color:pick(['#f078b0','#e04848','#fff']), size:2, max:3, kind:'leaf', vr:rnd(-4,4)});
        break;
      case 'mountain':
        if(Math.random()<0.4) this.part({x:rx(), y:ry(), vx:rnd(-14,14), vy:rnd(-6,6), color:'#e8f0f8', size:1.4, max:rnd(0.8,1.6), kind:'px'});
        break;
    }
  },

  /* ---------------- Renderização (mundo) ---------------- */
  render(ctx){
    for(const p of this.parts){
      const lifeK = 1 - (p.t/p.max);
      ctx.save();
      try{
        ctx.globalCompositeOperation = p.comp;
        ctx.globalAlpha = Math.max(0, lifeK);
        ctx.fillStyle = p.color;
        switch(p.kind){
        case 'px':      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size); break;
        case 'circle': {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size*lifeK+0.5, 0, Math.PI*2); ctx.fill(); break;
        }
        case 'smoke': {
          ctx.globalAlpha = lifeK*0.5;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size*(1+p.t*2), 0, Math.PI*2); ctx.fill(); break;
        }
        case 'leaf': {
          ctx.translate(p.x, p.y); ctx.rotate(p.rot||0);
          ctx.fillRect(-p.size/2, -1, p.size, 2);
          ctx.fillRect(-1, -p.size/2, 2, p.size);
          break;
        }
        case 'star': {
          ctx.translate(p.x, p.y); ctx.rotate(p.rot||0);
          const s = p.size*lifeK+0.6;
          ctx.beginPath();
          ctx.moveTo(0,-s*2); ctx.lineTo(s*0.6,-s*0.6); ctx.lineTo(s*2,0);
          ctx.lineTo(s*0.6,s*0.6); ctx.lineTo(0,s*2); ctx.lineTo(-s*0.6,s*0.6);
          ctx.lineTo(-s*2,0); ctx.lineTo(-s*0.6,-s*0.6); ctx.closePath(); ctx.fill();
          break;
        }
        case 'conf': {
          ctx.translate(p.x, p.y); ctx.rotate(p.rot||0);
          ctx.fillRect(-p.size/2, -p.size/2, p.size, p.size*0.7);
          break;
        }
        case 'spark': {
          ctx.strokeStyle = p.color; ctx.lineWidth = p.size;
          ctx.beginPath(); ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx*0.05, p.y - p.vy*0.05); ctx.stroke();
          break;
        }
        case 'ring': {
          ctx.strokeStyle = p.color; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size + (1-lifeK)*26, 0, Math.PI*2); ctx.stroke();
          break;
        }
        case 'chunk': {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot||0);
          ctx.fillRect(-p.size/2, -p.size/2, p.size, p.size);
          ctx.fillStyle = 'rgba(0,0,0,.3)';
          ctx.fillRect(-p.size/2, p.size/2-1, p.size, 1);
          ctx.restore();
          break;
        }
        case 'shard': {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy,p.vx));
          ctx.fillRect(-p.size*1.6, -1, p.size*3.2, 2);
          ctx.restore();
          break;
        }
        case 'drop': {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size*0.8, 0, Math.PI*2); ctx.fill();
          break;
        }
        case 'bubble': {
          ctx.globalAlpha = lifeK*0.8;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI*2); ctx.fill();
          ctx.globalAlpha = lifeK;
          ctx.beginPath(); ctx.arc(p.x-1, p.y-1, p.size*0.4, 0, Math.PI*2); ctx.fill();
          break;
        }
        case 'orb': {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size*lifeK+1, 0, Math.PI*2); ctx.fill();
          break;
        }
        case 'flame': {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size*lifeK+0.8, 0, Math.PI*2); ctx.fill();
          break;
        }
        case 'wind': {
          ctx.strokeStyle = p.color; ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4*lifeK+1, p.rot||0, (p.rot||0)+2); ctx.stroke();
          break;
        }
        case 'firefly': {
          const blink = 0.5 + 0.5*Math.sin(p.t*10);
          ctx.globalAlpha = lifeK * blink;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size+1, 0, Math.PI*2); ctx.fill();
          break;
        }
        default: ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        }
      }finally{
        ctx.restore();
      }
    }
    /* raios elétricos */
    for(const b of this.bolts){
      const k = 1 - b.t/b.max;
      ctx.save();
      try{
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = k;
        ctx.strokeStyle = b.color; ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(b.pts[0].x, b.pts[0].y);
        for(let i=1;i<b.pts.length;i++) ctx.lineTo(b.pts[i].x, b.pts[i].y);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
        ctx.stroke();
      }finally{
        ctx.restore();
      }
    }
  },

  renderTexts(ctx){
    ctx.save();
    try{
      ctx.textAlign = 'center';
      for(const t of this.texts){
      const lifeK = 1 - t.t/t.max;
      const pop = t.t < 0.12 ? (0.6 + t.t/0.12*0.5) : 1;
      const size = Math.round((t.big ? 15 : 10) * pop);
      ctx.globalAlpha = Math.min(1, lifeK*2);
      ctx.font = `bold ${size}px "VT323", monospace`;
      const txt = t.text;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10,5,20,.9)';
      const colors = {
        dmg:'#ffd76a', crit:'#ff5a4a', heal:'#7ee88a', gold:'#f2c14e',
        xp:'#5ad0e0', info:'#ffffff', warn:'#ffab5e', capture:'#d98aff'
      };
      const col = colors[t.kind] || '#ffffff';
      ctx.strokeText(txt, t.x, t.y);
      ctx.fillStyle = col;
      ctx.fillText(txt, t.x, t.y);
      if(t.kind === 'crit'){
        ctx.font = `bold ${Math.round(size*0.7)}px "VT323", monospace`;
        ctx.strokeText('CRIT!', t.x, t.y - size - 2);
        ctx.fillText('CRIT!', t.x, t.y - size - 2);
      }
      }
    }finally{
      ctx.restore();
    }
  }
};

window.PFX = PFX;
})();
