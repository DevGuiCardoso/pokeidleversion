/* ============================================================
   Teste do mapa: renderiza drawRegion com ImageData REAL e
   confere cobertura de terra, oceano e contagem de pins.
   ============================================================ */

/* ---- shims ---- */
global.window = { addEventListener: ()=>{}, removeEventListener: ()=>{} };

function make2d(W, H){
  const store = {img:null};
  return {
    canvas:{width:W, height:H},
    get stored(){ return store.img; },
    createImageData:(w,h)=>({width:w, height:h, data:new Uint8ClampedArray(w*h*4)}),
    putImageData:(img)=>{ store.img = img; },
    getImageData:()=>store.img,
    fillRect(){}, setLineDash(){}, beginPath(){}, moveTo(){}, lineTo(){},
    quadraticCurveTo(){}, stroke(){}, fill(){}, closePath(){}, arc(){}, ellipse(){},
    fillText(){}, save(){}, restore(){}, translate(){}, scale(){}, rotate(){},
    drawImage(){}, clearRect(){},
    set font(v){ store.font = v; }, get font(){ return store.font; },
    set fillStyle(v){ store.fillStyle = v; }, get fillStyle(){ return store.fillStyle; },
    set strokeStyle(v){}, set lineWidth(v){}, set globalAlpha(v){}, set globalCompositeOperation(v){},
    set imageSmoothingEnabled(v){}, set filter(v){},
    createLinearGradient:()=>({addColorStop(){}}),
    createRadialGradient:()=>({addColorStop(){}})
  };
}
function makeCanvasEl(W, H){
  const ctx = make2d(W, H);
  const el = {
    width:W, height:H, style:{},
    children:[], classList:{add(){},remove(){},toggle(){}},
    getContext:()=>ctx,
    addEventListener(type, fn){ (el._handlers[type] = el._handlers[type]||[]).push(fn); },
    _handlers:{}
  };
  return el;
}
function makePinEl(){
  return {
    style:{}, className:'', title:'', innerHTML:'',
    children:[], classList:{add(){},remove(){},toggle(){}},
    addEventListener(type, fn){ this._click = fn; },
    _click:null
  };
}
const created = [];
global.document = {
  createElement:(tag)=>{
    const el = tag==='canvas' ? makeCanvasEl(880, 560) : makePinEl();
    created.push(el);
    return el;
  },
  querySelector:()=>null
};

/* ---- módulos ---- */
require('../src/data/pokemonDB.js');
global.PokeDB = global.window.PokeDB;
global.Sfx = { play(){} };
require('../src/engine/SpriteGenerator.js');
global.SpriteGen = global.window.SpriteGen;
require('../src/engine/ParticleSystem.js');
global.PFX = global.window.PFX;
global.window.Game = { getHUD:()=>({trainer:{level:1000}, areaId:'rota_1'}) };
global.App = { toast(){}, travel(){}, };
require('../src/ui/MapManager.js');
const MapUI = global.window.MapUI;

let failed = 0;
const assert = (cond, msg)=>{
  if(cond){ console.log('  ✓ ' + msg); }
  else{ console.error('  ✗ FALHOU: ' + msg); failed++; }
};

console.log('\n== TESTE DO MAPA MUNDIAL ==');
MapUI.init();
MapUI.modal = { classList:{add(){},remove(){},toggle(){}, contains:()=>false} };
MapUI.body = { innerHTML:'', querySelector:()=>makeCanvasEl(880,560), querySelectorAll:()=>[] };

for(const region of PokeDB.REGIONS){
  const cnv = makeCanvasEl(880, 560);
  const t0 = Date.now();
  MapUI.drawRegion(cnv, region);
  const dt = Date.now()-t0;
  const stored = cnv.getContext('2d').stored;
  if(stored){
    const d = stored.data;
    let ocean = 0, foam = 0, land = 0;
    for(let i=0;i<d.length;i+=4){
      const r=d[i], g=d[i+1], b=d[i+2];
      if(b > r+30 && b > 100) { if(r>140) foam++; else ocean++; }    // oceano/lago
      else if(g > r+20 && g > b+20) land++;                          // verde (grama)
      else if(r>200 && g>200 && b>200) land++;                       // claro (areia)
      else if(r>120 && g>110 && b<100) land++;                       // areia
      else if(Math.abs(r-g)<25 && Math.abs(g-b)<25 && r>100) land++; // cinza (montanha)
      else if(r>120 && r>g+30 && g>b) land++;                        // vulcão
      else land++;
    }
    const total = d.length/4;
    const landPct = land/total*100;
    assert(landPct > 6 && landPct < 75, `${region.name}: terra ${landPct.toFixed(1)}% · oceano ${((ocean/total)*100).toFixed(1)}% · render ${dt}ms`);
  }else{
    assert(false, `${region.name}: putImageData não foi chamado`);
  }
}

/* pins: 1 por espécie de spawn (exceto cidades) */
MapUI.filterType = 'all'; MapUI.filterSearch = '';
for(const region of PokeDB.REGIONS){
  const areas = PokeDB.AREAS.filter(a=>a.region===region.id);
  const expected = areas.filter(a=>a.biome!=='town').reduce((n,a)=>n+a.spawns.length, 0);
  const layer = { innerHTML:'', children:[], appendChild(c){ this.children.push(c); } };
  MapUI.renderPins(layer, areas, 2000, 'nenhuma');
  assert(layer.children.length === expected,
    `${region.name}: ${layer.children.length} pins (esperado ${expected})`);
  const withTag = layer.children.filter(p=>p.innerHTML.includes('pin-tag')).length;
  assert(withTag === layer.children.length, `${region.name}: todos os pins têm tag "Nv X"`);
}

/* filtro apaga pins não correspondentes */
MapUI.filterType = 'fire';
{
  const areas = PokeDB.AREAS.filter(a=>a.region==='kanto');
  const layer = { innerHTML:'', children:[], appendChild(c){ this.children.push(c); } };
  MapUI.renderPins(layer, areas, 2000, 'nenhuma');
  const lit = layer.children.filter(p=>!p.className.includes('filtered')).length;
  const fireSpawns = areas.filter(a=>a.biome!=='town')
    .reduce((n,a)=>n+a.spawns.filter(s=>PokeDB.sp(s.sp).types.includes('fire')).length, 0);
  assert(lit === fireSpawns, `filtro de Fogo: ${lit} pins acesos (esperado ${fireSpawns})`);
}
MapUI.filterType = 'all';

/* locked: nível baixo => todos pinned com cadeado */
{
  const areas = PokeDB.AREAS.filter(a=>a.region==='johto');
  const layer = { innerHTML:'', children:[], appendChild(c){ this.children.push(c); } };
  MapUI.renderPins(layer, areas, 1, 'nenhuma');
  const locked = layer.children.filter(p=>p.className.includes('locked')).length;
  assert(locked === layer.children.length, 'Johto no nível 1: todos os pins com cadeado');
}

console.log(failed ? `\n✗ ${failed} FALHAS NO MAPA` : '\n✓ MAPA MUNDIAL OK (continentes + pins)');
process.exit(failed ? 1 : 0);
