/* ============================================================
   Smoke test headless: executa o GameEngine em Node com shims
   de Canvas/DOM e simula gameplay real.
   ============================================================ */

/* ---------- Shims universais ---------- */
function anyFn(){
  const f = function(){ return proxy; };
  const proxy = new Proxy(f, {
    get: (t, p)=>{ if(p===Symbol.toPrimitive) return ()=>0; if(p==='length') return 0; return proxy; },
    apply: ()=>proxy,
    set: ()=>true
  });
  return proxy;
}
function makeCanvasShim(){
  return {
    width:300, height:300, style:{},
    getContext: ()=>anyFn(),
    getBoundingClientRect: ()=>({width:800, height:480, left:0, top:0}),
    addEventListener: ()=>{},
    classList:{add(){},remove(){},toggle(){}}
  };
}
global.window = { addEventListener: ()=>{}, removeEventListener: ()=>{} };
global.document = { createElement: ()=>makeCanvasShim() };
let rafCbs = [];
global.requestAnimationFrame = (cb)=>{ rafCbs.push(cb); return 0; };
global.addEventListener = ()=>{};
const realConsoleError = console.error;
let engineErrors = [];
console.error = (...a)=>{ engineErrors.push(a.map(String).join(' ')); };

/* ---------- Módulos na ordem ---------- */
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

/* ---------- Helpers ---------- */
const assert = (cond, msg)=>{
  if(cond){ console.log('  ✓ ' + msg); }
  else{ process.stderr.write('  ✗ FALHOU: ' + msg + '\n'); process.exitCode = 1; }
};
const allEngines = [];
function makeGame(save, opts){
  const g = new GameEngineCls();
  allEngines.push(g);
  g.boot(makeCanvasShim(), save, Object.assign({logHook:()=>{}, toastHook:()=>{}}, opts||{}));
  return g;
}
function stopAll(){
  for(const g of allEngines) g.stop();
  /* drena callbacks pendentes (motores parados saem sem re-registrar) */
  const cbs = rafCbs; rafCbs = [];
  const t = performance.now();
  for(const cb of cbs) cb(t);
}
/* RAF com timestamps determinísticos (dt fixo por frame) */
function runFrames(seconds, dtMs){
  const steps = Math.ceil(seconds*1000/dtMs);
  const t0 = performance.now();
  for(let i=0;i<steps;i++){
    const cbs = rafCbs; rafCbs = [];
    if(!cbs.length) break;
    for(const cb of cbs) cb(t0 + i*dtMs);
  }
}
function tickRealtime(g, seconds){
  const dt = 1/60;
  for(let i=0;i<seconds*60;i++){ g.update(dt); g.render(); }
}

/* ============================================================
   TESTE 1 — ciclo completo: spawn → batalha → captura
   ============================================================ */
console.log('\n== TESTE 1: ciclo spawn → batalha → captura ==');
{
  const save = PokeDB.startSave('Testador', 'charmander');
  save.vipUntil = Date.now() + 24*60*60*1000;
  save.settings.autoHunt = true;
  save.settings.autoCapture = true;
  let savedData = null;
  const g = makeGame(save, { saveHook:(data)=>{ savedData = data; } });
  g.spawnT = 0.2;

  tickRealtime(g, 4);
  assert(g.wild !== null || g.fainted.length > 0, 'selvagem apareceu');
  tickRealtime(g, 8);
  assert(g.player.stats.kills >= 1, `vitórias registradas (${g.player.stats.kills})`);
  tickRealtime(g, 12);
  const total = g.player.team.length + g.player.box.length;
  assert(total >= 2, `captura concluída (equipe+caixa = ${total})`);
  assert(g.player.stats.captures >= 1, `capturas registradas (${g.player.stats.captures})`);
  assert(g.player.gold > 500, `ouro acumulado (${g.player.gold})`);
  const json = JSON.stringify(g.getSaveData());
  assert(json.length > 100, 'save serializa (' + json.length + ' bytes)');
  const reparsed = JSON.parse(json);
  assert(reparsed.team.length >= 1, 'save contém equipe');
  assert(reparsed.settings && typeof reparsed.settings.autoHunt === 'boolean', 'settings persistidos');
  g.stop();
}

/* ============================================================
   TESTE 2 — captura forçada (master ball) + timeline completa
   ============================================================ */
console.log('\n== TESTE 2: animação de captura (master ball) ==');
{
  const save = PokeDB.startSave('Teste2', 'squirtle');
  save.settings.autoHunt = false;
  save.settings.autoCapture = false;
  save.inv.masterball = 1;
  const g = makeGame(save);
  g.spawnT = 0.1;
  tickRealtime(g, 1.5);
  if(!g.wild){ g.spawnWild(); } /* estado=encounter */
  assert(!!g.wild, 'selvagem em campo');
  g.wild.hp = 1;
  const before = g.inv.masterball;
  assert(g.throwBall('masterball') === true, 'arremesso aceito');
  assert(g.inv.masterball === before-1, 'bola consumida');
  assert(g.state === 'capture', 'estado = capture');
  tickRealtime(g, 6.5);
  assert(g.capt === null, 'timeline concluída');
  assert(g.player.team.length + g.player.box.length >= 2, 'pokémon capturado (master ball)');
  g.stop();
}

/* ============================================================
   TESTE 3 — evolução
   ============================================================ */
console.log('\n== TESTE 3: evolução ==');
{
  const save = PokeDB.startSave('Teste3', 'charmander');
  const g = makeGame(save);
  const act = g.activeMon();
  act.lvl = 16;
  assert(g.canEvolve(), 'pode evoluir no Nv 16');
  assert(g.evolveActive() === true, 'evolução iniciada');
  assert(g.state === 'evolve', 'estado = evolve');
  tickRealtime(g, 3);
  assert(act.sp === 'charmeleon', `evoluiu (${act.sp})`);
  assert(g.player.stats.evolutions === 1, 'estatística de evolução');
  assert(g.state === 'roam', 'voltou ao roam');
  /* Eevee: evolução múltipla */
  const ee = PokeDB.makeMon('eevee', 30, false);
  g.player.team.push(ee);
  g.setActive(ee.uid);
  assert(g.canEvolve(), 'eevee pode evoluir no Nv 30');
  assert(g.evolveActive(), 'evolução do eevee iniciada');
  tickRealtime(g, 3);
  assert(['vaporeon','jolteon','flareon'].includes(ee.sp), `eevee evoluiu para ${ee.sp}`);
  g.stop();
}

/* ============================================================
   TESTE 4 — mapa, desbloqueio por nível e viagem
   ============================================================ */
console.log('\n== TESTE 4: mapa e viagem ==');
{
  const save = PokeDB.startSave('Teste4', 'bulbasaur');
  const g = makeGame(save);
  assert(g.travelToArea('mont_inferno') === false, 'área bloqueada por nível');
  g.player.level = 50;
  assert(g.travelToArea('mont_inferno') === true, 'viagem autorizada');
  tickRealtime(g, 1);
  assert(g.area.id === 'mont_inferno', `chegou em ${g.area.id}`);
  assert(g.area.biome === 'volcano', 'bioma vulcão');
  g.spawnT = 0.1;
  tickRealtime(g, 3);
  assert(g.wild !== null || g.fainted.length > 0, 'caça funciona no novo bioma');
  g.player.level = 1100; /* Distorção req 1100 */
  assert(g.travelToArea('distorcao') === true, 'Sinnoh desbloqueado');
  tickRealtime(g, 1);
  assert(g.area.id === 'distorcao', 'chegou na Distorção Dimensional');
  g.stop();
}

/* ============================================================
   TESTE 5 — poção, derrota, Centro Pokémon e equipe
   ============================================================ */
console.log('\n== TESTE 5: itens, derrota, centro, equipe ==');
{
  const save = PokeDB.startSave('Teste5', 'charmander');
  const g = makeGame(save);
  const act = g.activeMon();
  act.hp = 10;
  const before = g.inv.potion;
  g.usePotion('potion');
  assert(g.inv.potion === before-1, 'poção consumida');
  assert(act.hp > 10, 'HP curado');
  /* derrota sincrona via applyDamage */
  act.hp = 1;
  g.applyDamage('wild',
    {key:'rattata', lvl:5, name:'Rattata'}, {atk:999},
    {n:'Investida', t:'normal', pow:40},
    {sp:'charmander', name:'Charmander'}, 'Rattata', 'Charmander');
  assert(act.hp <= 0 || g.state === 'center', 'derrota detectada');
  tickRealtime(g, 3.5); /* centerT + fade + cura */
  assert(g.area.biome === 'town', `voltou ao Centro (${g.area.id})`);
  assert(g.player.team.every(m=>m.hp === PokeDB.monStats(m).maxHp), 'equipe totalmente curada');
  /* troca de ativo + release */
  g.player.team.push(PokeDB.makeMon('pidgey', 8, false));
  g.setActive(g.player.team[1].uid);
  assert(g.activeMon().sp === 'pidgey', 'troca de Pokémon ativo');
  const goldBefore = g.player.gold;
  assert(g.releaseMon(g.player.team[1].uid) === true, 'solta Pokémon');
  assert(g.player.gold > goldBefore, 'ouro de release');
  assert(g.player.team.length === 1, 'equipe de volta a 1');
  g.stop();
}

/* ============================================================
   TESTE 6 — demo da tela de login (silenciosa e estável)
   ============================================================ */
console.log('\n== TESTE 6: modo demo (fundo do login) ==');
{
  const demoSave = PokeDB.startSave('Demo', 'charmander');
  demoSave.area = 'praia_azure';
  demoSave.inv = {pokeball:999, greatball:999, ultraball:99, masterball:9, potion:99, superpotion:99};
  const g = makeGame(demoSave, {demo:true});
  g.spawnT = 0.2;
  tickRealtime(g, 15);
  assert(g.player.team.length + g.player.box.length >= 1, 'demo roda sem crashes');
  assert(g.demo === true, 'flag demo ativa');
  g.stop();
}

/* ============================================================
   TESTE 7 — geradores procedurais offline + efeitos de tipo
   ============================================================ */
console.log('\n== TESTE 7: geradores procedurais (offline) ==');
{
  assert(!!SpriteGen.proceduralSprite('pikachu', false), 'fallback procedural de Pokémon');
  assert(!!SpriteGen.getTile('forest', 'grass', 0), 'tile de grama');
  assert(!!SpriteGen.getTile('beach', 'water', 2), 'tile de água animada');
  assert(!!SpriteGen.getTile('volcano', 'lava', 1), 'tile de lava');
  assert(!!SpriteGen.getTile('cave', 'cavewall', 0), 'parede de caverna');
  assert(!!SpriteGen.getDecor('forest', 'tree', 0), 'árvore');
  assert(!!SpriteGen.getDecor('desert', 'cactus', 0), 'cacto');
  assert(!!SpriteGen.getDecor('forest', 'tallgrass', 1), 'mato alto (2 frames)');
  assert(!!SpriteGen.getTrainer('down', 'walk', 0), 'treinador andando');
  assert(!!SpriteGen.getTrainer('side', 'throw', 0), 'treinador arremessando');
  assert(!!SpriteGen.getTrainer('up', 'idle', 1), 'treinador de costas');
  assert(!!SpriteGen.getBall('ultraball', 3) && !!SpriteGen.getBall('ultraball', 8), 'pokéballs');
  assert(!!SpriteGen.getDecor('town', 'building', 0), 'Centro Pokémon');
  /* todos os tipos de ataque */
  const types = Object.keys(PokeDB.TYPE_COLORS);
  for(const t of types) PFX.typeAttack(t, {x:10, y:10}, {x:60, y:40}, ()=>{});
  for(let i=0;i<60;i++) PFX.update(1/60, null);
  PFX.renderTexts(anyFn());
  PFX.render(anyFn());
  assert(true, `todos os ${types.length} tipos de efeito executam sem erro`);
  /* ambientes */
  for(const biome of ['forest','darkforest','volcano','beach','desert','cave','lake','town','mountain']){
    for(let i=0;i<120;i++) PFX.update(1/60, {biome, night:i>60, view:{x:0,y:0,w:300,h:200}});
  }
  PFX.render(anyFn());
  assert(true, 'partículas ambientes de todos os biomas ok');
}

/* ============================================================
   TESTE 8 — loop RAF real com dt determinístico
   ============================================================ */
console.log('\n== TESTE 8: loop RAF real ==');
{
  stopAll();
  const save = PokeDB.startSave('Teste8', 'squirtle');
  save.settings.autoHunt = true;
  save.settings.autoCapture = true;
  const g = makeGame(save);
  assert(rafCbs.length === 1, 'loop RAF vivo (1 callback pendente)');
  g.spawnT = 0.2;
  runFrames(20, 16.7); /* ~20s de jogo a 60fps */
  assert(g.timeSec > 18, `tempo de jogo avançou (${g.timeSec.toFixed(1)}s)`);
  assert(g.player.stats.kills >= 1, `caça automática funcionou (${g.player.stats.kills} vitórias)`);
  assert(rafCbs.length === 1, 'callback re-registrado a cada frame');
  g.stop();
  stopAll();
  assert(rafCbs.length === 0, 'stop() encerra o loop');
}

/* ============================================================
   TESTE 9 — Market, Shop e RMT (economia)
   ============================================================ */
console.log('\n== TESTE 9: Market / Shop / RMT ==');
{
  stopAll();
  const save = PokeDB.startSave('Teste9', 'charmander');
  save.inv.pokeball = 5;
  save.diamonds = 100;
  const g = makeGame(save);

  /* Market: vende inventário por ouro */
  const goldBefore = g.player.gold;
  const sale = g.sellItem('pokeball', 2);
  assert(sale.ok === true, 'Market aceita a venda');
  assert(g.inv.pokeball === 3, 'Market remove os itens vendidos');
  assert(g.player.gold === goldBefore + 100, `Market paga ${sale.total} de ouro`);
  const invalidSale = g.sellItem('pokeball', 99);
  assert(invalidSale.ok === false, 'Market bloqueia quantidade inexistente');
  assert(g.inv.pokeball === 3 && g.player.gold === goldBefore + 100, 'venda inválida não altera o saldo');

  /* Shop: compra item e decorativo por diamantes */
  const shopItem = g.buyShopItem('pokeball_pack');
  assert(shopItem.ok === true, 'Shop compra item premium');
  assert(g.inv.pokeball === 8, 'item premium vai para a mochila');
  assert(g.player.diamonds === 70, 'Shop debita diamantes');
  const cosmetic = g.buyShopItem('cap_dourado');
  assert(cosmetic.ok === true, 'Shop compra decorativo');
  assert(g.player.cosmetics.cap_dourado === 1, 'decorativo entra na coleção');
  assert(g.player.diamonds === 35, 'Shop debita o preço do decorativo');
  assert(g.buyShopItem('cap_dourado').ok === false, 'decorativo não pode ser comprado duas vezes');

  /* RMT: conversão 1:1 e taxa de 10% */
  const quote = g.quoteRMT('buy', 100);
  assert(quote.ok === true && quote.gross === 100, 'cotação RMT usa conversão 1:1');
  assert(quote.fee === 10 && quote.total === 110, 'compra soma a taxa de 10%');
  const buy = g.buyDiamondsWithCash(50);
  assert(buy.ok === true && g.player.diamonds === 85, 'compra RMT credita diamantes');
  assert(buy.quote.fee === 5 && buy.quote.total === 55, 'compra RMT calcula a taxa');
  const cashOut = g.sellDiamondsForCash(30);
  assert(cashOut.ok === true && g.player.diamonds === 55, 'venda RMT debita diamantes');
  assert(cashOut.quote.fee === 3 && cashOut.quote.net === 27, 'venda RMT retém 10% para o jogo');
  assert(cashOut.order.status === 'pending', 'pedido de saque fica pendente');

  const persisted = g.getSaveData();
  assert(persisted.diamonds === 55, 'save persiste diamantes');
  assert(persisted.cosmetics && persisted.cosmetics.cap_dourado === 1, 'save persiste decorativos');
  assert(Array.isArray(persisted.rmtOrders) && persisted.rmtOrders.length === 2, 'save persiste histórico RMT');
  g.stop();
}

/* ============================================================
   TESTE 10 — VIP, captura automática e eventos globais
   ============================================================ */
console.log('\n== TESTE 10: VIP / automações / eventos ==');
{
  stopAll();
  const save = PokeDB.startSave('Teste10', 'charmander');
  save.diamonds = 100;
  save.settings.autoCapture = true;
  save.settings.autoBallChoice = 'greatball';
  save.inv.greatball = 5;
  const g = makeGame(save);

  /* conta sem VIP não pode capturar automaticamente */
  const nearBody = (uid, shiny)=>({
    uid, key:'pidgey', shiny, lvl:5, name:'Pidgey',
    x:g.trainer.x, y:g.trainer.y, t:0, absorb:0, rot:0, hp:1, maxHp:10
  });
  g.fainted = [nearBody('normal-body', false)];
  g.updateAutos(0.016);
  assert(g.state === 'roam' && g.inv.greatball === 5, 'captura automática bloqueada sem VIP');
  assert(g.setSetting('autoCapture', true) === false, 'API também bloqueia auto-captura sem VIP');

  /* compra VIP e habilita captura automática shiny-only */
  const vip = g.buyShopItem('vip_7');
  assert(vip.ok === true && g.player.diamonds === 95, 'Shop compra pacote VIP de 7 dias por 5 diamantes');
  assert(g.player.vipUntil > Date.now() + 6.99*24*60*60*1000, 'VIP concede 7 dias');
  assert(g.hasVip() === true, 'conta VIP é reconhecida');
  assert(g.setSetting('autoCapture', true) === true, 'VIP pode habilitar auto-captura');
  g.setSetting('shinyOnly', true);
  g.setSetting('autoBallChoice', 'greatball');
  g.fainted = [nearBody('normal-body-2', false)];
  g.updateAutos(0.016);
  assert(g.state === 'roam' && g.inv.greatball === 5, 'auto-captura shiny-only ignora Pokémon normal');
  g.fainted = [nearBody('shiny-body', true)];
  g.updateAutos(0.016);
  assert(g.state === 'capture' && g.inv.greatball === 4, 'auto-captura usa a bola escolhida no shiny');

  /* multiplicadores dos eventos globais */
  g.capt = null; g.state = 'roam';
  g.setGlobalEvents({active:{
    xp:{percent:50}, loot:{percent:100}, catch:{percent:100}, shiny:{percent:200}
  }});
  assert(g.eventMultiplier('xp') === 1.5, 'evento +XP aplica 50%');
  assert(g.eventMultiplier('loot') === 2, 'evento +Loot aplica 100%');
  assert(g.eventMultiplier('catch') === 2, 'evento +Catch aplica 100%');
  assert(g.eventMultiplier('shiny') === 3, 'evento +Shiny aplica 200%');

  /* +Catch aumenta a chance calculada */
  const captureTarget = nearBody('capture-target', false);
  captureTarget.key = 'onix';
  g.setGlobalEvents({active:{}});
  g.beginCapture('pokeball', captureTarget, 'fainted');
  const normalChance = g.capt.chance;
  g.capt = null; g.state = 'roam';
  g.setGlobalEvents({active:{catch:{percent:100}}});
  g.beginCapture('pokeball', captureTarget, 'fainted');
  const eventChance = g.capt.chance;
  assert(eventChance > normalChance, 'evento +Catch aumenta a chance de captura');

  /* +Loot aumenta a chance e entrega um item */
  const potionBefore = g.inv.potion || 0;
  const realRandom = Math.random;
  try{
    Math.random = ()=>0;
    const loot = g.handleDefeatLoot({key:'pidgey'});
    assert(loot && loot.key === 'potion', 'evento +Loot entrega item do catálogo');
  }finally{
    Math.random = realRandom;
  }
  assert((g.inv.potion || 0) === potionBefore + 1, 'loot entra no inventário');

  const persisted = g.getSaveData();
  assert(persisted.vipUntil === g.player.vipUntil, 'save persiste VIP');
  assert(persisted.settings.autoBallChoice === 'greatball' && persisted.settings.shinyOnly === true, 'save persiste automações VIP');
  g.stop();
}

/* ============================================================
   TESTE 11 — itens especiais do Admin
   ============================================================ */
console.log('\n== TESTE 11: itens especiais ==');
{
  stopAll();
  const save = PokeDB.startSave('Teste11', 'charmander');
  save.settings.autoHunt = false;
  save.inv.rare_candy = 2;
  save.inv.hot_chocolate = 1;
  const g = makeGame(save);
  const normal = {key:'onix', shiny:false, hp:1, maxHp:100};
  const shiny = {key:'onix', shiny:true, hp:1, maxHp:100};

  g.settings.daylight = 'day';
  assert(g.ballMultiplier('night_ball') === 10, 'Night Ball usa 10x durante o dia');
  g.settings.daylight = 'night';
  assert(g.ballMultiplier('night_ball') === 64, 'Night Ball usa 64x à noite');
  assert(g.captureChanceFor('masterball', normal, 'fainted') === 1, 'Master Ball captura Pokémon normal com 100%');
  assert(g.captureChanceFor('garden_ball', shiny, 'fainted') === 1, 'Jardim Ball captura shiny com 100%');
  assert(g.captureChanceFor('masterball', shiny, 'fainted') < 1, 'Master Ball não substitui a garantia shiny da Jardim Ball');
  assert(!PokeDB.SHOP_ITEMS.masterball, 'Master Ball foi removida das lojas premium');

  const active = g.activeMon();
  const oldLevel = active.lvl;
  const candy = g.useItem('rare_candy');
  assert(candy.ok === true && active.lvl === oldLevel + 1, 'Rare Candy aumenta o Pokémon ativo em +1 nível');
  assert(g.inv.rare_candy === 1, 'Rare Candy é consumida');

  const chocolate = g.useItem('hot_chocolate');
  assert(chocolate.ok === true && g.inv.hot_chocolate === 0, 'Hot Chocolate é consumida');
  assert(g.hotChocolateRemainingMs() > 9.9*60*1000 && g.hotChocolateRemainingMs() <= 10*60*1000,
    'Hot Chocolate dura 10 minutos');
  assert(Math.abs(g.shinyMultiplier() - 4) < 0.0001, 'Hot Chocolate aumenta shiny em 300% (x4)');
  const specialSave = g.getSaveData();
  assert(specialSave.v === 5 && specialSave.hotChocolateUntil === g.player.hotChocolateUntil,
    'save v5 persiste o buff do Hot Chocolate');
  g.stop();
}

console.error = realConsoleError;
if(engineErrors.length){
  process.stderr.write('\n✗ ERROS CAPTURADOS DO MOTOR:\n');
  for(const e of engineErrors.slice(0,10)) process.stderr.write('  ' + e.split('\n').slice(0,4).join('\n  ') + '\n');
  process.exitCode = 1;
}else{
  console.log('\n✓ Nenhum erro no motor durante toda a simulação.');
}
console.log(process.exitCode ? '\n✗ SMOKE TEST FALHOU' : '\n✓ SMOKE TEST COMPLETO: 11/11 cenários executados');
