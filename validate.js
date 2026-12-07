/* Validação de integridade dos dados (roda em Node) */
global.window = {};
require('../src/data/pokemonDB.js');
const D = global.window.PokeDB;

let errors = 0;
const err = (m)=>{ console.error('ERRO:', m); errors++; };

/* 1. Todas as espécies de spawns existem */
for(const a of D.AREAS){
  for(const s of a.spawns){
    if(!D.sp(s.sp)) err(`Área ${a.id}: espécie inexistente "${s.sp}"`);
  }
}
/* 2. Evoluções apontam para espécies existentes */
for(const key in D.SPECIES){
  const sp = D.SPECIES[key];
  const evos = Array.isArray(sp.evoTo) ? sp.evoTo : (sp.evoTo ? [sp.evoTo] : []);
  for(const e of evos) if(!D.SPECIES[e]) err(`${key}: evolução inexistente "${e}"`);
}
/* 3. movesFor funciona para todas as espécies */
for(const key in D.SPECIES){
  try{
    const moves = D.movesFor(D.SPECIES[key]);
    if(!moves.length) err(`${key}: sem movimentos`);
    for(const mk of moves) if(!D.MOVES[mk]) err(`${key}: movimento inexistente "${mk}"`);
  }catch(e){ err(`${key}: movesFor falhou — ${e.message}`); }
}
/* 4. Conquistas rodam sem erro com um save mock */
const mockSave = D.startSave('Teste', 'charmander');
mockSave.stats.kills = 999; mockSave.stats.captures = 999;
mockSave.stats.shinyCaptures = 1; mockSave.stats.evolutions = 99;
mockSave.gold = 99999; mockSave.level = 999; mockSave.team = Array.from({length:6}, (_,i)=>D.makeMon('pikachu', 5+i));
for(let i=0;i<35;i++) mockSave.dex.caught['sp'+i] = 1;
for(const a of D.ACH){
  try{ a.check(mockSave); }catch(e){ err(`Conquista ${a.id}: check falhou — ${e.message}`); }
}
/* 5. monStats coerente */
const st = D.monStats({sp:'charizard', lvl:50});
if(!(st.maxHp > 0 && st.atk > 0)) err('monStats inválido');
/* 6.xpToNext crescente */
if(D.xpToNext(10) <= D.xpToNext(5)) err('curva de XP inválida');
/* 7. Áreas: todas as regiões têm cidade (Centro Pokémon) */
for(const r of D.REGIONS){
  if(!D.AREAS.some(a=>a.region===r.id && a.biome==='town')) err(`Região ${r.id} sem cidade`);
}
/* 8. Cada região tem áreas de caça */
for(const r of D.REGIONS){
  const hunt = D.AREAS.filter(a=>a.region===r.id && a.spawns.length);
  if(!hunt.length) err(`Região ${r.id} sem áreas de caça`);
  console.log(`Região ${r.name}: ${hunt.length} áreas de caça, req Nv ${r.req}`);
}
/* 9. Catálogo premium válido */
for(const [id, offer] of Object.entries(D.SHOP_ITEMS)){
  if(!offer.name || !offer.desc) err(`Shop "${id}": nome/descrição ausente`);
  if(!Number.isInteger(offer.diamondPrice) || offer.diamondPrice <= 0) err(`Shop "${id}": preço de diamantes inválido`);
  if(offer.kind === 'item' && !D.ITEMS[offer.target]) err(`Shop "${id}": item alvo inexistente`);
  if(offer.kind === 'cosmetic' && !offer.target) err(`Shop "${id}": alvo do decorativo ausente`);
  if(offer.kind === 'vip' && !D.VIP_PACKS[offer.target]) err(`Shop "${id}": pacote VIP alvo inexistente`);
  if(!['item','cosmetic','vip'].includes(offer.kind)) err(`Shop "${id}": tipo inválido`);
}
/* 10. Configuração RMT válida */
if(!D.RMT_CONFIG || D.RMT_CONFIG.rate !== 1) err('RMT: conversão deve ser 1:1');
if(!D.RMT_CONFIG || D.RMT_CONFIG.taxRate !== 0.10) err('RMT: taxa deve ser 10%');
/* 11. Itens especiais e mercado P2P */
if(D.SHOP_ITEMS.masterball) err('Shop: Master Ball não pode estar disponível para compra');
if(!D.ITEMS.masterball || D.ITEMS.masterball.buyable !== false) err('Master Ball precisa estar bloqueada para compra');
if(!D.ITEMS.night_ball || D.ITEMS.night_ball.nightMult !== 64 || D.ITEMS.night_ball.dayMult !== 10) err('Night Ball: multiplicadores inválidos');
if(!D.ITEMS.garden_ball || !D.ITEMS.garden_ball.guaranteeShiny) err('Jardim Ball: garantia shiny ausente');
if(!D.ITEMS.masterball || !D.ITEMS.masterball.guaranteeNormal) err('Master Ball: garantia normal ausente');
if(!D.ITEMS.rare_candy || D.ITEMS.rare_candy.level !== 1) err('Rare Candy: ganho de nível inválido');
if(!D.ITEMS.hot_chocolate || D.ITEMS.hot_chocolate.durationMinutes !== 10 || D.ITEMS.hot_chocolate.shinyBonusPercent !== 300) err('Hot Chocolate: duração/bônus inválidos');
if(!D.P2P_CONFIG || D.P2P_CONFIG.goldTaxRate !== 0.02 || D.P2P_CONFIG.diamondsTaxRate !== 0) err('P2P: taxas inválidas');
/* 12. Pacotes VIP e eventos globais */
const expectedVip = {vip_7:[7,5], vip_15:[15,20], vip_30:[30,80]};
for(const [id, expected] of Object.entries(expectedVip)){
  const pack = D.VIP_PACKS[id];
  if(!pack) err(`VIP: pacote ${id} ausente`);
  else if(pack.days !== expected[0] || pack.diamondPrice !== expected[1]) err(`VIP: preço/duração inválido em ${id}`);
}
for(const type of ['xp','loot','catch','shiny']) if(!D.EVENT_TYPES[type]) err(`Eventos: tipo ${type} ausente`);
if(!D.LOOT_TABLE || !(D.LOOT_TABLE.dropChance > 0)) err('Eventos: tabela de loot inválida');
for(const drop of (D.LOOT_TABLE.items || [])) if(!D.ITEMS[drop.key]) err(`Loot: item ${drop.key} inexistente`);
console.log(`\nTotal de espécies: ${Object.keys(D.SPECIES).length}`);
console.log(`Total de áreas: ${D.AREAS.length}`);
console.log(errors ? `\n${errors} ERROS ENCONTRADOS` : '\n✓ TODOS OS DADOS VÁLIDOS');
process.exit(errors ? 1 : 0);
