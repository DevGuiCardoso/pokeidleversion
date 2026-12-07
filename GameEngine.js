/* ============================================================
   POKÉ-IDLE RPG — GAME ENGINE
   Loop 60fps, mundo procedural por bioma, IA de movimentação,
   combate por turnos com efetividade de tipos, captura animada,
   evolução, automações (auto-hunt / auto-capture VIP / auto-poção),
   VIP, itens especiais, eventos globais, ciclo dia/noite e modo demo (tela de login)
   ============================================================ */
(function(){
'use strict';

const TILE = 16;
const AREA_W = 30, AREA_H = 22;            // área em tiles
const APW = AREA_W*TILE, APH = AREA_H*TILE; // área em pixels
const DAY_LEN = 240;                        // segundos por ciclo dia/noite
const FAINT_TTL = 22;                       // tempo no chão para capturar

const clamp = (v,a,b)=>v<a?a:(v>b?b:v);
const lerp = (a,b,t)=>a+(b-a)*t;
const dist = (ax,ay,bx,by)=>Math.hypot(ax-bx,ay-by);
const rand = (a,b)=>a+Math.random()*(b-a);
const randi = (a,b)=>Math.floor(rand(a,b+1));
const choice = arr => arr[(Math.random()*arr.length)|0];
function hash2(x,y,s){
  let h = (x*374761393 + y*668265263 + s*974711)|0;
  h = Math.imul(h ^ (h>>>13), 1274126177);
  h ^= h>>>16;
  return h>>>0;
}
function norm2(dx,dy){ const l = Math.hypot(dx,dy)||1; return {x:dx/l, y:dy/l}; }

class GameEngine{
  constructor(){
    this.canvas = null; this.dctx = null;
    this.buf = null; this.bctx = null;
    this.lcv = null; this.lctx = null;
    this.view = {w:320, h:240, zoom:3};
    this.cam = {x:0, y:0};
    this.running = false;
    this.demo = false;
    this.state = 'roam';     // roam | encounter | battle | capture | evolve | center
    this.last = 0;
    this.timeSec = 0;
    this.dayT = 0.15;
    this.logs = [];
    this._tileCache = new Map();
    this._saveTimer = 0;
    this._frame = 0;

    this.trainer = {x:200, y:170, dir:'down', flip:false, moving:false,
                    animT:0, wanderT:1, target:null, throwT:0};
    this.follow = {x:200, y:190};
    this.wild = null;
    this.fainted = [];
    this.capt = null;
    this.evolve = null;
    this.lungeT = 0; this.lungeWho = null;
    this.activeCds = {};
    this.activeAtkT = 1;
    this.spawnT = 2;
    this.potionCd = 0;
    this.fade = null;
    this.lavaGlows = [];
    this._saveDeb = null;

    /* placeholders sobrescritos pelo boot() */
    this.player = null; this.inv = null; this.settings = null; this.area = null;
    this.areaSeed = 1;
    this.globalEvents = {};
    this.globalModifiers = {xp:0, loot:0, catch:0, shiny:0};
  }

  /* ================= BOOT / CICLO DE VIDA ================= */
  boot(canvas, save, opts){
    opts = opts || {};
    this.demo = !!opts.demo;
    this.canvas = canvas;
    this.dctx = canvas.getContext('2d');
    this.dctx.imageSmoothingEnabled = false;
    this.fadeEl = opts.fadeEl || null;
    this.areaTagEl = opts.areaTagEl || null;
    this.logHook = opts.logHook || null;
    this.toastHook = opts.toastHook || null;
    this.saveHook = opts.saveHook || null;

    /* ---- estado do jogador ---- */
    this.player = {
      name:save.name, level:save.level, xp:save.xp, gold:save.gold,
      diamonds:Number.isFinite(save.diamonds) ? Math.max(0, Math.floor(save.diamonds)) : 0,
      vipUntil:Number.isFinite(save.vipUntil) ? Math.max(0, save.vipUntil) : 0,
      hotChocolateUntil:Number.isFinite(save.hotChocolateUntil) ? Math.max(0, save.hotChocolateUntil) : 0,
      team:save.team, box:save.box||[], activeUid:save.activeUid,
      dex:save.dex||{seen:{},caught:{}}, ach:save.ach||{}, stats:save.stats,
      cosmetics:{...(save.cosmetics||{})},
      equippedCosmetic:save.equippedCosmetic || null,
      rmtOrders:Array.isArray(save.rmtOrders) ? save.rmtOrders.slice(0,50) : []
    };
    this.inv = Object.assign({
      pokeball:20, greatball:5, ultraball:2, masterball:0,
      night_ball:0, garden_ball:0, potion:5, superpotion:2,
      rare_candy:0, hot_chocolate:0
    }, save.inv || {});
    this.settings = Object.assign({
      mute:false, daylight:'auto', shake:true, floats:true,
      autoHunt:true, autoCapture:false, ballChoice:'pokeball',
      autoBallChoice:'pokeball', shinyOnly:false,
      autoPotion:true, potionPct:35
    }, save.settings || {});
    /* demo (tela de login) roda sempre silenciosa */
    if(this.demo) Sfx.setMuted(true);
    else Sfx.setMuted(!!this.settings.mute);

    /* ---- área ---- */
    this.setArea(save.area || 'rota_1', true);

    /* ---- posicionamento ---- */
    const spot = this.findSafeSpot(APW/2, APH/2);
    this.trainer.x = spot.x; this.trainer.y = spot.y;
    this.trainer.target = null;
    this.follow.x = spot.x; this.follow.y = spot.y+14;
    this.spawnT = 1.2;

    this.resize();
    window.addEventListener('resize', ()=>this.resize());
    canvas.addEventListener('pointerdown', (e)=>this.onCanvasClick(e));

    /* pré-carga dos sprites da área e da equipe */
    this.preloadArea();
    for(const m of this.player.team) SpriteGen.requestMon(m.sp, m.shiny);

    this.running = true;
    this.last = performance.now();
    requestAnimationFrame((ts)=>this.loop(ts));
    if(!this.demo) this.log(`Bem-vindo, <b>${this.player.name}</b>! A caça começa.`, 'info');
  }

  stop(){ this.running = false; }

  resize(){
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(200, rect.width), cssH = Math.max(160, rect.height);
    this.view.zoom = cssW >= 980 ? 3 : 2;
    this.view.w = Math.ceil(cssW / this.view.zoom);
    this.view.h = Math.ceil(cssH / this.view.zoom);
    this.canvas.width = this.view.w * this.view.zoom;
    this.canvas.height = this.view.h * this.view.zoom;
    this.dctx.imageSmoothingEnabled = false;
    this.buf = SpriteGen.makeCanvas(this.view.w, this.view.h);
    this.bctx = SpriteGen.ctx2d(this.buf);
    this.lcv = SpriteGen.makeCanvas(this.view.w, this.view.h);
    this.lctx = SpriteGen.ctx2d(this.lcv);
  }

  /* ================= ÁREA / MUNDO ================= */
  setArea(areaId, silent){
    const area = PokeDB.areaById(areaId);
    this.area = area;
    this.areaSeed = SpriteGen.hashStr(area.id) % 100000;
    this._tileCache.clear();
    this.wild = null; this.fainted = []; this.capt = null; this.evolve = null;
    this.state = 'roam';
    PFX.clear();
    if(this.areaTagEl) this.areaTagEl.textContent = '📍 ' + area.name;
    if(!silent){
      this.log(`Você chegou em <b>${area.name}</b>.`, 'info');
      this.save();
    }
  }

  travelToArea(areaId){
    const area = PokeDB.areaById(areaId);
    if(area.req > this.player.level){
      this.log(`${area.name} requer nível de conta <b>${area.req}</b>!`, 'warn');
      Sfx.play('deny');
      return false;
    }
    if(this.area.id === areaId){ this.log('Você já está aqui.', 'info'); return false; }
    this.startFade(()=>{
      this.setArea(areaId);
      const spot = this.findSafeSpot(APW/2, APH/2);
      this.trainer.x = spot.x; this.trainer.y = spot.y;
      this.trainer.target = null; this.trainer.wanderT = 0.5;
      this.follow.x = spot.x; this.follow.y = spot.y+14;
      this.spawnT = 1.4;
      this.preloadArea();
      PFX.burst(spot.x, spot.y-10, {colors:['#ffffff','#ffe08a'], n:10, spd:60, max:0.4});
    });
    return true;
  }

  goCenter(){
    const town = PokeDB.townOfRegion(this.area.region);
    this.startFade(()=>{
      this.setArea(town.id);
      const spot = this.findSafeSpot(15.5*TILE, 9.5*TILE + 30);
      this.trainer.x = spot.x; this.trainer.y = spot.y;
      this.trainer.target = null;
      this.follow.x = spot.x; this.follow.y = spot.y+14;
      /* cura total da equipe */
      for(const m of this.player.team){
        m.hp = PokeDB.monStats(m).maxHp;
      }
      this.log('⛪ Centro Pokémon: equipe totalmente <b>curada</b>!', 'heal');
      Sfx.play('heal');
      PFX.confetti(this.trainer.x, this.trainer.y-20);
      this.save();
    });
  }

  /* Fugir da batalha / encontro atual */
  flee(){
    if(this.state !== 'battle' && this.state !== 'encounter') return;
    if(this.wild) PFX.smokePuff(this.wild.x, this.wild.y-8, 8);
    this.log('Você fugiu da batalha!', 'info');
    Sfx.play('flee');
    this.wild = null;
    this.state = 'roam';
    this.spawnT = rand(2.5, 5);
    this.save();
  }

  /* Altera uma configuração em tempo real */
  setSetting(key, value){
    if(!this.settings) return false;
    if(key === 'autoCapture' && value && !this.hasVip()) return false;
    this.settings[key] = value;
    if(key === 'mute') Sfx.setMuted(!!value);
    if(key === 'floats') PFX.textsEnabled = !!value;
    this.save();
    return true;
  }

  /* ================= VIP E EVENTOS GLOBAIS ================= */
  hasVip(now){
    now = Number.isFinite(now) ? now : Date.now();
    return this.player && this.player.vipUntil > now;
  }
  vipRemainingMs(now){
    if(!this.player) return 0;
    now = Number.isFinite(now) ? now : Date.now();
    return Math.max(0, this.player.vipUntil - now);
  }

  /* Recebe os eventos globais já filtrados pela camada de UI/persistência. */
  setGlobalEvents(events){
    const active = events && events.active ? events.active : {};
    const now = Date.now();
    const clean = {};
    const modifiers = {xp:0, loot:0, catch:0, shiny:0};
    for(const type of Object.keys(PokeDB.EVENT_TYPES)){
      const event = active[type];
      if(!event) continue;
      const percent = Number(event.percent);
      if(!Number.isFinite(percent) || percent <= 0) continue;
      if(event.endsAt && Number(event.endsAt) <= now) continue;
      clean[type] = {
        type, percent,
        startedAt:Number(event.startedAt) || now,
        endsAt:Number(event.endsAt) || 0
      };
      modifiers[type] = percent;
    }
    this.globalEvents = clean;
    this.globalModifiers = modifiers;
    return clean;
  }
  eventMultiplier(type){
    return 1 + (this.globalModifiers[type] || 0) / 100;
  }

  /* Noite real do ciclo atual. O entardecer ainda usa a efficacy diurna. */
  isNight(){
    const mode = this.settings ? this.settings.daylight : 'auto';
    if(mode === 'night') return true;
    if(mode === 'day' || mode === 'dusk') return false;
    const t = this.dayT;
    return t >= 0.5 && t < 0.86;
  }

  hotChocolateRemainingMs(now){
    if(!this.player) return 0;
    now = Number.isFinite(now) ? now : Date.now();
    return Math.max(0, (this.player.hotChocolateUntil || 0) - now);
  }

  /* Hot Chocolate = +300% (multiplicador x4),somado ao evento global de shiny. */
  shinyMultiplier(){
    let multiplier = this.eventMultiplier('shiny');
    if(this.hotChocolateRemainingMs() > 0) multiplier *= 4;
    return multiplier;
  }

  startFade(mid){
    if(this.fade) return;
    this.fade = {t:0, phase:0, mid};
    if(this.fadeEl) this.fadeEl.classList.add('on');
  }
  updateFade(dt){
    if(!this.fade) return;
    const f = this.fade;
    f.t += dt;
    if(f.phase===0 && f.t >= 0.3){
      f.phase = 1;
      if(f.mid) f.mid();
    }else if(f.phase===1 && f.t >= 0.75){
      this.fade = null;
      if(this.fadeEl) this.fadeEl.classList.remove('on');
    }
  }

  preloadArea(){
    for(const s of this.area.spawns) SpriteGen.requestMon(s.sp, false);
  }

  /* ---- informações de tile (com cache determinístico) ---- */
  tileInfo(tx, ty){
    const key = ty*100+tx;
    let info = this._tileCache.get(key);
    if(info) return info;
    const biome = this.area.biome;
    const h  = hash2(tx, ty, this.areaSeed);
    const h2 = hash2(tx*3+7, ty*5+11, this.areaSeed+99);
    const h3 = hash2(tx+91, ty+37, this.areaSeed+555);
    const border = tx<=0 || ty<=0 || tx>=AREA_W-1 || ty>=AREA_H-1;

    let base='grass', water=false, lava=false, decor=null, blocked=false;
    if(biome==='beach'||biome==='desert') base='sand';
    else if(biome==='cave') base='cavefloor';

    if(biome==='beach' && tx>=25) water = true;
    if(biome==='lake'){ const dx=tx-15, dy=(ty-11)*1.25; if(dx*dx+dy*dy < 13) water = true; }
    if(biome==='volcano'){
      const d1 = (tx-8)*(tx-8)+(ty-9)*(ty-9), d2 = (tx-22)*(tx-22)+(ty-15)*(ty-15);
      if(d1 < 3 || d2 < 2.4) lava = true;
    }

    if(biome==='cave' && border){ base='cavefloor'; decor={kind:'cavewall'}; blocked=true; }
    else if(border){
      decor = (biome==='forest'||biome==='darkforest'||biome==='town'||biome==='lake')
        ? {kind:'tree'} : {kind:'rock'};
      blocked = true;
    }
    else if(water || lava){ blocked = true; }
    else if(biome==='town' && tx>=13 && tx<=16 && ty>=6 && ty<=8){
      /* desenha o prédio UMA vez, no tile âncora (canto inferior esquerdo) */
      decor = {kind:'building', anchor:(tx===13 && ty===8)}; blocked=true;
    }
    else{
      /* mato alto em manchas (onde os selvagens aparecem) */
      const patch = hash2(tx>>2, ty>>2, this.areaSeed+777) % 5 === 0;
      if((biome==='forest'||biome==='darkforest') && patch && h2%10 < 8){
        decor = {kind:'tallgrass', v:h3&1};
      }
      else if((biome==='forest' && h2%19===0) ||
              (biome==='darkforest' && h2%15===0) ||
              (biome==='mountain' && h2%21===0) ||
              (biome==='town' && h2%29===0) ||
              (biome==='lake' && h2%17===0)){
        decor = {kind:'tree'}; blocked = true;
      }
      else if(((biome==='volcano'||biome==='cave') && h2%11===0) ||
              ((biome==='mountain'||biome==='desert'||biome==='beach') && h2%29===0)){
        decor = {kind:'rock'}; blocked = true;
      }
      else if(biome==='desert' && h2%23===0){ decor={kind:'cactus'}; blocked=true; }
      else if((biome==='forest'||biome==='town'||biome==='lake'||biome==='mountain') && h2%13===7){
        decor = {kind:'flower', v:h3&1};
      }
    }
    info = {base, variant:h&3, water, lava, decor, blocked};
    this._tileCache.set(key, info);
    return info;
  }

  passable(px, py){
    if(px < TILE || py < TILE || px >= APW-TILE || py >= APH-TILE) return false;
    const t = this.tileInfo((px/TILE)|0, (py/TILE)|0);
    return !t.blocked;
  }
  findSafeSpot(cx, cy){
    for(let r=0; r<300; r+=8){
      for(let a=0; a<8; a++){
        const ang = a*Math.PI/4 + r*0.1;
        const x = clamp(cx + Math.cos(ang)*r, TILE*2, APW-TILE*2);
        const y = clamp(cy + Math.sin(ang)*r, TILE*2, APH-TILE*2);
        if(this.passable(x, y)) return {x, y};
      }
    }
    return {x:APW/2, y:APH/2};
  }

  /* ================= LOOP ================= */
  loop(ts){
    if(!this.running) return;
    const dt = Math.min(0.05, (ts - this.last)/1000);
    this.last = ts;
    this.timeSec += dt;
    this.dayT = (this.dayT + dt/DAY_LEN) % 1;
    this._frame++;
    try{
      this.update(dt);
      this.render();
    }catch(err){
      console.error('[GameEngine]', err);
    }
    requestAnimationFrame((t)=>this.loop(t));
  }

  update(dt){
    this.updateFade(dt);
    PFX.update(dt, {
      biome: this.area.biome,
      night: this.darkness().a > 0.3,
      view: {x:this.cam.x, y:this.cam.y, w:this.view.w, h:this.view.h}
    });
    this.potionCd -= dt;
    if(this.lungeT > 0) this.lungeT -= dt;

    if(this.state === 'capture'){ this.updateCapture(dt); }
    if(this.state === 'evolve' && this.evolve){ this.updateEvolve(dt); }
    if(this.state === 'center'){
      this.centerT -= dt;
      if(this.centerT <= 0) this.goCenter();
    }

    this.updateTrainer(dt);
    this.updateFollow(dt);
    if(this.state === 'roam') this.updateSpawning(dt);
    if(this.state === 'battle') this.updateBattle(dt);
    if(this.state === 'encounter') this.updateEncounter(dt);
    this.updateFainted(dt);
    this.updateAutos(dt);
    this.updateCamera(dt);
  }

  /* ================= TREINADOR / MOVIMENTAÇÃO ================= */
  updateTrainer(dt){
    const t = this.trainer;
    t.animT += dt;
    if(t.throwT > 0) t.throwT -= dt;

    /* alvo atual */
    let target = null, stopDist = 2;
    if(this.state === 'encounter' && this.wild){
      const d = norm2(t.x - this.wild.x, t.y - this.wild.y);
      target = {x: this.wild.x + d.x*30, y: this.wild.y + d.y*30};
      stopDist = 4;
    }
    else if(this.state === 'goCapture' && this._capTarget){
      const f = this.fainted.find(f=>f.uid===this._capTarget);
      target = f ? {x:f.x, y:f.y} : null;
      stopDist = 26;
      if(!f){ this.state='roam'; this._capTarget=null; }
    }
    else if(this.state === 'roam'){
      if(t.target){ target = t.target; }
      else{
        t.wanderT -= dt;
        if(t.wanderT <= 0){
          t.wanderT = rand(1.6, 3.6);
          const ang = rand(0, Math.PI*2), r = rand(24, 90);
          const x = clamp(t.x + Math.cos(ang)*r, TILE*2, APW-TILE*2);
          const y = clamp(t.y + Math.sin(ang)*r, TILE*2, APH-TILE*2);
          if(this.passable(x, y)) t.target = {x, y};
        }
      }
    }

    /* movimento com colisão simples */
    t.moving = false;
    if(target){
      const dx = target.x - t.x, dy = target.y - t.y;
      const d = Math.hypot(dx, dy);
      if(d > stopDist){
        const sp = 58*dt;
        const nx = dx/d, ny = dy/d;
        if(Math.abs(nx) > Math.abs(ny)){ t.dir='side'; t.flip = nx<0; }
        else t.dir = ny<0 ? 'up' : 'down';
        const ox = t.x, oy = t.y;
        if(this.passable(t.x + nx*sp, t.y)) t.x += nx*sp;
        if(this.passable(t.x, t.y + ny*sp)) t.y += ny*sp;
        if(Math.abs(t.x-ox)<0.01 && Math.abs(t.y-oy)<0.01){ t.target = null; }
        t.moving = true;
      }else{
        t.target = null;
        /* chegou */
        if(this.state === 'encounter' && this.wild) this.engageWild();
        else if(this.state === 'goCapture' && this._capTarget){
          const f = this.fainted.find(f=>f.uid===this._capTarget);
          const ballKey = this._pendingBall || this.settings.ballChoice;
          this._capTarget = null; this._pendingBall = null;
          if(f){
            if(this.hasBall(ballKey) || true){ /* bola já consumida no início da caminhada */
              this.beginCapture(ballKey, f, 'fainted');
            }
          }
        }
      }
    }
  }

  updateFollow(dt){
    const t = this.trainer, f = this.follow;
    let tx, ty;
    if(this.wild && (this.state==='battle' || this.state==='capture')){
      const d = norm2(this.wild.x - t.x, this.wild.y - t.y);
      tx = t.x + d.x*24; ty = t.y + d.y*24;
    }else{
      tx = t.x; ty = t.y + 13;
    }
    const k = Math.min(1, dt*6);
    f.x += (tx - f.x)*k;
    f.y += (ty - f.y)*k;
  }

  updateCamera(dt){
    const cx = (this.view.w >= APW) ? (APW-this.view.w)/2 : clamp(this.trainer.x - this.view.w/2, 0, APW-this.view.w);
    const cy = (this.view.h >= APH) ? (APH-this.view.h)/2 : clamp(this.trainer.y - this.view.h/2, 0, APH-this.view.h);
    this.cam.x = lerp(this.cam.x, cx, Math.min(1, dt*8));
    this.cam.y = lerp(this.cam.y, cy, Math.min(1, dt*8));
  }

  onCanvasClick(e){
    const rect = this.canvas.getBoundingClientRect();
    const wx = (e.clientX - rect.left)/rect.width * this.view.w + this.cam.x;
    const wy = (e.clientY - rect.top)/rect.height * this.view.h + this.cam.y;
    if(this.demo) return;
    if(this.state === 'roam'){
      /* clicou num corpo desmaiado? */
      for(const f of this.fainted){
        if(dist(wx, wy, f.x, f.y-6) < 18 && this.hasBall(this.settings.ballChoice)){
          this.state = 'goCapture'; this._capTarget = f.uid; this.trainer.target = null;
          return;
        }
      }
      /* clicou perto de um selvagem? */
      if(this.wild && dist(wx, wy, this.wild.x, this.wild.y) < 30){
        this.state = 'encounter';
        this.trainer.target = null;
        return;
      }
      const x = clamp(wx, TILE*2, APW-TILE*2);
      const y = clamp(wy, TILE*2, APH-TILE*2);
      if(this.passable(x, y)) this.trainer.target = {x, y};
    }
  }

  /* ================= SPAWN DE SELVAGENS ================= */
  updateSpawning(dt){
    if(this.wild) return;
    if(this.settings.autoHunt || this._forceSearch){
      this._forceSearch = false;
      this.spawnT -= dt;
      if(this.spawnT <= 0){ this.spawnWild(); }
    }
  }

  searchNow(){
    if(this.state !== 'roam' || this.wild) return;
    this._forceSearch = true;
    this.spawnT = Math.min(this.spawnT, 0.6);
    Sfx.play('click');
  }

  spawnWild(){
    if(!this.area.spawns.length) return;
    const roll = PokeDB.weightedPick(this.area.spawns);
    const key = roll.sp;
    const lvl = randi(roll.min, roll.max);
    const shiny = Math.random() < (0.004 * this.shinyMultiplier());
    const spc = PokeDB.sp(key);
    if(!spc) return;

    /* posição: prefere mato alto */
    let pos = null;
    for(let pass=0; pass<2 && !pos; pass++){
      for(let i=0; i<14; i++){
        const ang = rand(0, Math.PI*2);
        const r = rand(55, 115);
        const x = clamp(this.trainer.x + Math.cos(ang)*r, TILE*2, APW-TILE*2);
        const y = clamp(this.trainer.y + Math.sin(ang)*r, TILE*2, APH-TILE*2);
        if(!this.passable(x, y)) continue;
        if(dist(x, y, this.trainer.x, this.trainer.y) < 40) continue;
        const t = this.tileInfo((x/TILE)|0, (y/TILE)|0);
        if(pass===0 && (!t.decor || t.decor.kind!=='tallgrass')) continue;
        pos = {x, y}; break;
      }
    }
    if(!pos) return;

    SpriteGen.requestMon(key, shiny);
    if(shiny) SpriteGen.requestMon(key, true);

    const stats = PokeDB.monStats({sp:key, lvl});
    this.wild = {
      key, shiny, lvl, name:spc.name,
      hp:stats.maxHp, maxHp:stats.maxHp,
      atk:stats.atk, def:stats.def, spd:stats.spd,
      moves: PokeDB.movesFor(spc),
      cds:{}, x:pos.x, y:pos.y, flashT:0, age:0, engaged:false,
      bobPh: rand(0, 6)
    };
    this.player.dex.seen[key] = 1;
    this.state = 'encounter';
    this.trainer.target = null;

    /* mato mexendo + folhas */
    Sfx.play('rustle');
    PFX.burst(pos.x, pos.y, {colors:['#57a84a','#3f8a3a','#7ec850'], n:10, spd:55, g:160, max:0.55});
    PFX.smokePuff(pos.x, pos.y-4, 4, '#cfe8c0');
  }

  updateEncounter(dt){
    if(!this.wild) return;
    this.wild.age += dt;
    if(this.wild.age > 25 && !this.wild.engaged){
      PFX.smokePuff(this.wild.x, this.wild.y-6, 6);
      this.wild = null;
      this.state = 'roam';
      this.spawnT = rand(2, 4);
      return;
    }
    if(dist(this.trainer.x, this.trainer.y, this.wild.x, this.wild.y) <= 34) this.engageWild();
  }

  engageWild(){
    if(!this.wild || this.wild.engaged) return;
    this.wild.engaged = true;
    this.state = 'battle';
    this.battleT = 0;
    this.activeAtkT = 0.7;
    this.activeCds = {};
    this.wild.cds = {};
    this.wild.atkT = rand(0.9, 1.5);
    const w = this.wild;
    this.log(`Um <b>${w.name}</b> selvagem (Nv ${w.lvl}) apareceu!`, 'info');
    Sfx.play('encounter');
    Sfx.play('cry', {pitch: 260 + (PokeDB.sp(w.key).dex % 40)*14});
    if(w.shiny){
      Sfx.play('shiny');
      this.log(`✨ É um <b>SHINY</b>! Que sorte!`, 'capture');
      PFX.confetti(w.x, w.y-20);
    }
    /* XP de avistamento? Não — só log. */
  }

  /* ================= COMBATE ================= */
  updateBattle(dt){
    if(!this.wild) return;
    this.battleT += dt;
    const act = this.activeMon();
    if(!act) return;
    const aStats = PokeDB.monStats(act);

    /* cooldowns */
    for(const k in this.activeCds) this.activeCds[k] -= dt;
    for(const k in this.wild.cds) this.wild.cds[k] -= dt;
    this.activeAtkT -= dt;
    this.wild.atkT -= dt;
    if(this.wild.flashT > 0) this.wild.flashT -= dt;

    /* ataque do jogador */
    if(this.activeAtkT <= 0){
      const actFighter = {sp:act.sp, lvl:act.lvl, moves: PokeDB.movesFor(PokeDB.sp(act.sp))};
      const mv = this.pickMove(actFighter, aStats, this.activeCds, this.wild);
      if(mv){
        this.activeCds[mv.key] = this.moveCd(mv.move);
        this.activeAtkT = 0.35;
        this.performAttack('active', act, aStats, mv, this.wild);
      }else{
        this.activeAtkT = 0.2;
      }
    }
    /* ataque do selvagem */
    if(this.wild.atkT <= 0 && this.wild.hp > 0){
      const wStats = {atk:this.wild.atk, def:this.wild.def};
      const mv = this.pickMove(this.wild, wStats, this.wild.cds, {sp:act.sp, lvl:act.lvl});
      if(mv){
        this.wild.cds[mv.key] = this.moveCd(mv.move);
        this.wild.atkT = rand(1.2, 2.0);
        this.performAttack('wild', this.wild, wStats, mv, {sp:act.sp, name:PokeDB.sp(act.sp).name, hp:act.hp, lvl:act.lvl, _isMon:true});
      }else{
        this.wild.atkT = 0.3;
      }
    }
  }

  moveCd(move){
    if(move.pow <= 45) return 1.05;
    if(move.pow <= 70) return 1.9;
    return 3.1;
  }

  /* IA: escolhe o golpe pronto com maior dano esperado (com um pouco de aleatório) */
  pickMove(fighter, stats, cds, target){
    const spc = PokeDB.sp(fighter.sp);
    const targetSpc = PokeDB.sp(target.sp || target.key);
    if(!spc || !targetSpc) return null;
    let best = null, bestScore = -1;
    for(const key of (fighter.moves || [])){
      const move = PokeDB.MOVES[key];
      if(!move) continue;
      if((cds[key]||0) > 0) continue;
      const stab = spc.types.includes(move.t) ? 1.5 : 1;
      const eff = PokeDB.typeEffect(move.t, targetSpc.types);
      const exp = ((2*fighter.lvl/5+2) * move.pow * (stats.atk||10) / 40) * stab * eff;
      const score = exp * rand(0.85, 1.15);
      if(score > bestScore){ bestScore = score; best = {key, move}; }
    }
    return best;
  }

  performAttack(who, attacker, stats, mv, defender){
    const move = mv.move;
    const from = who==='active' ? {x:this.follow.x, y:this.follow.y} : {x:this.wild.x, y:this.wild.y};
    const to   = who==='active' ? {x:this.wild.x, y:this.wild.y}   : {x:this.follow.x, y:this.follow.y};
    const atkName = who==='active' ? PokeDB.sp(attacker.sp).name : attacker.name;
    const defName = who==='active' ? this.wild.name : PokeDB.sp(defender.sp).name;

    const soundByType = {fire:'fire', water:'water', grass:'grass', electric:'electric',
      psychic:'psychic', ghost:'ghost', ice:'ice', rock:'rock', ground:'rock',
      steel:'ice', fighting:'hit', normal:'slash', flying:'slash', dragon:'fire',
      dark:'ghost', fairy:'psychic', poison:'ghost', bug:'grass'};
    Sfx.play(soundByType[move.t] || 'hit');

    /* dash físico */
    if(move.t==='normal' || move.t==='fighting' || move.t==='flying'){
      this.lungeT = 0.2; this.lungeWho = who;
    }

    PFX.typeAttack(move.t, from, to, ()=>{
      if(!this.running) return;
      if(who==='active' && !this.wild) return;   /* alvo sumiu */
      if(who==='wild' && this.state!=='battle') return;
      this.applyDamage(who, attacker, stats, move, defender, atkName, defName);
    });
  }

  applyDamage(who, attacker, stats, move, defender, atkName, defName){
    const spc = PokeDB.sp(who==='active' ? attacker.sp : attacker.key);
    const defSpc = PokeDB.sp(who==='active' ? this.wild.key : defender.sp);
    const defStats = who==='active'
      ? {def:this.wild.def}
      : {def:PokeDB.monStats(this.player.team.find(m=>m.uid===this.player.activeUid)||this.player.team[0]).def};

    const stab = spc.types.includes(move.t) ? 1.5 : 1;
    const eff = PokeDB.typeEffect(move.t, defSpc.types);
    const crit = Math.random() < 0.08;
    const rl = rand(0.85, 1.0);
    const wildFactor = who==='wild' ? 0.55 : 1.0;
    let dmg = (((2*attacker.lvl/5+2) * move.pow * stats.atk / (defStats.def*1.6)) / 50 + 2)
          * stab * eff * rl * (crit?1.5:1) * wildFactor;
    dmg = Math.max(1, Math.floor(dmg));

    let effTxt = '';
    if(eff >= 2) effTxt = ' Foi super efetivo!';
    else if(eff < 1 && eff > 0) effTxt = ' Não foi muito efetivo...';
    else if(eff === 0) effTxt = ' Não afetou!';

    if(who === 'active'){
      this.wild.hp -= dmg;
      this.wild.flashT = 0.13;
      PFX.floatText(this.wild.x + rand(-6,6), this.wild.y - 26, String(dmg), crit?'crit':'dmg', crit);
      if(crit){ PFX.shake(this.settings.shake?3.2:0); Sfx.play('crit'); }
      else if(dmg > 30 && this.settings.shake) PFX.shake(1.6);
      this.log(`<b>${atkName}</b> usou ${move.n}! ${dmg} de dano em <b>${defName}</b>.${effTxt}`, crit?'crit':'dmg');
      if(this.wild.hp <= 0) this.wildFaint();
    }else{
      const act = this.activeMon();
      if(!act) return;
      act.hp = Math.max(0, act.hp - dmg);
      PFX.floatText(this.follow.x + rand(-6,6), this.follow.y - 30, String(dmg), 'dmg');
      if(this.settings.shake) PFX.shake(1.2);
      this.log(`<b>${atkName}</b> usou ${move.n}! ${dmg} de dano em <b>${defName}</b>.${effTxt}`, 'dmg');
      if(act.hp <= 0) this.activeFaint(act);
    }
  }

  wildFaint(){
    const w = this.wild;
    Sfx.play('faint');
    PFX.smokePuff(w.x, w.y-8, 8);
    PFX.floatText(w.x, w.y-30, 'Desmaiado!', 'faint');
    this.log(`<b>${w.name}</b> selvagem desmaiou!`, 'faint');

    /* recompensas */
    const act = this.activeMon();
    if(act){
      const factor = clamp(1 - (act.lvl - w.lvl)*0.04, 0.2, 1.4);
      const xpMultiplier = this.eventMultiplier('xp');
      const xp = Math.round((8 + w.lvl*5) * factor * xpMultiplier);
      const accXp = Math.round((4 + w.lvl*3) * xpMultiplier);
      const gold = Math.round(3 + w.lvl*2.5 + rand(0,5));
      this.addMonXp(act, xp);
      this.addAccountXp(accXp);
      this.player.gold += gold;
      PFX.floatText(this.follow.x, this.follow.y-40, `+${xp} XP`, 'xp');
      PFX.floatText(this.trainer.x, this.trainer.y-34, `+${gold} ouro`, 'gold');
      Sfx.play('coin');
      this.log(`+${xp} XP de Pokémon, +${accXp} XP de treinador, +${gold} ouro.`, 'gold');
    }
    this.player.stats.kills++;
    this.handleDefeatLoot(w);

    /* corpo fica no chão pronto para captura */
    this.fainted.push({
      uid:'f'+Date.now().toString(36)+Math.floor(Math.random()*999),
      key:w.key, shiny:w.shiny, lvl:w.lvl, name:w.name,
      x:w.x, y:w.y, t:0, absorb:0, rot:(Math.random()<0.5?1:-1)*1.45
    });
    if(this.fainted.length > 4) this.fainted.shift();

    this.wild = null;
    this.state = 'roam';
    this.spawnT = rand(2.5, 5);
    this.checkAch();
    this.save();
  }

  /* Loot ao derrotar um Pokémon selvagem. Evento +Loot aumenta a chance. */
  handleDefeatLoot(wild){
    const table = PokeDB.LOOT_TABLE;
    if(!table || !wild) return null;
    const chance = clamp(table.dropChance * this.eventMultiplier('loot'), 0, 1);
    if(Math.random() >= chance) return null;
    const drop = PokeDB.weightedPick(table.items);
    const item = PokeDB.ITEMS[drop.key];
    if(!item) return null;
    this.inv[drop.key] = (this.inv[drop.key] || 0) + 1;
    this.log(`🎁 Loot: <b>${item.name}</b> encontrado!`, 'gold');
    PFX.floatText(this.follow.x, this.follow.y-48, `+1 ${item.name}`, 'gold');
    return {key:drop.key, name:item.name};
  }

  activeFaint(act){
    Sfx.play('faint');
    PFX.smokePuff(this.follow.x, this.follow.y-10, 10, '#8a8aa8');
    PFX.floatText(this.follow.x, this.follow.y-30, 'Desmaiado!', 'warn', true);
    const nm = PokeDB.sp(act.sp).name;
    this.log(`<b>${nm}</b> desmaiou! Voltando ao Centro Pokémon...`, 'warn');
    this.player.stats.kills += 0;
    this.state = 'center';
    this.centerT = 1.3;
    this.save();
  }

  /* ---- XP / níveis ---- */
  addMonXp(mon, amt){
    mon.xp += amt;
    while(mon.xp >= PokeDB.xpToNext(mon.lvl)){
      mon.xp -= PokeDB.xpToNext(mon.lvl);
      const oldMax = PokeDB.monStats(mon).maxHp;
      mon.lvl++;
      const newMax = PokeDB.monStats(mon).maxHp;
      mon.hp = Math.min(newMax, mon.hp + (newMax - oldMax));
      const nm = PokeDB.sp(mon.sp).name;
      PFX.floatText(this.follow.x, this.follow.y-44, `NÍVEL ${mon.lvl}!`, 'xp', true);
      Sfx.play('levelup');
      this.log(`<b>${nm}</b> subiu para o nível <b>${mon.lvl}</b>!`, 'xp');
      if(mon.shiny) PFX.stars(this.follow.x, this.follow.y-24, 6);
    }
  }
  addAccountXp(amt){
    const p = this.player;
    p.xp += amt;
    while(p.xp >= PokeDB.accXpToNext(p.level)){
      p.xp -= PokeDB.accXpToNext(p.level);
      p.level++;
      Sfx.play('acclevel');
      this.toast(`⬆ Nível de conta ${p.level}!`);
      this.log(`Você subiu para o nível de conta <b>${p.level}</b>!`, 'xp');
      for(const a of PokeDB.AREAS){
        if(a.req === p.level && a.spawns.length){
          this.toast(`🗺️ ${a.name} desbloqueada no Mapa!`);
          Sfx.play('ach');
        }
      }
      this.checkAch();
    }
  }

  /* ================= CAPTURA ================= */
  hasBall(key){ return (this.inv[key]||0) > 0; }

  throwBall(ballKey, faintedUid){
    if(this.capt || this.state==='capture' || this.state==='evolve' || this.state==='center'){ return false; }
    if(!PokeDB.ITEMS[ballKey] || PokeDB.ITEMS[ballKey].kind!=='ball') return false;
    if(!this.hasBall(ballKey)){
      this.log(`Você não tem <b>${PokeDB.ITEMS[ballKey].name}</b>!`, 'warn');
      Sfx.play('deny');
      return false;
    }
    let target = null, kind = null;
    if(faintedUid){
      const f = this.fainted.find(f=>f.uid===faintedUid);
      if(!f) return false;
      if(this.state==='roam' && dist(this.trainer.x, this.trainer.y, f.x, f.y) > 34){
        /* bola já consumida: anda até o corpo e arremessa */
        this.inv[ballKey]--;
        this.state = 'goCapture'; this._capTarget = f.uid; this._pendingBall = ballKey;
        this.trainer.target = null;
        return true;
      }
      target = f; kind = 'fainted';
    }else{
      if(!this.wild || (this.state!=='battle' && this.state!=='encounter')) return false;
      target = this.wild; kind = 'wild';
    }
    this.inv[ballKey]--;
    this.beginCapture(ballKey, target, kind);
    return true;
  }

  /* Multiplicador efetivo da bola. A Night Ball troca entre 10x e 64x. */
  ballMultiplier(ballKey){
    const item = PokeDB.ITEMS[ballKey];
    if(!item) return 0;
    if(ballKey === 'night_ball') return this.isNight() ? item.nightMult : item.dayMult;
    return Number.isFinite(item.mult) ? item.mult : 1;
  }

  /* Calcula a chance real sem consumitem a bola. */
  captureChanceFor(ballKey, target, kind){
    const spc = target && PokeDB.sp(target.key);
    const item = PokeDB.ITEMS[ballKey];
    if(!spc || !item || item.kind !== 'ball') return 0;
    kind = kind || 'fainted';
    const multiplier = this.ballMultiplier(ballKey);
    let chance = (spc.catch/255) * multiplier * (1 - 0.65*(kind==='wild' ? target.hp/target.maxHp : 0));
    chance *= this.eventMultiplier('catch');
    if(target.shiny) chance *= 1.15;
    if(target.shiny && item.guaranteeShiny) return 1;
    if(!target.shiny && item.guaranteeNormal) return 1;
    return clamp(chance, 0.05, 0.94);
  }

  beginCapture(ballKey, target, kind){
    kind = kind || 'fainted';
    this.state = 'capture';
    const chance = this.captureChanceFor(ballKey, target, kind);
    const multiplier = this.ballMultiplier(ballKey);

    this.capt = {
      ball:ballKey, target, kind,
      chance, multiplier,
      guarantee: !!(PokeDB.ITEMS[ballKey] && (PokeDB.ITEMS[ballKey].guaranteeShiny || PokeDB.ITEMS[ballKey].guaranteeNormal)),
      success: Math.random() < chance,
      phase:'throw', t:0, wob:0, absorb:0,
      from:{x:this.trainer.x, y:this.trainer.y-16},
      to:{x:target.x, y:target.y-12},
      bx:0, by:0, resume: this.wild ? 'battle' : 'roam'
    };
    /* direção do treinador */
    const dx = target.x - this.trainer.x;
    this.trainer.dir = Math.abs(dx) > 10 ? 'side' : 'down';
    this.trainer.flip = dx < 0;
    this.trainer.throwT = 0.55;
    Sfx.play('throw');
  }

  updateCapture(dt){
    const c = this.capt;
    if(!c) return;
    c.t += dt;

    if(c.phase === 'throw'){
      const p = Math.min(1, c.t/0.55);
      c.bx = lerp(c.from.x, c.to.x, p);
      c.by = lerp(c.from.y, c.to.y, p) - Math.sin(p*Math.PI)*38;
      c.frame = Math.floor(c.t*16)%8;
      if(p >= 1){
        c.phase = 'open'; c.t = 0;
        Sfx.play('ballopen');
        PFX.burst(c.to.x, c.to.y-8, {colors:['#ffffff','#ffe8a0'], n:14, spd:80, max:0.35, comp:'lighter', light:true, lightColor:'#fff2c0'});
      }
    }
    else if(c.phase === 'open'){
      c.absorb = Math.min(1, c.t/0.3);
      c.bx = c.to.x; c.by = c.to.y - 8;
      c.frame = 8;
      if(c.t >= 0.3){ c.phase='drop'; c.t=0; }
    }
    else if(c.phase === 'drop'){
      const p = Math.min(1, c.t/0.35);
      const groundY = c.target.y - 5;
      c.bx = c.to.x;
      c.by = lerp(c.to.y-8, groundY, 1-Math.pow(1-p,2)) - Math.abs(Math.sin(p*Math.PI*2))*(1-p)*14;
      c.frame = 0;
      if(p >= 1){ c.phase='wobble'; c.t=0; c.wob=0; }
    }
    else if(c.phase === 'wobble'){
      const groundY = c.target.y - 5;
      c.bx = c.to.x; c.by = groundY; c.frame = 0;
      c.rot = Math.sin(c.t*11) * 0.35;
      if(c.t >= (c.wob+1)*0.7){
        c.wob++;
        Sfx.play('wobble');
        PFX.stars(c.bx, c.by-6, 4);
        if(c.wob >= 3){ c.phase='result'; c.t=0; c.rot=0; }
      }
    }
    else if(c.phase === 'result'){
      const groundY = c.target.y - 5;
      c.bx = c.to.x; c.by = groundY; c.frame = 8;
      if(!c._fxDone){
        c._fxDone = true;
        if(c.success){
          Sfx.play('capture');
          PFX.confetti(c.bx, c.by-10);
          PFX.burst(c.bx, c.by-6, {colors:['#ffffff','#ffe08a'], n:18, spd:90, comp:'lighter'});
          const t = c.target;
          this.log(`🎯 <b>${t.name}</b> foi <b>capturado</b>!`, 'capture');
          if(!this.demo) this.addCaught(t.key, t.lvl, t.shiny);
        }else{
          Sfx.play('fail');
          PFX.smokePuff(c.bx, c.by-6, 10);
          this.log(`Oh não! O <b>${c.target.name}</b> escapou da bola...`, 'warn');
        }
      }
      if(c.t >= (c.success ? 1.0 : 0.8)) this.finishCapture();
    }
  }

  finishCapture(){
    const c = this.capt;
    this.capt = null;
    if(c.success){
      if(c.kind === 'wild'){ this.wild = null; }
      else{
        const i = this.fainted.indexOf(c.target);
        if(i >= 0) this.fainted.splice(i, 1);
      }
      this.state = 'roam';
      this.spawnT = rand(2, 4);
    }else{
      if(c.kind === 'wild' && this.wild){
        this.state = 'battle';
        this.wild.atkT = rand(0.8, 1.4);
      }else{
        this.state = 'roam';
      }
    }
  }

  addCaught(key, lvl, shiny){
    const p = this.player;
    const mon = PokeDB.makeMon(key, lvl, shiny);
    if(p.team.length < 6){
      p.team.push(mon);
      this.log(`<b>${PokeDB.sp(key).name}</b> (Nv ${lvl}) entrou na equipe!`, 'capture');
    }else{
      p.box.push(mon);
      this.log(`<b>${PokeDB.sp(key).name}</b> (Nv ${lvl}) foi enviado para a Caixa.`, 'capture');
    }
    const isNew = !p.dex.caught[key];
    p.dex.caught[key] = 1;
    p.dex.seen[key] = 1;
    p.stats.captures++;
    if(shiny) p.stats.shinyCaptures++;
    const bonus = lvl*2;
    p.gold += bonus;
    PFX.floatText(this.trainer.x, this.trainer.y-34, `+${bonus} ouro`, 'gold');
    if(isNew){
      this.toast(`🆕 ${PokeDB.sp(key).name} registrado na Pokédex!`);
      Sfx.play('ach');
    }
    this.checkAch();
    this.save();
  }

  /* ================= CORPOS DESMAIADOS ================= */
  updateFainted(dt){
    for(let i=this.fainted.length-1; i>=0; i--){
      const f = this.fainted[i];
      /* pausa o timer do corpo que está sendo capturado */
      if(this.capt && this.capt.target === f) continue;
      f.t += dt;
      if(Math.random() < dt*0.5) PFX.sparkle(f.x + rand(-10,10), f.y - rand(4,18), '#b0b8d8');
      if(f.t >= FAINT_TTL){
        PFX.smokePuff(f.x, f.y-6, 6);
        this.fainted.splice(i, 1);
      }
    }
  }

  /* ================= AUTOMAÇÕES ================= */
  updateAutos(dt){
    if(this.demo) return;
    const s = this.settings;
    /* auto-captura — exclusiva para contas VIP */
    const autoBall = s.autoBallChoice || s.ballChoice || 'pokeball';
    if(s.autoCapture && this.hasVip() && this.state === 'roam' && !this.capt && this.fainted.length){
      let near = null, nd = 1e9;
      for(const f of this.fainted){
        if(s.shinyOnly && !f.shiny) continue;
        const d = dist(this.trainer.x, this.trainer.y, f.x, f.y);
        if(d < nd){ nd = d; near = f; }
      }
      if(near && this.hasBall(autoBall)){
        if(nd > 34){
          this.inv[autoBall]--;   /* bola reservada para o arremesso */
          this.state = 'goCapture'; this._capTarget = near.uid;
          this._pendingBall = autoBall;
          this.trainer.target = null;
        }else{
          this.inv[autoBall]--;
          this.beginCapture(autoBall, near, 'fainted');
        }
      }
    }
    /* auto-poção */
    if(s.autoPotion && this.state === 'battle' && this.potionCd <= 0){
      const act = this.activeMon();
      if(act){
        const maxHp = PokeDB.monStats(act).maxHp;
        if(act.hp/maxHp*100 < s.potionPct){
          if((this.inv.potion||0) > 0) this.usePotion('potion', true);
          else if((this.inv.superpotion||0) > 0) this.usePotion('superpotion', true);
        }
      }
    }
  }

  usePotion(key, auto){
    const item = PokeDB.ITEMS[key];
    if(!item || item.kind!=='potion' || (this.inv[key]||0) <= 0) return false;
    const act = this.activeMon();
    if(!act) return false;
    const maxHp = PokeDB.monStats(act).maxHp;
    if(act.hp >= maxHp){
      if(!auto){ this.log('HP já está cheio!', 'info'); Sfx.play('deny'); }
      return false;
    }
    this.inv[key]--;
    const heal = Math.min(item.heal, maxHp - act.hp);
    act.hp += heal;
    this.potionCd = 2.5;
    PFX.floatText(this.follow.x, this.follow.y-34, `+${heal} HP`, 'heal');
    PFX.burst(this.follow.x, this.follow.y-14, {colors:['#7ee88a','#c8f8a8'], n:8, spd:40, max:0.4});
    Sfx.play('heal');
    this.log(`${auto?'🧪 Auto-poção':'🧪'} <b>${PokeDB.sp(act.sp).name}</b> recuperou <b>${heal} HP</b>.`, 'heal');
    this.save();
    return true;
  }

  /* Usa um consumível especial. Bolas são equipadas nos seletores de captura. */
  useItem(key){
    const item = PokeDB.ITEMS[key];
    if(!item) return {ok:false, error:'Item inexistente.'};
    if((this.inv[key] || 0) <= 0) return {ok:false, error:'Você não possui este item.'};
    if(item.kind === 'potion'){
      const act = this.activeMon();
      if(!act) return {ok:false, error:'Nenhum Pokémon ativo.'};
      if(act.hp >= PokeDB.monStats(act).maxHp) return {ok:false, error:'O HP do Pokémon ativo já está cheio.'};
      return this.usePotion(key)
        ? {ok:true, key}
        : {ok:false, error:'Não foi possível usar a poção.'};
    }
    if(item.kind === 'candy') return this.useRareCandy(key);
    if(item.kind === 'event') return this.useHotChocolate(key);
    return {ok:false, error:'Este item não pode ser usado manualmente.'};
  }

  /* Rare Candy: +1 nível imediato no Pokémon ativo. */
  useRareCandy(key){
    key = key || 'rare_candy';
    const item = PokeDB.ITEMS[key];
    if(!item || item.kind !== 'candy') return {ok:false, error:'Consumível inválido.'};
    if((this.inv[key] || 0) <= 0) return {ok:false, error:'Você não possui Rare Candy.'};
    const act = this.activeMon();
    if(!act) return {ok:false, error:'Nenhum Pokémon ativo.'};

    const oldStats = PokeDB.monStats(act);
    const levelsGained = Math.max(1, Number(item.level) || 1);
    act.lvl += levelsGained;
    const newStats = PokeDB.monStats(act);
    act.hp = Math.min(newStats.maxHp, act.hp + Math.max(0, newStats.maxHp - oldStats.maxHp));
    this.inv[key]--;

    PFX.floatText(this.follow.x, this.follow.y-44, `NÍVEL ${act.lvl}!`, 'xp', true);
    PFX.burst(this.follow.x, this.follow.y-14, {colors:['#ef6aa8','#ffd0e8','#ffffff'], n:18, spd:80, comp:'lighter'});
    Sfx.play('levelup');
    this.toast(`🍬 ${PokeDB.sp(act.sp).name} subiu para o nível ${act.lvl}!`);
    this.log(`🍬 <b>${PokeDB.sp(act.sp).name}</b> usou Rare Candy e subiu para o nível <b>${act.lvl}</b>.`, 'xp');
    this.save();
    return {ok:true, key, level:act.lvl, levelsGained};
  }

  /* Hot Chocolate: +300% na chance shiny durante 10 minutos. */
  useHotChocolate(key){
    key = key || 'hot_chocolate';
    const item = PokeDB.ITEMS[key];
    if(!item || item.kind !== 'event') return {ok:false, error:'Item de evento inválido.'};
    if((this.inv[key] || 0) <= 0) return {ok:false, error:'Você não possui Hot Chocolate.'};
    const durationMs = Math.max(1, Number(item.durationMinutes) || 10) * 60 * 1000;
    const startedAt = Date.now();
    this.player.hotChocolateUntil = startedAt + durationMs;
    this.inv[key]--;

    PFX.floatText(this.follow.x, this.follow.y-48, '+300% SHINY', 'capture', true);
    PFX.burst(this.follow.x, this.follow.y-14, {colors:['#b66b3d','#f2c14e','#ffffff'], n:18, spd:75, comp:'lighter'});
    Sfx.play('ach');
    this.toast('☕ Hot Chocolate: shiny +300% por 10 minutos!');
    this.log('☕ <b>Hot Chocolate</b> ativo: chance shiny <b>+300%</b> por 10 minutos.', 'capture');
    this.save();
    return {ok:true, key, startedAt, endsAt:this.player.hotChocolateUntil, multiplier:this.shinyMultiplier()};
  }

  /* ================= ECONOMIA: MARKET / SHOP / RMT ================= */

  /* Vende itens do inventário ao Market por ouro. */
  sellItem(key, qty){
    const item = PokeDB.ITEMS[key];
    qty = Number(qty);
    if(!item) return {ok:false, error:'Item inexistente.'};
    if(!Number.isInteger(qty) || qty <= 0) return {ok:false, error:'Quantidade inválida.'};
    const have = this.inv[key] || 0;
    if(qty > have) return {ok:false, error:'Você não possui essa quantidade.'};
    const unitPrice = Number.isFinite(item.sellPrice) ? item.sellPrice : Math.floor(item.price * 0.5);
    const total = unitPrice * qty;
    this.inv[key] = have - qty;
    this.player.gold += total;
    this.log(`Vendeu <b>${qty}x ${item.name}</b> no Market por <b>${total} ouro</b>.`, 'gold');
    Sfx.play('coin');
    this.save();
    return {ok:true, key, quantity:qty, unitPrice, total};
  }

  /* Compra um item ou decorativo premium na Shop por diamantes. */
  buyShopItem(id){
    const offer = PokeDB.SHOP_ITEMS[id];
    if(!offer) return {ok:false, error:'Oferta inexistente.'};
    if(offer.kind === 'vip') return this.buyVipPackage(id);
    const price = Number(offer.diamondPrice);
    if(!Number.isInteger(price) || price <= 0) return {ok:false, error:'Preço de diamantes inválido.'};
    if(this.player.diamonds < price) return {ok:false, error:'Diamantes insuficientes.'};
    if(offer.kind === 'cosmetic'){
      if(this.player.cosmetics[id]) return {ok:false, error:'Você já possui este decorativo.'};
    }else if(!PokeDB.ITEMS[offer.target]){
      return {ok:false, error:'Item da oferta inexistente.'};
    }else if(PokeDB.ITEMS[offer.target].buyable === false){
      return {ok:false, error:'Este item não está disponível para compra.'};
    }

    this.player.diamonds -= price;
    if(offer.kind === 'cosmetic'){
      this.player.cosmetics[id] = 1;
      if(!this.player.equippedCosmetic) this.player.equippedCosmetic = id;
    }else{
      const qty = Number.isInteger(offer.qty) && offer.qty > 0 ? offer.qty : 1;
      this.inv[offer.target] = (this.inv[offer.target] || 0) + qty;
    }
    this.log(`Comprou <b>${offer.name}</b> na Shop por <b>${price} diamantes</b>.`, 'info');
    Sfx.play('ach');
    this.save();
    return {ok:true, id, price, offer};
  }

  /* Compra/renova um pacote VIP. O tempo restante é sempre preservado. */
  buyVipPackage(id){
    const pack = PokeDB.VIP_PACKS[id];
    if(!pack) return {ok:false, error:'Pacote VIP inexistente.'};
    const price = Number(pack.diamondPrice);
    if(!Number.isInteger(price) || price <= 0) return {ok:false, error:'Preço VIP inválido.'};
    if(this.player.diamonds < price) return {ok:false, error:'Diamantes insuficientes.'};
    const now = Date.now();
    const base = Math.max(now, this.player.vipUntil || 0);
    this.player.diamonds -= price;
    this.player.vipUntil = base + pack.days * 24 * 60 * 60 * 1000;
    this.log(`👑 Ativou <b>${pack.name}</b>!`, 'capture');
    Sfx.play('ach');
    this.save();
    return {ok:true, id, price, pack, vipUntil:this.player.vipUntil};
  }

  /* Equipa/desequipa um decorativo que já pertence ao jogador. */
  equipCosmetic(id){
    if(id === null || id === ''){
      this.player.equippedCosmetic = null;
      this.log('Removeu o decorativo equipado.', 'info');
      this.save();
      return {ok:true, id:null};
    }
    if(!this.player.cosmetics[id]) return {ok:false, error:'Este decorativo não pertence à sua coleção.'};
    this.player.equippedCosmetic = this.player.equippedCosmetic === id ? null : id;
    this.log(this.player.equippedCosmetic
      ? `Equipou <b>${PokeDB.SHOP_ITEMS[id].name}</b>.`
      : 'Removeu o decorativo equipado.', 'info');
    Sfx.play('click');
    this.save();
    return {ok:true, id:this.player.equippedCosmetic};
  }

  /* Cotação do RMT. Buy: reais -> diamantes. Sell: diamantes -> reais. */
  quoteRMT(direction, amount){
    const cfg = PokeDB.RMT_CONFIG;
    const value = Number(amount);
    if(direction !== 'buy' && direction !== 'sell') return {ok:false, error:'Operação inválida.'};
    if(!Number.isInteger(value) || value <= 0) return {ok:false, error:'Informe um valor inteiro maior que zero.'};
    if(value > 1000000) return {ok:false, error:'Valor acima do limite permitido.'};

    if(direction === 'buy'){
      const gross = value * cfg.rate;
      const fee = Math.round(gross * cfg.taxRate * 100) / 100;
      return {
        ok:true, direction, diamonds:value, gross, fee,
        total:gross + fee, net:gross
      };
    }
    const gross = value * cfg.rate;
    const fee = Math.round(gross * cfg.taxRate * 100) / 100;
    return {
      ok:true, direction, diamonds:value, gross, fee,
      total:gross, net:gross - fee
    };
  }

  /*
    Compra de diamantes: 1 real = 1 diamante; 10% de taxa são cobrados
    adicionalmente. Neste protótipo local a operação é apenas simulada.
  */
  buyDiamondsWithCash(amount){
    const quote = this.quoteRMT('buy', amount);
    if(!quote.ok) return quote;
    this.player.diamonds += quote.diamonds;
    const order = {
      id:'rmt-' + Date.now().toString(36) + '-' + Math.floor(Math.random()*1296).toString(36),
      type:'buy', createdAt:Date.now(), status:'simulated',
      diamonds:quote.diamonds, gross:quote.gross, fee:quote.fee,
      total:quote.total, net:quote.net
    };
    this.player.rmtOrders.unshift(order);
    this.player.rmtOrders = this.player.rmtOrders.slice(0,50);
    this.log(`Simulou a compra de <b>${quote.diamonds} diamantes</b> (total ${quote.total.toFixed(2)} reais).`, 'info');
    Sfx.play('coin');
    this.save();
    return {ok:true, order, quote};
  }

  /*
    Venda de diamantes: 1 diamante = 1 real bruto; o jogo retém 10%.
    O pedido fica pendente porque não há gateway de pagamento neste build.
  */
  sellDiamondsForCash(amount){
    const quote = this.quoteRMT('sell', amount);
    if(!quote.ok) return quote;
    if(this.player.diamonds < quote.diamonds) return {ok:false, error:'Diamantes insuficientes.'};
    this.player.diamonds -= quote.diamonds;
    const order = {
      id:'rmt-' + Date.now().toString(36) + '-' + Math.floor(Math.random()*1296).toString(36),
      type:'sell', createdAt:Date.now(), status:'pending',
      diamonds:quote.diamonds, gross:quote.gross, fee:quote.fee,
      total:quote.total, net:quote.net
    };
    this.player.rmtOrders.unshift(order);
    this.player.rmtOrders = this.player.rmtOrders.slice(0,50);
    this.log(`Pedido RMT criado: <b>${quote.diamonds} diamantes</b> por ${quote.net.toFixed(2)} reais líquidos.`, 'info');
    Sfx.play('coin');
    this.save();
    return {ok:true, order, quote};
  }

  /* ================= EVOLUÇÃO ================= */
  canEvolve(){
    const act = this.activeMon();
    if(!act) return false;
    const spc = PokeDB.sp(act.sp);
    return !!(spc.evoTo && act.lvl >= spc.evoLvl);
  }
  evolveActive(){
    if(!this.canEvolve() || this.capt || this.state==='capture') return false;
    const act = this.activeMon();
    const spc = PokeDB.sp(act.sp);
    const to = Array.isArray(spc.evoTo) ? choice(spc.evoTo) : spc.evoTo;
    this.evolve = {t:0, dur:2.3, to, applied:false};
    this.state = 'evolve';
    Sfx.play('evolve');
    SpriteGen.requestMon(to, act.shiny);
    return true;
  }
  updateEvolve(dt){
    const e = this.evolve;
    e.t += dt;
    if(Math.random() < dt*14){
      PFX.sparkle(this.follow.x + rand(-12,12), this.follow.y - rand(0,30), Math.random()<0.5?'#ffffff':'#ffe08a');
    }
    PFX.addLight(this.follow.x, this.follow.y-14, 50, '#ffffff', 0.7, 0.1);
    if(e.t >= 1.1 && !e.applied){
      e.applied = true;
      const act = this.activeMon();
      const oldName = PokeDB.sp(act.sp).name;
      act.sp = e.to;
      const p = this.player;
      p.dex.seen[e.to] = 1; p.dex.caught[e.to] = 1;
      p.stats.evolutions++;
      const maxHp = PokeDB.monStats(act).maxHp;
      act.hp = Math.min(maxHp, act.hp + maxHp*0.35);
      PFX.burst(this.follow.x, this.follow.y-14, {colors:['#ffffff','#ffe08a','#a8f0ff'], n:24, spd:110, comp:'lighter'});
      this.log(`🌠 <b>${oldName}</b> evoluiu para <b>${PokeDB.sp(e.to).name}</b>!`, 'evolve');
      this.toast(`🌠 ${oldName} evoluiu para ${PokeDB.sp(e.to).name}!`);
      Sfx.play('levelup');
      this.checkAch();
      this.save();
    }
    if(e.t >= e.dur){
      this.evolve = null;
      this.state = this.wild ? 'battle' : 'roam';
    }
  }

  /* ================= EQUIPE ================= */
  activeMon(){
    const p = this.player;
    return p.team.find(m=>m.uid===p.activeUid) || p.team[0] || null;
  }
  setActive(uid){
    const m = this.player.team.find(m=>m.uid===uid);
    if(!m) return;
    this.player.activeUid = uid;
    SpriteGen.requestMon(m.sp, m.shiny);
    this.log(`<b>${PokeDB.sp(m.sp).name}</b> (Nv ${m.lvl}) agora está em campo!`, 'info');
    Sfx.play('click');
    this.save();
  }
  releaseMon(uid){
    const p = this.player;
    let list = p.team, m = p.team.find(x=>x.uid===uid);
    if(!m){ list = p.box; m = p.box.find(x=>x.uid===uid); }
    if(!m) return false;
    if(list === p.team && p.team.length === 1){
      this.log('Você não pode soltar seu último Pokémon!', 'warn');
      return false;
    }
    const idx = list.indexOf(m);
    list.splice(idx, 1);
    const gold = m.lvl*15;
    p.gold += gold;
    if(list === p.team && p.activeUid === uid) p.activeUid = p.team[0].uid;
    this.log(`${PokeDB.sp(m.sp).name} foi solto. Adeus, amigo! (+${gold} ouro)`, 'info');
    Sfx.play('flee');
    this.save();
    return true;
  }

  /* ================= CONQUIISTAS ================= */
  checkAch(){
    const p = this.player;
    const ctx = {stats:p.stats, gold:p.gold, level:p.level, team:p.team, dex:p.dex};
    for(const a of PokeDB.ACH){
      if(p.ach[a.id]) continue;
      let ok = false;
      try{ ok = a.check(ctx); }catch(e){}
      if(ok){
        p.ach[a.id] = 1;
        this.toast(`🏆 Conquista: ${a.name}`);
        this.log(`🏆 Conquista desbloqueada: <b>${a.name}</b>!`, 'capture');
        Sfx.play('ach');
      }
    }
  }

  /* ================= ILUMINAÇÃO / CICLO DIA-NOITE ================= */
  darkness(){
    const mode = this.settings.daylight;
    if(mode === 'day')   return {a:0, color:'#000000'};
    if(mode === 'dusk')  return {a:0.32, color:'#3c1c50'};
    if(mode === 'night') return {a:0.62, color:'#0a0e2e'};
    /* auto */
    const t = this.dayT;
    if(t < 0.38) return {a:0, color:'#000000'};
    if(t < 0.5)  return {a:0.32*((t-0.38)/0.12), color:'#3c1c50'};
    if(t < 0.86) return {a:0.62, color:'#0a0e2e'};
    return {a:0.62*(1-(t-0.86)/0.14), color:'#0a0e2e'};
  }

  /* ================= RENDER ================= */
  render(){
    const b = this.bctx, vw = this.view.w, vh = this.view.h;
    if(!b) return;
    b.imageSmoothingEnabled = false;
    b.clearRect(0, 0, vw, vh);
    const sh = this.settings.shake ? PFX.getShake() : {x:0, y:0};
    const camX = this.cam.x + sh.x, camY = this.cam.y + sh.y;

    try{
      b.save();
      try{
        b.translate(-Math.round(camX), -Math.round(camY));
        this.lavaGlows.length = 0;

        this.renderTerrain(b, camX, camY);
        this.renderFainted(b);
        this.renderEntities(b);
        PFX.render(b);
        PFX.renderTexts(b);
        this.renderCaptureBall(b);
      }finally{
        /* garante que nenhuma exceção contamine o estado do buffer
           (senão o quadro seguinte inteiro fica translúcido) */
        b.restore();
      }

      this.renderLighting(b, camX, camY);
    }finally{
      /* apresenta o buffer escalado (pixel-perfect) sempre,
         mesmo que uma cena tenha lançado erro */
      this.dctx.imageSmoothingEnabled = false;
      this.dctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.dctx.drawImage(this.buf, 0, 0, vw, vh, 0, 0, this.canvas.width, this.canvas.height);
    }
  }

  renderTerrain(b, camX, camY){
    const biome = this.area.biome;
    const x0 = Math.max(0, Math.floor(camX/TILE)-1), y0 = Math.max(0, Math.floor(camY/TILE)-1);
    const x1 = Math.min(AREA_W-1, Math.ceil((camX+this.view.w)/TILE)), y1 = Math.min(AREA_H-1, Math.ceil((camY+this.view.h)/TILE));
    const tSec = Math.floor(this.timeSec*3.5);
    this._drawables = [];
    for(let ty=y0; ty<=y1; ty++){
      for(let tx=x0; tx<=x1; tx++){
        const info = this.tileInfo(tx, ty);
        const sx = tx*TILE, sy = ty*TILE;
        if(info.water){
          b.drawImage(SpriteGen.getTile(biome, 'water', (tSec+tx)%3), sx, sy);
        }else if(info.lava){
          b.drawImage(SpriteGen.getTile(biome, 'lava', tSec%2), sx, sy);
          this.lavaGlows.push({x:sx+8, y:sy+8});
        }else{
          b.drawImage(SpriteGen.getTile(biome, info.base, info.variant), sx, sy);
        }
        if(info.decor){
          const d = info.decor;
          if(d.kind==='tallgrass'){
            b.drawImage(SpriteGen.getDecor(biome, 'tallgrass', (tSec%2)^(d.v||0)), sx, sy);
          }else if(d.kind==='flower'){
            b.drawImage(SpriteGen.getDecor(biome, 'flower', d.v||0), sx+3, sy+5);
          }else if(d.kind==='cavewall'){
            b.drawImage(SpriteGen.getTile(biome,'cavewall',0), sx, sy);
          }else if(d.kind==='building'){
            if(d.anchor){
              this._drawables.push({y:(ty+1)*TILE, fn:()=>{
                b.drawImage(SpriteGen.getDecor(biome,'building',0), sx+4, sy+16-46);
              }});
            }
          }else{
            /* tree / rock / cactus: desenhados com ordenação em Y */
            const kind = d.kind;
            this._drawables.push({y:(ty+1)*TILE, fn:()=>{
              const size = SpriteGen.tileSpriteSize(biome, kind);
              const spr = SpriteGen.getDecor(biome, kind, 0);
              SpriteGen.drawShadow(b, sx+8, sy+16, kind==='tree'?18:12, 0.22);
              b.drawImage(spr, sx+8-size.w/2, sy+16-size.h);
            }});
          }
        }
      }
    }
  }

  renderFainted(b){
    for(const f of this.fainted){
      const spr = SpriteGen.getMonSprite(f.key, f.shiny) || SpriteGen.proceduralSprite(f.key, f.shiny);
      const scale = 0.8 * (1 - (this.capt && this.capt.target===f ? this.capt.absorb : 0));
      if(scale <= 0.02) continue;
      SpriteGen.drawShadow(b, f.x, f.y, 20*scale, 0.2);
      SpriteGen.drawSprite(b, spr, f.x, f.y, {
        scale, rot:f.rot, gray:0.85,
        alpha: f.t > FAINT_TTL-2 ? (FAINT_TTL-f.t)/2 : 1
      });
    }
  }

  renderEntities(b){
    const t = this.trainer;
    const draw = this._drawables;

    /* treinador */
    draw.push({y:t.y, fn:()=>{
      let anim='idle', frame=0;
      if(t.throwT > 0){ anim='throw'; frame = t.throwT>0.35?0:(t.throwT>0.15?1:2); }
      else if(t.moving){ anim='walk'; frame = Math.floor(t.animT*7)%4; }
      else frame = Math.floor(t.animT*1.6)%2;
      SpriteGen.drawShadow(b, t.x, t.y+1, 13, 0.3);
      const spr = SpriteGen.getTrainer(t.dir, anim, frame);
      /* direção 'side' espelha via flip no draw genérico */
      b.save();
      try{
        if(t.dir==='side' && t.flip){
          b.translate(Math.round(t.x), Math.round(t.y));
          b.scale(-1,1);
          b.drawImage(spr, -6, -17);
        }else{
          b.drawImage(spr, Math.round(t.x)-6, Math.round(t.y)-17);
        }
      }finally{ b.restore(); }
    }});

    /* pokémon ativo */
    const act = this.activeMon();
    if(act){
      draw.push({y:this.follow.y, fn:()=>{
        const spr = SpriteGen.getMonSprite(act.sp, act.shiny) || SpriteGen.proceduralSprite(act.sp, act.shiny);
        const f = this.follow;
        let ox = 0;
        if(this.lungeT > 0 && this.lungeWho==='active' && this.wild){
          const d = norm2(this.wild.x-f.x, this.wild.y-f.y);
          ox = Math.sin((0.2-this.lungeT)/0.2*Math.PI) * 9;
          f._lx = d.x*ox; f._ly = d.y*ox;
        }else{ f._lx = 0; f._ly = 0; }
        const bob = Math.abs(Math.sin(this.timeSec*4 + 1))*1.6;
        SpriteGen.drawShadow(b, f.x, f.y+1, Math.max(14, spr.w*0.45), 0.25);
        const flip = this.wild ? (this.wild.x < f.x) : t.flip;
        SpriteGen.drawSprite(b, spr, f.x + (f._lx||0), f.y + (f._ly||0) - bob*0, {
          scale:1, flip, bobT:this.timeSec*4
        });
        if(act.shiny){
          if(this._frame % 4 === 0) PFX.stars(f.x + rand(-10,10), f.y - rand(4,26), 1);
          if(Math.random()<0.02) PFX.sparkle(f.x + rand(-14,14), f.y - rand(6,28), '#ffe08a');
        }
        /* barra de HP do ativo em campo (proporcional ao sprite) */
        const maxHp = PokeDB.monStats(act).maxHp;
        const pct = clamp(act.hp/maxHp, 0, 1);
        const bw = Math.max(16, Math.min(30, spr.w*1.2));
        b.fillStyle = 'rgba(10,6,20,.75)';
        b.fillRect(f.x-bw/2-1, f.y-spr.h-9, bw+2, 5);
        b.fillStyle = pct>0.5?'#59c25c':(pct>0.25?'#e0a030':'#c23a3a');
        b.fillRect(f.x-bw/2, f.y-spr.h-8, bw*pct, 3);
      }});
    }

    /* selvagem */
    if(this.wild){
      const w = this.wild;
      draw.push({y:w.y, fn:()=>{
        const spr = SpriteGen.getMonSprite(w.key, w.shiny) || SpriteGen.proceduralSprite(w.key, w.shiny);
        let scale = 1, alpha = 1, pull = 0;
        if(this.capt && this.capt.kind==='wild'){
          scale = 1 - this.capt.absorb;
          pull = this.capt.absorb;
          alpha = 1 - this.capt.absorb*0.9;
        }
        if(scale <= 0.02) return;
        const bob = Math.abs(Math.sin(this.timeSec*3 + w.bobPh))*1.8;
        const tx = lerp(w.x, this.capt ? this.capt.bx : w.x, pull);
        const ty = lerp(w.y, this.capt ? this.capt.by+6 : w.y, pull);
        SpriteGen.drawShadow(b, w.x, w.y+1, Math.max(16, spr.w*0.45), 0.28);
        SpriteGen.drawSprite(b, spr, tx, ty - bob, {
          scale, flip:true, alpha,
          flash: w.flashT > 0 ? 0.85 : 0,
          bobT: this.timeSec*3 + w.bobPh
        });
        if(w.shiny){
          if(this._frame % 4 === 0) PFX.stars(w.x + rand(-12,12), w.y - rand(4,28), 1);
          if(this._frame % 8 === 0) PFX.addLight(w.x, w.y-12, 42, '#ffd76a', 0.55, 0.1);
          if(Math.random()<0.03) PFX.sparkle(w.x + rand(-16,16), w.y - rand(6,30), '#ffe08a');
        }
        /* barra de HP do selvagem (proporcional ao sprite) */
        if(w.engaged && scale > 0.9){
          const pct = clamp(w.hp/w.maxHp, 0, 1);
          const bw = Math.max(18, Math.min(38, spr.w*1.2)), by = w.y - spr.h - 12;
          b.fillStyle = 'rgba(10,6,20,.75)';
          b.fillRect(w.x-bw/2-1, by, bw+2, 5);
          b.fillStyle = pct>0.5?'#59c25c':(pct>0.25?'#e0a030':'#c23a3a');
          b.fillRect(w.x-bw/2, by+1, bw*pct, 3);
        }
      }});
    }

    draw.sort((a, c)=>a.y - c.y);
    for(const d of draw) d.fn();
  }

  renderCaptureBall(b){
    const c = this.capt;
    if(!c || c.phase === 'result' && c.success && c.t > 0.6) return;
    const img = SpriteGen.getBall(c.ball, c.frame || 0);
    if(!img) return;
    b.save();
    try{
      b.translate(Math.round(c.bx), Math.round(c.by));
      if(c.rot) b.rotate(c.rot);
      if(c.phase==='throw') SpriteGen.drawShadow(b, c.bx, c.target.y, 10, 0.18);
      b.drawImage(img, -7, -7);
    }finally{ b.restore(); }
    if(c.phase==='wobble' && Math.random()<0.2) PFX.stars(c.bx, c.by-6, 1);
  }

  renderLighting(b, camX, camY){
    const dark = this.darkness();
    /* coleta de luzes */
    const lights = [];
    const toScr = (wx, wy)=>({x:wx-camX, y:wy-camY});
    if(dark.a > 0.02){
      const p = toScr(this.trainer.x, this.trainer.y-10);
      lights.push({x:p.x, y:p.y, r:92, i:0.9});
      const f = toScr(this.follow.x, this.follow.y-10);
      lights.push({x:f.x, y:f.y, r:40, i:0.4});
      if(this.wild && this.wild.shiny){
        const w = toScr(this.wild.x, this.wild.y-10);
        lights.push({x:w.x, y:w.y, r:52, i:0.8, warm:'#ffd76a'});
      }
      for(const lv of this.lavaGlows){
        const s = toScr(lv.x, lv.y);
        if(s.x > -40 && s.y > -40 && s.x < this.view.w+40 && s.y < this.view.h+40){
          lights.push({x:s.x, y:s.y, r:30, i:0.55, warm:'#ff9a30'});
        }
      }
      if(this.area.biome==='town'){
        const s = toScr(15.5*TILE, 7*TILE);
        lights.push({x:s.x, y:s.y, r:46, i:0.6, warm:'#ffe08a'});
      }
    }
    for(const pl of PFX.lights){
      const s = toScr(pl.x, pl.y);
      if(s.x < -60 || s.y < -60 || s.x > this.view.w+60 || s.y > this.view.h+60) continue;
      lights.push({x:s.x, y:s.y, r:pl.r, i:pl.intensity*(pl.ttl/pl.maxTtl), warm:pl.color});
    }
    if(!lights.length) return;

    const l = this.lctx;
    l.clearRect(0, 0, this.view.w, this.view.h);
    if(dark.a > 0.02){
      /* escuridão com "buracos" de luz */
      l.globalCompositeOperation = 'source-over';
      l.globalAlpha = dark.a;
      l.fillStyle = dark.color;
      l.fillRect(0, 0, this.view.w, this.view.h);
      l.globalAlpha = 1;
      l.globalCompositeOperation = 'destination-out';
      for(const li of lights){
        const g = l.createRadialGradient(li.x, li.y, 2, li.x, li.y, li.r);
        g.addColorStop(0, `rgba(0,0,0,${clamp(li.i,0,1)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        l.fillStyle = g;
        l.beginPath(); l.arc(li.x, li.y, li.r, 0, Math.PI*2); l.fill();
      }
      l.globalCompositeOperation = 'source-over';
      b.drawImage(this.lcv, 0, 0);
    }
    /* brilho aditivo quente */
    b.save();
    try{
      b.globalCompositeOperation = 'lighter';
      for(const li of lights){
        if(!li.warm || typeof li.warm !== 'string') continue;
        const g = b.createRadialGradient(li.x, li.y, 1, li.x, li.y, li.r*0.8);
        g.addColorStop(0, li.warm);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        b.globalAlpha = 0.14 * li.i;
        b.fillStyle = g;
        b.beginPath(); b.arc(li.x, li.y, li.r*0.8, 0, Math.PI*2); b.fill();
      }
    }finally{
      b.restore();
      b.globalAlpha = 1;
    }
  }

  /* ================= LOG / TOAST / SAVE ================= */
  log(msg, cls){
    this.logs.push({msg, cls:cls||'info'});
    if(this.logs.length > 90) this.logs.shift();
    if(this.logHook && !this.demo) this.logHook(msg, cls||'info');
  }
  toast(msg){
    if(this.toastHook && !this.demo) this.toastHook(msg);
  }
  save(){
    if(this.demo || !this.saveHook) return;
    clearTimeout(this._saveDeb);
    this._saveDeb = setTimeout(()=>{ this.saveHook(this.getSaveData()); }, 400);
  }

  getSaveData(){
    const p = this.player;
    return {
      v:5, name:p.name, level:p.level, xp:p.xp, gold:p.gold, diamonds:p.diamonds,
      vipUntil:p.vipUntil, hotChocolateUntil:p.hotChocolateUntil || 0,
      team:p.team, box:p.box, activeUid:p.activeUid,
      inv:this.inv, area:this.area.id,
      dex:p.dex, ach:p.ach, stats:p.stats, settings:this.settings,
      cosmetics:p.cosmetics, equippedCosmetic:p.equippedCosmetic,
      rmtOrders:p.rmtOrders
    };
  }

  /* ================= HUD (consultado pela UI) ================= */
  getHUD(){
    const p = this.player;
    const act = this.activeMon();
    const spc = act ? PokeDB.sp(act.sp) : null;
    const actStats = act ? PokeDB.monStats(act) : null;
    return {
      state:this.state, areaId:this.area.id, areaName:this.area.name,
      events:{...this.globalEvents}, eventModifiers:{...this.globalModifiers},
      trainer:{
        name:p.name, level:p.level, xp:p.xp, xpNext:PokeDB.accXpToNext(p.level),
        gold:p.gold, diamonds:p.diamonds,
        vipUntil:p.vipUntil, vipActive:this.hasVip(),
        vipDaysLeft:Math.ceil(this.vipRemainingMs() / (24*60*60*1000)),
        hotChocolateUntil:p.hotChocolateUntil || 0,
        hotChocolateRemainingMs:this.hotChocolateRemainingMs(),
        isNight:this.isNight(),
        nightBallMultiplier:this.ballMultiplier('night_ball'),
        equippedCosmetic:p.equippedCosmetic,
        cosmeticName:p.equippedCosmetic && PokeDB.SHOP_ITEMS[p.equippedCosmetic]
          ? PokeDB.SHOP_ITEMS[p.equippedCosmetic].name : null,
        cosmeticIcon:p.equippedCosmetic && PokeDB.SHOP_ITEMS[p.equippedCosmetic]
          ? PokeDB.SHOP_ITEMS[p.equippedCosmetic].icon : null
      },
      active: act ? {
        uid:act.uid, key:act.sp, name:spc.name, lvl:act.lvl,
        hp:Math.ceil(act.hp), maxHp:actStats.maxHp,
        xp:act.xp, xpNext:PokeDB.xpToNext(act.lvl), shiny:act.shiny,
        canEvolve:this.canEvolve(),
        evoName: spc.evoTo ? PokeDB.sp(Array.isArray(spc.evoTo)?spc.evoTo[0]:spc.evoTo).name : null,
        evoLvl: spc.evoLvl
      } : null,
      team: p.team.map(m=>({
        uid:m.uid, key:m.sp, name:PokeDB.sp(m.sp).name, lvl:m.lvl,
        hp:Math.ceil(m.hp), maxHp:PokeDB.monStats(m).maxHp,
        shiny:m.shiny, active:m.uid===p.activeUid
      })),
      boxCount:p.box.length,
      inv:{...this.inv},
      wild: this.wild ? {key:this.wild.key, name:this.wild.name, lvl:this.wild.lvl, shiny:this.wild.shiny,
                         hp:Math.ceil(this.wild.hp), maxHp:this.wild.maxHp} : null,
      fainted: this.fainted.map(f=>({
        uid:f.uid, key:f.key, name:f.name, lvl:f.lvl, shiny:f.shiny,
        pct: clamp(1 - f.t/FAINT_TTL, 0, 1)
      })),
      stats:p.stats
    };
  }
}

window.GameEngineCls = GameEngine;
window.Game = new GameEngine();
})();
