/* ============================================================
   POKÉ-IDLE RPG — MAP MANAGER
   Modal de mapa mundial estilo PokéTibia:
   - Continentes orgânicos gerados por ruído (value noise + fBm),
     coloridos por bioma de cada área (grama, montanha, deserto,
     vulcão, lagos, praias com borda de areia)
   - Um pin por ESPÉCIE de spawn: círculo escuro com o sprite do
     Pokémon + tag "Nv X" (como no jogo de referência)
   - Abas de região com desbloqueio por nível, filtros (tipo/nome),
     visão Mapa/Lista e viagem com transição suave
   ============================================================ */
(function(){
'use strict';

const $ = (sel, el)=> (el||document).querySelector(sel);

const MapUI = {
  modal:null, body:null,
  currentRegion:'kanto',
  filterType:'all', filterSearch:'', viewMode:'visual',
  MAP_W:880, MAP_H:560,

  init(){
    this.modal = $('#mapModal');
    this.body = $('#mapBody');
  },

  open(){
    const hud = window.Game ? Game.getHUD() : null;
    const cur = hud ? PokeDB.areaById(hud.areaId) : PokeDB.AREAS[0];
    this.currentRegion = cur.region;
    this.render();
  },

  render(){
    const lvl = Game ? Game.getHUD().trainer.level : 1;
    const curAreaId = Game ? Game.getHUD().areaId : null;
    let html = '';

    /* ---- abas de região ---- */
    html += '<div class="map-tabs">';
    for(const r of PokeDB.REGIONS){
      const locked = lvl < r.req;
      html += `<button class="map-tab ${r.id===this.currentRegion?'active':''} ${locked?'locked':''}" data-region="${r.id}"
        title="${locked?`Requer nível de conta ${r.req}`:r.name}">
        ${locked?'🔒 ':''}${r.name} <small>(Nv ${r.req}+)</small></button>`;
    }
    html += '</div>';

    const region = PokeDB.regionById(this.currentRegion);
    const areas = PokeDB.AREAS.filter(a=>a.region===this.currentRegion);

    /* ---- filtros ---- */
    const types = new Set();
    for(const a of areas) for(const s of a.spawns){
      const spc = PokeDB.sp(s.sp);
      if(spc) for(const t of spc.types) types.add(t);
    }
    html += `<div class="map-filters">
      <select id="mapTypeSel">
        <option value="all">🎲 Todos os tipos</option>
        ${[...types].sort().map(t=>`<option value="${t}" ${t===this.filterType?'selected':''}>${cap(t)}</option>`).join('')}
      </select>
      <input id="mapSearch" type="text" placeholder="🔎 Buscar Pokémon..." value="${this.filterSearch.replace(/"/g,'&quot;')}">
      <span class="view-toggle">
        <button class="btn small ${this.viewMode==='visual'?'active':''}" data-mapview="visual">🗺️ Mapa</button>
        <button class="btn small ${this.viewMode==='lista'?'active':''}" data-mapview="lista">📋 Lista</button>
      </span>
    </div>`;

    html += '<div id="mapContent"></div>';
    this.body.innerHTML = html;

    /* ---- eventos dos filtros ---- */
    this.body.querySelectorAll('.map-tab').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        const r = PokeDB.regionById(btn.dataset.region);
        if(Game && Game.getHUD().trainer.level < r.req){
          btn.classList.add('shake');
          setTimeout(()=>btn.classList.remove('shake'), 350);
          Sfx.play('deny');
          return;
        }
        this.currentRegion = btn.dataset.region;
        Sfx.play('click');
        this.render();
      });
    });
    $('#mapTypeSel', this.body).addEventListener('change', e=>{
      this.filterType = e.target.value; this.renderContent(areas, curAreaId);
    });
    $('#mapSearch', this.body).addEventListener('input', e=>{
      this.filterSearch = e.target.value.trim().toLowerCase();
      this.renderContent(areas, curAreaId);
    });
    this.body.querySelectorAll('[data-mapview]').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        this.viewMode = btn.dataset.mapview;
        Sfx.play('click');
        this.body.querySelectorAll('[data-mapview]').forEach(b=>b.classList.toggle('active', b===btn));
        this.renderContent(areas, curAreaId);
      });
    });

    this.renderContent(areas, curAreaId);
  },

  /* A área inteira corresponde ao filtro? (usado na visão lista) */
  matchFilter(area){
    if(this.filterType !== 'all'){
      const ok = area.spawns.some(s=>PokeDB.sp(s.sp).types.includes(this.filterType));
      if(!ok) return false;
    }
    if(this.filterSearch){
      const q = this.filterSearch;
      const ok = area.spawns.some(s=>PokeDB.sp(s.sp).name.toLowerCase().includes(q))
        || area.name.toLowerCase().includes(q);
      if(!ok) return false;
    }
    return true;
  },
  /* Este pin (espécie) específico corresponde? (usado p/ apagar pins) */
  pinVisible(area, s){
    const sp = PokeDB.sp(s.sp);
    if(this.filterType !== 'all' && !sp.types.includes(this.filterType)) return false;
    if(this.filterSearch
      && !sp.name.toLowerCase().includes(this.filterSearch)
      && !area.name.toLowerCase().includes(this.filterSearch)) return false;
    return true;
  },

  renderContent(areas, curAreaId){
    const host = $('#mapContent', this.body);
    const lvl = Game ? Game.getHUD().trainer.level : 1;
    if(this.viewMode === 'visual'){
      host.innerHTML = `
        <div class="map-canvas-wrap">
          <canvas id="mapCanvas" width="${this.MAP_W}" height="${this.MAP_H}"></canvas>
          <div id="pinLayer"></div>
        </div>
        <p class="map-empty" style="padding:8px 0 0">Clique no pin de um Pokémon para viajar até a área e começar a caçar!</p>`;
      this.drawRegion($('#mapCanvas'), PokeDB.regionById(this.currentRegion));
      this.renderPins($('#pinLayer'), areas, lvl, curAreaId);
    }else{
      const visible = areas.filter(a=>this.matchFilter(a));
      host.innerHTML = '<div class="map-list">' + (visible.length ? visible.map(a=>{
        const locked = lvl < a.req;
        const isTown = a.biome === 'town';
        return `<div class="mrow ${locked?'locked':''}">
          ${isTown ? '<div style="width:36px;text-align:center">⛪</div>'
                  : `<img src="${SpriteGen.iconURL(a.spawns[0] ? PokeDB.sp(a.spawns[0].sp).dex : 25)}"
                       onerror="this.src='${SpriteGen.staticURL(a.spawns[0]?PokeDB.sp(a.spawns[0].sp).dex:25)}'">`}
          <div class="minfo">
            <div class="mname">${a.name} ${isTown?'<small>(zona segura)</small>':''}</div>
            <div class="msub">${a.spawns.length ? a.spawns.map(s=>{
              const sp = PokeDB.sp(s.sp);
              return `<span class="badge" style="background:${PokeDB.TYPE_COLORS[sp.types[0]]}">${sp.name} Nv ${s.min}-${s.max}</span>`;
            }).join(' ') : '—'}</div>
          </div>
          ${locked
            ? `<span class="pill">🔒 Requer Nv ${a.req}</span>`
            : (a.id===curAreaId ? '<span class="pill gold">Você está aqui</span>'
                               : `<button class="btn small gold" data-go="${a.id}">Ir ▶</button>`)}
        </div>`;
      }).join('') : '<p class="map-empty">Nenhuma área corresponde aos filtros.</p>') + '</div>';

      host.querySelectorAll('[data-go]').forEach(btn=>{
        btn.addEventListener('click', ()=>this.travel(btn.dataset.go));
      });
    }
  },

  /* ============================================================
     PINS — um por espécie de spawn, estilo PokéTibia (imagem ref.):
     círculo escuro translúcido com o sprite + tag "Nv X" no canto.
     ============================================================ */
  renderPins(layer, areas, lvl, curAreaId){
    layer.innerHTML = '';
    const W = this.MAP_W, H = this.MAP_H;
    for(const a of areas){
      if(a.biome === 'town' || !a.spawns.length) continue;
      const locked = lvl < a.req;
      const n = a.spawns.length;
      for(let i=0; i<n; i++){
        const s = a.spawns[i];
        const sp = PokeDB.sp(s.sp);
        if(!sp) continue;
        /* posição em anel ao redor do centro da área (determinística) */
        const ang = (i/n)*Math.PI*2 + rand2(a.pos.x*91+i*13, a.pos.y*57+i*7, 0, 6.28);
        const r = 20 + (i%2)*8;
        const left = a.pos.x*100 + Math.cos(ang)*r/W*100;
        const top  = a.pos.y*100 + Math.sin(ang)*r/H*100;

        const pin = document.createElement('button');
        pin.className = `pin ${locked?'locked':''} ${a.id===curAreaId?'current':''} ${this.pinVisible(a,s)?'':'filtered'}`;
        pin.style.left = left + '%';
        pin.style.top  = top + '%';
        pin.title = locked
          ? `${a.name} — Requer Nível ${a.req} de conta`
          : `${sp.name} (Nv ${s.min}-${s.max}) — ${a.name}`;
        pin.innerHTML = `
          <span class="pin-face">
            <img src="${SpriteGen.iconURL(sp.dex)}"
                 onerror="this.onerror=null;this.src='${SpriteGen.staticURL(sp.dex)}'">
            ${locked?'<span class="lockico">🔒</span>':''}
          </span>
          <span class="pin-tag">Nv ${locked ? a.req : s.min}</span>`;
        pin.addEventListener('click', ()=>{
          if(locked){
            pin.classList.add('shake');
            setTimeout(()=>pin.classList.remove('shake'), 350);
            Sfx.play('deny');
            App.toast(`🔒 ${a.name} requer nível de conta ${a.req}!`, 'danger');
            return;
          }
          this.travel(a.id);
        });
        layer.appendChild(pin);
      }
    }
  },

  /* ============================================================
     MAPA VISUAL — continentes orgânicos por ruído (estilo referência)
     ============================================================ */
  drawRegion(cnv, region){
    const W = cnv.width, H = cnv.height;
    const x = cnv.getContext('2d');
    const seed = region.seed;
    const areas = PokeDB.AREAS.filter(a=>a.region===region.id);

    /* --- raio de influência de cada área + pontes entre próximas --- */
    /* IMPORTANTE: pontes são coletadas em array separado — nunca dar
       push em `nodes` durante a iteração (crescimento exponencial!) */
    const nodes = [];
    const bridges = [];
    for(const a of areas){
      nodes.push({
        cx:a.pos.x*W, cy:a.pos.y*H,
        r: a.biome==='town' ? 30 : Math.min(50, 36 + a.spawns.length*2.5),
        biome:a.biome, id:a.id, isBridge:false
      });
    }
    for(let i=0;i<nodes.length;i++){
      for(let j=i+1;j<nodes.length;j++){
        const A=nodes[i], B=nodes[j];
        const d = Math.hypot(A.cx-B.cx, A.cy-B.cy);
        if(d > 90 && d < 200){
          /* istmo estreito conectando áreas próximas (como as rotas) */
          bridges.push({
            cx:(A.cx+B.cx)/2, cy:(A.cy+B.cy)/2,
            r: 13, biome:A.biome, id:'bridge', isBridge:true
          });
        }
      }
    }
    for(const b of bridges) nodes.push(b);

    /* --- paletas por bioma (tom claro/escuro p/ dithering) --- */
    const PAL = {
      town:       ['#5aa440','#4e9838'],
      forest:     ['#4e9c34','#438e2c'],
      darkforest: ['#35642a','#2d5824'],
      mountain:   ['#8d8d96','#7d7d88'],
      volcano:    ['#9a5030','#874428'],
      beach:      ['#e6d89e','#dac990'],
      desert:     ['#e2ca86','#d4bc76'],
      cave:       ['#7b7b88','#6d6d7a'],
      lake:       ['#3f88c4','#3780ba']
    };
    const rgb = hexes => hexes.map(h=>{
      const n = parseInt(h.slice(1),16);
      return [n>>16, (n>>8)&255, n&255];
    });
    const PAL_RGB = {}; for(const k in PAL) PAL_RGB[k] = rgb(PAL[k]);
    const OCEAN   = rgb(['#2c5a80'])[0];
    const OCEAN_L = rgb(['#3a74a0'])[0];
    const FOAM    = rgb(['#a8d4e4'])[0];
    const SAND    = rgb(['#ecdca8'])[0];

    /* --- campo de influência em grade de células 4px (rápido) e
           upscale nearest — coasts "chunky" como no mapa de referência --- */
    const CS = 4;
    const CW = Math.ceil(W/CS), CH = Math.ceil(H/CS);
    const bestInf = new Float32Array(CW*CH);
    const bestIdx = new Int16Array(CW*CH);
    for(let cy=0; cy<CH; cy++){
      for(let cx=0; cx<CW; cx++){
        const wx = cx*CS + CS/2, wy = cy*CS + CS/2;
        let best = -1e9, bestA = -1;
        for(let k=0;k<nodes.length;k++){
          const nd = nodes[k];
          const dx = wx-nd.cx, dy = (wy-nd.cy)*1.12;
          const noise = (fbm(wx*0.045, wy*0.045, seed)-0.5)*22;
          const infl = nd.r + noise - Math.sqrt(dx*dx+dy*dy);
          if(infl > best){ best = infl; bestA = k; }
        }
        bestInf[cy*CW+cx] = best;
        bestIdx[cy*CW+cx] = bestA;
      }
    }

    /* --- coloração por pixel a partir do campo (com dithering) --- */
    const img = x.createImageData(W, H);
    const data = img.data;
    for(let py=0; py<H; py++){
      const row = (py/CS|0)*CW;
      for(let px=0; px<W; px++){
        const gi = row + (px/CS|0);
        const best = bestInf[gi], bestA = bestIdx[gi];
        const o = (py*W+px)*4;
        let col;
        if(best <= 0){
          /* oceano: raso perto da costa, espuma na borda */
          if(best > -2.5)      col = FOAM;
          else if(best > -13)  col = OCEAN_L;
          else                 col = OCEAN;
        }else if(best < 5){
          col = SAND;          /* borda de areia em toda costa */
        }else{
          const pal = PAL_RGB[nodes[bestA].biome] || PAL_RGB.forest;
          col = (hash2i(px*3+1, py*3+7, seed) % 5 < 2) ? pal[1] : pal[0];
        }
        /* dithering sutil de brilho p/ textura */
        const dj = (hash2i(px, py, seed+99) % 7) - 3;
        data[o]   = clamp255(col[0] + dj);
        data[o+1] = clamp255(col[1] + dj);
        data[o+2] = clamp255(col[2] + dj);
        data[o+3] = 255;
      }
    }
    x.putImageData(img, 0, 0);

    /* --- decorações por área (árvores, pedras, cactos, lava, cidade) --- */
    const decoByBiome = {
      town:'town', forest:'tree', darkforest:'tree', mountain:'mtn',
      volcano:'lava', beach:'shell', desert:'cactus', cave:'mtn', lake:'none'
    };
    for(const a of areas){
      const rng = SpriteGen.mulberry32(SpriteGen.hashStr(a.id));
      const kind = decoByBiome[a.biome] || 'none';
      const n = a.biome==='town' ? 16 : Math.min(26, 8 + a.spawns.length*4);
      for(let i=0;i<n;i++){
        const px = a.pos.x*W + (rng()*2-1)*34;
        const py = a.pos.y*H + (rng()*2-1)*24;
        switch(kind){
          case 'tree':
            x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(px-1, py+2, 4, 1);
            x.fillStyle = '#256a1e'; x.fillRect(px, py-3, 2, 5);
            x.fillStyle = '#3c8a2c'; x.fillRect(px-1, py-4, 3, 3);
            break;
          case 'mtn':
            x.fillStyle = '#5c5c68';
            x.fillRect(px-2, py, 6, 1); x.fillRect(px-1, py-2, 4, 1); x.fillRect(px, py-4, 2, 1);
            x.fillStyle = '#a8a8b4'; x.fillRect(px, py-3, 1, 1);
            break;
          case 'lava':
            x.fillStyle = '#e86a20'; x.fillRect(px-1, py, 3, 2);
            x.fillStyle = '#ffd040'; x.fillRect(px, py, 1, 1);
            break;
          case 'cactus':
            x.fillStyle = '#3e7c34'; x.fillRect(px, py-2, 1, 4); x.fillRect(px-1, py-1, 1, 1); x.fillRect(px+1, py, 1, 1);
            break;
          case 'shell':
            x.fillStyle = '#c8b080'; x.fillRect(px, py, 2, 1);
            break;
          case 'town':
            x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(px-1, py+2, 5, 1);
            x.fillStyle = '#e8a050'; x.fillRect(px-1, py-1, 4, 3);
            x.fillStyle = '#c23838'; x.fillRect(px-1, py-2, 4, 1);
            x.fillStyle = '#fff';    x.fillRect(px, py, 1, 1);
            break;
        }
      }
    }

    /* --- trilhas pontilhadas da cidade p/ cada área --- */
    const town = areas.find(a=>a.biome==='town');
    if(town){
      const rng = SpriteGen.mulberry32(seed);
      x.setLineDash([5,4]);
      x.strokeStyle = 'rgba(255,246,220,.5)';
      x.lineWidth = 2;
      for(const a of areas){
        if(a === town || !a.spawns.length) continue;
        x.beginPath();
        x.moveTo(town.pos.x*W, town.pos.y*H);
        const mx = (town.pos.x+a.pos.x)/2*W + (rng()*40-20);
        const my = (town.pos.y+a.pos.y)/2*H + (rng()*40-20);
        x.quadraticCurveTo(mx, my, a.pos.x*W, a.pos.y*H);
        x.stroke();
      }
      x.setLineDash([]);
      x.font = '18px serif';
      x.fillText('⛪', town.pos.x*W-9, town.pos.y*H+6);
    }

    /* --- nome da região --- */
    x.font = 'bold 22px "Press Start 2P", monospace';
    x.fillStyle = 'rgba(0,0,0,.45)';
    x.fillText(region.name.toUpperCase(), 18, 30);
    x.fillStyle = 'rgba(255,240,200,.92)';
    x.fillText(region.name.toUpperCase(), 16, 28);
    console.log(`[MapTest] ${region.name} Rendered. First pixel R/G/B/A: ${data[0]}/${data[1]}/${data[2]}/${data[3]}`);
  },

  travel(areaId){
    this.modal.classList.add('hidden');
    Sfx.play('click');
    if(window.App) App.travel(areaId);
  }
};

/* ---------------- helpers ---------------- */
function cap(s){ return s.charAt(0).toUpperCase()+s.slice(1); }
function clamp255(v){ return v<0?0:(v>255?255:v); }
function hash2i(x, y, s){
  let h = (x*374761393 + y*668265263 + s*974711)|0;
  h = Math.imul(h ^ (h>>>13), 1274126177);
  h ^= h>>>16;
  return h>>>0;
}
function rand2(a, b, min, max){
  const f = hash2i(a|0, b|0, 0) / 4294967296;
  return min + f*(max-min);
}
/* value noise + fBm (3 oitavas) p/ costas irregulares */
function vnoise(x, y, seed){
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x-xi, yf = y-yi;
  const h = (a,b)=> hash2i(a, b, seed)/4294967296;
  const u = xf*xf*(3-2*xf), v = yf*yf*(3-2*yf);
  const t = (a,b,c,d)=> (a*(1-u)+b*u)*(1-v) + (c*(1-u)+d*u)*v;
  return t(h(xi,yi), h(xi+1,yi), h(xi,yi+1), h(xi+1,yi+1));
}
function fbm(x, y, seed){
  return vnoise(x, y, seed)*0.6
       + vnoise(x*2.17, y*2.17, seed+7)*0.25
       + vnoise(x*4.31, y*4.31, seed+13)*0.15;
}

window.MapUI = MapUI;
})();
