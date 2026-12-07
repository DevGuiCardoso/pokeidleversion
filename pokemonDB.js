/* ============================================================
   POKÉ-IDLE RPG — BANCO DE DADOS
   Espécies, movimentos, tipos, áreas, regiões, itens, conquistas
   ============================================================ */
(function(){
'use strict';

/* ---------------- Tipos e cores ---------------- */
const TYPE_COLORS = {
  normal:'#A8A878', fire:'#F08030', water:'#6890F0', grass:'#78C850',
  electric:'#E8C030', ice:'#78C8C8', fighting:'#C03028', poison:'#A040A0',
  ground:'#E0C068', flying:'#A890F0', psychic:'#F85888', bug:'#A8B820',
  rock:'#B8A038', ghost:'#705898', dragon:'#7038F8', dark:'#705848',
  steel:'#B8B8D0', fairy:'#EE99AC'
};

/* Tabela de efetividade (apenas entradas != 1) */
const CHART = {
  fire:    {grass:2, ice:2, bug:2, steel:2, fire:.5, water:.5, rock:.5, dragon:.5},
  water:   {fire:2, ground:2, rock:2, water:.5, grass:.5, dragon:.5},
  grass:   {water:2, ground:2, rock:2, fire:.5, grass:.5, poison:.5, flying:.5, bug:.5, dragon:.5, steel:.5},
  electric:{water:2, flying:2, electric:.5, grass:.5, dragon:.5, ground:0},
  ice:     {grass:2, ground:2, flying:2, dragon:2, fire:.5, water:.5, ice:.5, steel:.5},
  fighting:{normal:2, ice:2, rock:2, dark:2, steel:2, poison:.5, flying:.5, psychic:.5, bug:.5, fairy:.5, ghost:0},
  poison:  {grass:2, fairy:2, poison:.5, ground:.5, rock:.5, ghost:.5, steel:0},
  ground:  {fire:2, electric:2, poison:2, rock:2, steel:2, grass:.5, bug:.5, flying:0},
  flying:  {grass:2, fighting:2, bug:2, electric:.5, rock:.5, steel:.5},
  psychic: {fighting:2, poison:2, psychic:.5, steel:.5, dark:0},
  bug:     {grass:2, psychic:2, dark:2, fire:.5, fighting:.5, poison:.5, flying:.5, ghost:.5, steel:.5, fairy:.5},
  rock:    {fire:2, ice:2, flying:2, bug:2, fighting:.5, ground:.5, steel:.5},
  ghost:   {psychic:2, ghost:2, dark:.5, normal:0},
  dragon:  {dragon:2, steel:.5, fairy:0},
  dark:    {psychic:2, ghost:2, fighting:.5, dark:.5, fairy:.5},
  steel:   {ice:2, rock:2, fairy:2, fire:.5, water:.5, electric:.5, steel:.5},
  fairy:   {fighting:2, dragon:2, dark:2, fire:.5, poison:.5, steel:.5},
  normal:  {rock:.5, steel:.5, ghost:0}
};
function typeEffect(att, defTypes){
  let m = 1; const row = CHART[att];
  if(!row) return 1;
  for(const t of defTypes){ if(row[t] !== undefined) m *= row[t]; }
  return m;
}

/* ---------------- Movimentos ---------------- */
const MOVES = {
  tackle:      {n:'Investida',        t:'normal',   pow:40},
  scratch:     {n:'Arranhão',         t:'normal',   pow:40},
  quickattack: {n:'Ataque Rápido',    t:'normal',   pow:40},
  headbutt:    {n:'Cabeçada',         t:'normal',   pow:65},
  bodyslam:    {n:'Corpo Fechado',    t:'normal',   pow:80},
  hyperbeam:   {n:'Hiperraios',       t:'normal',   pow:120},
  ember:       {n:'Brasa',            t:'fire',     pow:40},
  firefang:    {n:'Presa de Fogo',    t:'fire',     pow:65},
  flamethrower:{n:'Lança-Chamas',     t:'fire',     pow:85},
  fireblast:   {n:'Fogo Sagrado',     t:'fire',     pow:105},
  watergun:    {n:'Jato de Água',     t:'water',    pow:40},
  bubble:      {n:'Bolha',            t:'water',    pow:40},
  aquatail:    {n:'Cauda Aquática',   t:'water',    pow:65},
  surf:        {n:'Surfar',           t:'water',    pow:85},
  hydropump:   {n:'Hidrobomba',       t:'water',    pow:105},
  vinewhip:    {n:'Chicote de Vinha', t:'grass',    pow:45},
  razorleaf:   {n:'Folha Navalha',    t:'grass',    pow:55},
  megadrain:   {n:'Megadreno',        t:'grass',    pow:65},
  solarbeam:   {n:'Raio Solar',       t:'grass',    pow:110},
  thundershock:{n:'Choque do Trovão', t:'electric', pow:40},
  spark:       {n:'Faísca',           t:'electric', pow:60},
  thunderbolt: {n:'Relâmpago',        t:'electric', pow:85},
  iceshard:    {n:'Estilhaço de Gelo',t:'ice',      pow:40},
  aurorabeam:  {n:'Raio Aurora',      t:'ice',      pow:65},
  rockthrow:   {n:'Pedrada',          t:'rock',     pow:50},
  rockslide:   {n:'Deslize de Pedra', t:'rock',     pow:75},
  mudslap:     {n:'Lamaçal',          t:'ground',   pow:30},
  dig:         {n:'Escavar',          t:'ground',   pow:80},
  earthquake:  {n:'Terremoto',        t:'ground',   pow:100},
  gust:        {n:'Lufada',           t:'flying',   pow:40},
  wingattack:  {n:'Ataque de Asa',    t:'flying',   pow:60},
  aerialace:   {n:'Golpe Aéreo',      t:'flying',   pow:60},
  lick:        {n:'Lambida',          t:'ghost',    pow:30},
  shadowball:  {n:'Bola Sombria',     t:'ghost',    pow:80},
  confusion:   {n:'Confusão',         t:'psychic',  pow:50},
  psybeam:     {n:'Raio Psíquico',    t:'psychic',  pow:65},
  psychicM:    {n:'Psíquico',         t:'psychic',  pow:90},
  bugbite:     {n:'Picada',           t:'bug',      pow:60},
  poisonsting: {n:'Ferrão Venenoso',  t:'poison',   pow:30},
  sludge:      {n:'Lodo',             t:'poison',   pow:65},
  metalclaw:   {n:'Garra de Metal',   t:'steel',    pow:50},
  irontail:    {n:'Cauda de Ferro',   t:'steel',    pow:65},
  dragonbreath:{n:'Sopro do Dragão',  t:'dragon',   pow:60},
  dragonclaw:  {n:'Garra do Dragão',  t:'dragon',   pow:80},
  bite:        {n:'Mordida',          t:'dark',     pow:60},
  crunch:      {n:'Triturar',         t:'dark',     pow:80},
  lowkick:     {n:'Rasteira',         t:'fighting', pow:40},
  karatechop:  {n:'Golpe Karatê',     t:'fighting', pow:50},
  fairywind:   {n:'Vento Feérico',    t:'fairy',    pow:45},
  dazzlinggleam:{n:'Brilho Mágico',   t:'fairy',    pow:80}
};

/* ---------------- Espécies ----------------
   Formato compacto: [dexId, key, nome, tipos, hp, atk, def, spd,
                      catchRate, evoTo(string|array|null), evoLvl, unlockLvl] */
const RAW = [
  // ---- Kanto: iniciais e linhas clássicas
  [1,'bulbasaur','Bulbasaur',['grass','poison'],45,49,49,45,45,'ivysaur',16,1],
  [2,'ivysaur','Ivysaur',['grass','poison'],60,62,63,60,45,'venusaur',32,1],
  [3,'venusaur','Venusaur',['grass','poison'],80,82,83,80,45,null,null,1],
  [4,'charmander','Charmander',['fire'],39,52,43,65,45,'charmeleon',16,1],
  [5,'charmeleon','Charmeleon',['fire'],58,64,58,80,45,'charizard',36,1],
  [6,'charizard','Charizard',['fire','flying'],78,84,78,100,45,null,null,1],
  [7,'squirtle','Squirtle',['water'],44,48,65,43,45,'wartortle',16,1],
  [8,'wartortle','Wartortle',['water'],59,63,80,58,45,'blastoise',36,1],
  [9,'blastoise','Blastoise',['water'],79,83,100,78,45,null,null,1],
  [10,'caterpie','Caterpie',['bug'],45,30,35,45,255,'metapod',7,1],
  [11,'metapod','Metapod',['bug'],50,20,55,30,120,'butterfree',10,3],
  [12,'butterfree','Butterfree',['bug','flying'],60,45,50,70,45,null,null,3],
  [16,'pidgey','Pidgey',['normal','flying'],40,45,40,56,255,'pidgeotto',18,1],
  [17,'pidgeotto','Pidgeotto',['normal','flying'],63,60,55,71,120,'pidgeot',36,8],
  [18,'pidgeot','Pidgeot',['normal','flying'],83,80,75,101,45,null,null,20],
  [19,'rattata','Rattata',['normal'],30,56,35,72,255,'raticate',20,1],
  [20,'raticate','Raticate',['normal'],55,81,60,97,127,null,null,12],
  [21,'spearow','Spearow',['normal','flying'],40,60,30,70,255,'fearow',20,5],
  [22,'fearow','Fearow',['normal','flying'],65,90,65,100,90,null,null,18],
  [25,'pikachu','Pikachu',['electric'],35,55,40,90,190,'raichu',30,15],
  [26,'raichu','Raichu',['electric'],60,90,55,110,75,null,null,28],
  [27,'sandshrew','Sandshrew',['ground'],50,75,85,40,255,'sandslash',22,20],
  [28,'sandslash','Sandslash',['ground'],75,100,110,65,90,null,null,34],
  [41,'zubat','Zubat',['poison','flying'],40,45,35,55,255,'golbat',22,8],
  [42,'golbat','Golbat',['poison','flying'],75,80,70,90,90,null,null,24],
  [43,'oddish','Oddish',['grass','poison'],45,50,55,30,255,'gloom',21,3],
  [44,'gloom','Gloom',['grass','poison'],60,65,70,40,120,'vileplume',36,14],
  [45,'vileplume','Vileplume',['grass','poison'],75,80,85,50,45,null,null,30],
  [50,'diglett','Diglett',['ground'],10,55,25,95,255,'dugtrio',26,8],
  [51,'dugtrio','Dugtrio',['ground'],35,100,50,120,50,null,null,26],
  [52,'meowth','Meowth',['normal'],40,45,35,90,255,'persian',28,10],
  [53,'persian','Persian',['normal'],65,70,60,115,90,null,null,30],
  [54,'psyduck','Psyduck',['water'],50,52,48,55,190,'golduck',33,6],
  [55,'golduck','Golduck',['water'],80,82,78,85,75,null,null,30],
  [58,'growlithe','Growlithe',['fire'],55,70,45,60,190,'arcanine',40,14],
  [59,'arcanine','Arcanine',['fire'],90,110,80,95,75,null,null,40],
  [60,'poliwag','Poliwag',['water'],40,50,40,90,255,'poliwhirl',25,6],
  [61,'poliwhirl','Poliwhirl',['water'],65,65,65,90,120,'poliwrath',40,6],
  [62,'poliwrath','Poliwrath',['water','fighting'],90,95,95,70,45,null,null,26],
  [63,'abra','Abra',['psychic'],25,20,15,90,200,'kadabra',16,12],
  [64,'kadabra','Kadabra',['psychic'],40,35,30,105,100,null,null,24],
  [66,'machop','Machop',['fighting'],70,80,50,35,180,'machoke',28,16],
  [67,'machoke','Machoke',['fighting'],80,100,70,45,90,null,null,32],
  [69,'bellsprout','Bellsprout',['grass','poison'],50,75,35,40,255,'weepinbell',21,3],
  [70,'weepinbell','Weepinbell',['grass','poison'],65,90,50,55,120,'victreebel',36,16],
  [71,'victreebel','Victreebel',['grass','poison'],80,105,65,70,45,null,null,32],
  [74,'geodude','Geodude',['rock','ground'],40,80,100,20,255,'graveler',25,8],
  [75,'graveler','Graveler',['rock','ground'],55,95,115,35,120,'golem',40,22],
  [76,'golem','Golem',['rock','ground'],80,120,130,45,45,null,null,36],
  [77,'ponyta','Ponyta',['fire'],50,85,55,90,190,'rapidash',40,14],
  [78,'rapidash','Rapidash',['fire'],65,100,70,105,60,null,null,34],
  [79,'slowpoke','Slowpoke',['water','psychic'],90,65,65,15,190,'slowbro',37,10],
  [80,'slowbro','Slowbro',['water','psychic'],95,75,110,30,75,null,null,32],
  [81,'magnemite','Magnemite',['electric','steel'],25,35,70,45,190,'magneton',30,30],
  [82,'magneton','Magneton',['electric','steel'],50,60,95,70,60,null,null,38],
  [92,'gastly','Gastly',['ghost','poison'],30,35,30,80,190,'haunter',25,26],
  [93,'haunter','Haunter',['ghost','poison'],45,50,45,95,90,'gengar',40,30],
  [94,'gengar','Gengar',['ghost','poison'],60,65,60,110,45,null,null,38],
  [95,'onix','Onix',['rock','ground'],35,45,160,70,45,null,null,20],
  [100,'voltorb','Voltorb',['electric'],40,30,50,100,190,null,null,30],
  [104,'cubone','Cubone',['ground'],50,50,95,35,190,'marowak',28,22],
  [105,'marowak','Marowak',['ground'],60,80,110,45,75,null,null,34],
  [116,'horsea','Horsea',['water'],30,40,70,60,225,'seadra',32,12],
  [117,'seadra','Seadra',['water'],55,65,95,85,75,null,null,30],
  [129,'magikarp','Magikarp',['water'],20,10,55,80,255,'gyarados',20,6],
  [130,'gyarados','Gyarados',['water','flying'],95,125,79,81,45,null,null,20],
  [131,'lapras','Lapras',['water','ice'],130,85,80,60,45,null,null,24],
  [133,'eevee','Eevee',['normal'],55,55,50,55,45,['vaporeon','jolteon','flareon'],30,18],
  [134,'vaporeon','Vaporeon',['water'],130,65,60,65,45,null,null,18],
  [135,'jolteon','Jolteon',['electric'],65,65,60,130,45,null,null,18],
  [136,'flareon','Flareon',['fire'],65,130,60,65,45,null,null,18],
  [143,'snorlax','Snorlax',['normal'],160,110,65,30,25,null,null,50],
  [147,'dratini','Dratini',['dragon'],41,64,45,50,45,'dragonair',30,45],
  [148,'dragonair','Dragonair',['dragon'],61,84,65,70,45,'dragonite',55,45],
  [149,'dragonite','Dragonite',['dragon','flying'],91,134,95,80,45,null,null,45],
  // ---- Johto
  [152,'chikorita','Chikorita',['grass'],45,49,65,45,45,'bayleef',16,150],
  [153,'bayleef','Bayleef',['grass'],60,62,80,60,45,'meganium',32,150],
  [154,'meganium','Meganium',['grass'],80,82,100,80,45,null,null,150],
  [155,'cyndaquil','Cyndaquil',['fire'],39,52,43,65,45,'quilava',14,150],
  [156,'quilava','Quilava',['fire'],58,64,58,80,45,'typhlosion',36,150],
  [157,'typhlosion','Typhlosion',['fire'],78,84,78,100,45,null,null,150],
  [158,'totodile','Totodile',['water'],50,65,64,43,45,'croconaw',18,150],
  [159,'croconaw','Croconaw',['water'],65,80,80,58,45,'feraligatr',30,150],
  [160,'feraligatr','Feraligatr',['water'],85,105,100,78,45,null,null,150],
  [161,'sentret','Sentret',['normal'],35,46,34,20,255,'furret',15,150],
  [162,'furret','Furret',['normal'],85,76,64,90,90,null,null,150],
  [163,'hoothoot','Hoothoot',['normal','flying'],60,30,30,50,255,'noctowl',20,150],
  [164,'noctowl','Noctowl',['normal','flying'],100,50,50,70,90,null,null,150],
  [179,'mareep','Mareep',['electric'],55,40,40,35,235,'flaaffy',15,150],
  [180,'flaaffy','Flaaffy',['electric'],70,55,55,45,120,'ampharos',30,150],
  [181,'ampharos','Ampharos',['electric'],90,75,85,55,45,null,null,150],
  [193,'yanma','Yanma',['bug','flying'],65,65,45,95,190,null,null,150],
  [208,'steelix','Steelix',['steel','ground'],75,85,200,30,25,null,null,150],
  [229,'houndour','Houndour',['dark','fire'],45,60,30,65,120,'houndoom',24,150],
  [230,'houndoom','Houndoom',['dark','fire'],75,90,50,95,45,null,null,150],
  [249,'lugia','Lugia',['psychic','flying'],106,90,130,110,3,null,null,180],
  // ---- Hoenn
  [252,'treecko','Treecko',['grass'],40,45,35,70,45,'grovyle',16,500],
  [253,'grovyle','Grovyle',['grass'],50,65,45,95,45,'sceptile',36,500],
  [254,'sceptile','Sceptile',['grass'],70,85,65,120,45,null,null,500],
  [255,'torchic','Torchic',['fire'],45,60,40,45,45,'combusken',16,500],
  [256,'combusken','Combusken',['fire','fighting'],60,85,60,55,45,'blaziken',36,500],
  [257,'blaziken','Blaziken',['fire','fighting'],80,120,70,80,45,null,null,500],
  [258,'mudkip','Mudkip',['water'],50,70,50,40,45,'marshtomp',16,500],
  [259,'marshtomp','Marshtomp',['water','ground'],70,85,70,50,45,'swampert',36,500],
  [260,'swampert','Swampert',['water','ground'],100,110,90,60,45,null,null,500],
  [261,'poochyena','Poochyena',['dark'],35,55,35,35,255,'mightyena',18,500],
  [262,'mightyena','Mightyena',['dark'],70,90,70,70,127,null,null,500],
  [263,'zigzagoon','Zigzagoon',['normal'],40,50,35,60,255,null,null,500],
  [276,'taillow','Taillow',['normal','flying'],40,55,30,85,200,'swellow',22,500],
  [277,'swellow','Swellow',['normal','flying'],60,85,60,125,45,null,null,500],
  [280,'ralts','Ralts',['psychic','fairy'],28,25,25,40,235,'kirlia',20,500],
  [281,'kirlia','Kirlia',['psychic','fairy'],38,35,35,50,120,'gardevoir',30,500],
  [282,'gardevoir','Gardevoir',['psychic','fairy'],68,65,65,80,45,null,null,500],
  [304,'aron','Aron',['steel','rock'],50,70,100,30,180,'lairon',24,500],
  [305,'lairon','Lairon',['steel','rock'],60,90,140,40,90,'aggron',42,500],
  [306,'aggron','Aggron',['steel','rock'],70,110,180,50,45,null,null,500],
  [333,'swablu','Swablu',['normal','flying'],45,40,60,50,255,'altaria',25,500],
  [334,'altaria','Altaria',['dragon','flying'],75,70,90,80,45,null,null,500],
  [359,'absol','Absol',['dark'],65,130,60,75,30,null,null,500],
  [373,'salamence','Salamence',['dragon','flying'],95,135,80,100,45,null,null,520],
  // ---- Sinnoh
  [387,'turtwig','Turtwig',['grass'],55,68,64,31,45,'grotle',18,1000],
  [388,'grotle','Grotle',['grass'],75,89,85,36,45,'torterra',32,1000],
  [389,'torterra','Torterra',['grass','ground'],95,109,105,56,45,null,null,1000],
  [390,'chimchar','Chimchar',['fire'],44,58,44,61,45,'monferno',16,1000],
  [391,'monferno','Monferno',['fire','fighting'],64,78,52,81,45,'infernape',36,1000],
  [392,'infernape','Infernape',['fire','fighting'],76,104,71,108,45,null,null,1000],
  [393,'piplup','Piplup',['water'],53,51,53,40,45,'prinplup',16,1000],
  [394,'prinplup','Prinplup',['water'],64,66,68,50,45,'empoleon',36,1000],
  [395,'empoleon','Empoleon',['water','steel'],84,86,88,60,45,null,null,1000],
  [396,'starly','Starly',['normal','flying'],40,55,30,60,255,null,null,1000],
  [399,'bidoof','Bidoof',['normal'],59,45,40,31,255,null,null,1000],
  [403,'shinx','Shinx',['electric'],45,65,34,45,235,'luxio',15,1000],
  [404,'luxio','Luxio',['electric'],60,85,49,60,120,'luxray',30,1000],
  [405,'luxray','Luxray',['electric'],80,120,79,70,45,null,null,1000],
  [443,'gible','Gible',['dragon','ground'],58,70,45,42,45,'gabite',24,1000],
  [444,'gabite','Gabite',['dragon','ground'],68,90,65,82,45,'garchomp',48,1000],
  [445,'garchomp','Garchomp',['dragon','ground'],108,130,95,102,45,null,null,1000],
  [447,'riolu','Riolu',['fighting'],40,70,40,60,75,'lucario',25,1000],
  [448,'lucario','Lucario',['fighting','steel'],70,110,70,90,45,null,null,1000],
  [487,'giratina','Giratina',['ghost','dragon'],150,100,120,90,3,null,null,1100]
];

const SPECIES = {};
for(const r of RAW){
  SPECIES[r[1]] = {
    dex:r[0], key:r[1], name:r[2], types:r[3],
    base:{hp:r[4], atk:r[5], def:r[6], spd:r[7]},
    catch:r[8], evoTo:r[9], evoLvl:r[10], unlock:r[11]
  };
}

/* Movimentos determinísticos por espécie (hash do nome) */
function strHash(s){ let h=0; for(let i=0;i<s.length;i++){ h=(h*31+s.charCodeAt(i))|0; } return Math.abs(h); }
function movesFor(sp){
  const pick=(t,min,max,seed)=>{
    const list=Object.keys(MOVES).filter(k=>MOVES[k].t===t && MOVES[k].pow>=min && MOVES[k].pow<=max);
    return list.length ? list[strHash(sp.key+t+seed)%list.length] : null;
  };
  const t0=sp.types[0], t1=sp.types[1]||null;
  const set=[];
  const w=pick(t0,25,45,'w')||'tackle'; set.push(w);
  const m=pick(t0,55,70,'m')||pick(t0,75,85,'m')||w; if(!set.includes(m)) set.push(m);
  const s=pick(t0,80,120,'s')||m; if(!set.includes(s)) set.push(s);
  if(t1){ const w1=pick(t1,30,70,'x'); if(w1 && !set.includes(w1)) set.push(w1); }
  if(!set.includes('headbutt')) set.push('headbutt');
  return set.slice(0,4);
}

/* ---------------- Regiões ---------------- */
const REGIONS = [
  {id:'kanto',  name:'Kanto',  req:1,    seed:1337, ocean:'#1e5a9a', land:'#79b850'},
  {id:'johto',  name:'Johto',  req:150,  seed:4242, ocean:'#1e78a0', land:'#8cc456'},
  {id:'hoenn',  name:'Hoenn',  req:500,  seed:9001, ocean:'#156eb8', land:'#e0c070'},
  {id:'sinnoh', name:'Sinnoh', req:1000, seed:5150, ocean:'#2c5a86', land:'#9cb070'}
];

/* ---------------- Áreas ----------------
   spawns: [{sp, min, max, w}]  |  pos: posição 0..1 no mapa da região */
const AREAS = [
  // ============ KANTO ============
  {id:'centro',        name:'Centro Pokémon',      region:'kanto', biome:'town',   req:1,    pos:{x:.08,y:.78}, spawns:[]},
  {id:'rota_1',        name:'Rota 1',              region:'kanto', biome:'forest', req:1,    pos:{x:.2,y:.6},
    spawns:[{sp:'pidgey',min:2,max:4,w:3},{sp:'rattata',min:2,max:4,w:3},{sp:'caterpie',min:2,max:4,w:2},{sp:'oddish',min:3,max:5,w:1}]},
  {id:'floresta_verde',name:'Floresta Verdejante', region:'kanto', biome:'forest', req:3,    pos:{x:.32,y:.44},
    spawns:[{sp:'caterpie',min:3,max:6,w:3},{sp:'metapod',min:5,max:8,w:2},{sp:'oddish',min:4,max:8,w:2},{sp:'bellsprout',min:4,max:8,w:2},{sp:'butterfree',min:8,max:10,w:.5}]},
  {id:'praia_azure',   name:'Praia Azure',         region:'kanto', biome:'beach',  req:6,    pos:{x:.5,y:.86},
    spawns:[{sp:'psyduck',min:6,max:11,w:3},{sp:'poliwag',min:6,max:11,w:3},{sp:'magikarp',min:6,max:10,w:2},{sp:'horsea',min:8,max:13,w:1.5},{sp:'slowpoke',min:9,max:13,w:1}]},
  {id:'caverna_pedra', name:'Caverna da Pedra',    region:'kanto', biome:'cave',   req:8,    pos:{x:.42,y:.18},
    spawns:[{sp:'zubat',min:8,max:13,w:3},{sp:'geodude',min:8,max:13,w:3},{sp:'diglett',min:9,max:14,w:2},{sp:'abra',min:10,max:14,w:1}]},
  {id:'mont_inferno',  name:'Montanha Inferno',    region:'kanto', biome:'volcano',req:14,   pos:{x:.68,y:.14},
    spawns:[{sp:'growlithe',min:14,max:19,w:3},{sp:'ponyta',min:15,max:20,w:2},{sp:'charmeleon',min:16,max:20,w:1},{sp:'geodude',min:14,max:18,w:1.5}]},
  {id:'lago_cerulean', name:'Lago Cerulean',       region:'kanto', biome:'lake',   req:18,   pos:{x:.76,y:.4},
    spawns:[{sp:'magikarp',min:18,max:24,w:3},{sp:'psyduck',min:18,max:23,w:2},{sp:'lapras',min:20,max:24,w:.8},{sp:'gyarados',min:22,max:25,w:.5}]},
  {id:'deserto_ardente',name:'Deserto Ardente',    region:'kanto', biome:'desert', req:22,   pos:{x:.88,y:.62},
    spawns:[{sp:'sandshrew',min:22,max:27,w:3},{sp:'dugtrio',min:24,max:29,w:2},{sp:'cubone',min:23,max:28,w:2},{sp:'sandslash',min:26,max:30,w:1}]},
  {id:'floresta_sombria',name:'Floresta Sombria',  region:'kanto', biome:'darkforest', req:26, pos:{x:.58,y:.72},
    spawns:[{sp:'gastly',min:26,max:31,w:3},{sp:'cubone',min:26,max:30,w:2},{sp:'gloom',min:26,max:30,w:2},{sp:'haunter',min:29,max:33,w:.8},{sp:'gengar',min:32,max:34,w:.3}]},
  {id:'usina',         name:'Usina Abandonada',    region:'kanto', biome:'cave',   req:30,   pos:{x:.24,y:.12},
    spawns:[{sp:'magnemite',min:30,max:35,w:3},{sp:'voltorb',min:30,max:35,w:2.5},{sp:'pikachu',min:30,max:34,w:1.2},{sp:'magneton',min:33,max:36,w:.6}]},
  {id:'pico_rochoso',  name:'Pico Rochoso',        region:'kanto', biome:'mountain',req:34,  pos:{x:.62,y:.3},
    spawns:[{sp:'machop',min:34,max:38,w:3},{sp:'onix',min:34,max:39,w:2},{sp:'graveler',min:35,max:40,w:1.5},{sp:'machoke',min:36,max:40,w:1}]},
  {id:'vale_dragao',   name:'Vale do Dragão',      region:'kanto', biome:'mountain',req:45,  pos:{x:.9,y:.24},
    spawns:[{sp:'dratini',min:45,max:50,w:2.5},{sp:'eevee',min:45,max:50,w:1.8},{sp:'dragonair',min:48,max:52,w:.8},{sp:'dragonite',min:52,max:53,w:.25}]},
  {id:'prado_silente', name:'Prado Silencioso',    region:'kanto', biome:'forest', req:50,   pos:{x:.12,y:.32},
    spawns:[{sp:'snorlax',min:50,max:52,w:1},{sp:'pidgeot',min:48,max:52,w:2},{sp:'raticate',min:48,max:52,w:2},{sp:'persian',min:48,max:52,w:2},{sp:'vileplume',min:48,max:52,w:1.5}]},
  // ============ JOHTO ============
  {id:'vila_johto',    name:'Vila Nova',           region:'johto', biome:'town',   req:150,  pos:{x:.1,y:.8}, spawns:[]},
  {id:'rota_29',       name:'Rota 29',             region:'johto', biome:'forest', req:150,  pos:{x:.26,y:.64},
    spawns:[{sp:'sentret',min:50,max:56,w:3},{sp:'hoothoot',min:50,max:56,w:3},{sp:'pidgey',min:50,max:55,w:2},{sp:'mareep',min:51,max:57,w:1.5}]},
  {id:'parque_nacional',name:'Parque Nacional',    region:'johto', biome:'forest', req:150,  pos:{x:.46,y:.5},
    spawns:[{sp:'chikorita',min:52,max:58,w:2},{sp:'mareep',min:52,max:58,w:2.5},{sp:'yanma',min:53,max:59,w:2},{sp:'hoothoot',min:52,max:58,w:2},{sp:'noctowl',min:56,max:60,w:.5}]},
  {id:'vulcao_cima',   name:'Vulcão Cima',         region:'johto', biome:'volcano',req:155,  pos:{x:.7,y:.18},
    spawns:[{sp:'cyndaquil',min:55,max:62,w:2},{sp:'houndour',min:56,max:63,w:2.5},{sp:'quilava',min:58,max:64,w:.8},{sp:'growlithe',min:55,max:62,w:1.5}]},
  {id:'enseada_johto', name:'Enseada de Johto',    region:'johto', biome:'beach',  req:155,  pos:{x:.55,y:.86},
    spawns:[{sp:'totodile',min:55,max:62,w:2},{sp:'croconaw',min:58,max:65,w:.8},{sp:'horsea',min:55,max:62,w:2},{sp:'psyduck',min:55,max:62,w:2}]},
  {id:'torre_lamina',  name:'Torre Lâmina',        region:'johto', biome:'cave',   req:160,  pos:{x:.85,y:.4},
    spawns:[{sp:'onix',min:60,max:66,w:2.5},{sp:'steelix',min:62,max:68,w:.6},{sp:'graveler',min:60,max:66,w:2},{sp:'magneton',min:60,max:66,w:1.2}]},
  {id:'lago_furia',    name:'Lago da Fúria',       region:'johto', biome:'lake',   req:165,  pos:{x:.16,y:.34},
    spawns:[{sp:'gyarados',min:65,max:72,w:2},{sp:'lapras',min:65,max:70,w:1.5},{sp:'feraligatr',min:66,max:72,w:.7},{sp:'golduck',min:64,max:70,w:2}]},
  {id:'torre_lugia',   name:'Torre Lugia',         region:'johto', biome:'darkforest',req:180, pos:{x:.92,y:.12},
    spawns:[{sp:'noctowl',min:68,max:74,w:2.5},{sp:'houndoom',min:68,max:74,w:2},{sp:'ampharos',min:70,max:75,w:1.5},{sp:'lugia',min:75,max:76,w:.22}]},
  // ============ HOENN ============
  {id:'vilarejo_hoenn',name:'Vilarejo Hoenn',      region:'hoenn', biome:'town',   req:500,  pos:{x:.1,y:.8}, spawns:[]},
  {id:'trilha_101',    name:'Trilha 101',          region:'hoenn', biome:'forest', req:500,  pos:{x:.26,y:.64},
    spawns:[{sp:'poochyena',min:75,max:82,w:3},{sp:'taillow',min:75,max:82,w:3},{sp:'zigzagoon',min:75,max:82,w:2},{sp:'ralts',min:76,max:84,w:1}]},
  {id:'floresta_petali',name:'Floresta Petali',    region:'hoenn', biome:'forest', req:500,  pos:{x:.42,y:.5},
    spawns:[{sp:'treecko',min:78,max:85,w:2},{sp:'ralts',min:76,max:84,w:2},{sp:'swablu',min:76,max:84,w:2.5},{sp:'taillow',min:76,max:84,w:2},{sp:'grovyle',min:82,max:88,w:.7}]},
  {id:'vulcao_magma',  name:'Vulcão Magma',        region:'hoenn', biome:'volcano',req:520,  pos:{x:.68,y:.16},
    spawns:[{sp:'torchic',min:80,max:88,w:2},{sp:'combusken',min:84,max:90,w:.8},{sp:'houndour',min:78,max:85,w:2.5},{sp:'growlithe',min:78,max:86,w:1.5}]},
  {id:'praia_recife',  name:'Praia dos Recifes',   region:'hoenn', biome:'beach',  req:520,  pos:{x:.55,y:.86},
    spawns:[{sp:'mudkip',min:80,max:88,w:2},{sp:'marshtomp',min:84,max:92,w:.8},{sp:'horsea',min:78,max:86,w:2},{sp:'magikarp',min:75,max:85,w:2}]},
  {id:'caverna_metal', name:'Caverna de Metal',    region:'hoenn', biome:'cave',   req:540,  pos:{x:.85,y:.32},
    spawns:[{sp:'aron',min:85,max:92,w:2.5},{sp:'lairon',min:90,max:96,w:.8},{sp:'geodude',min:82,max:90,w:2},{sp:'golem',min:92,max:98,w:.5}]},
  {id:'pico_celeste',  name:'Pico Celeste',        region:'hoenn', biome:'mountain',req:560, pos:{x:.9,y:.12},
    spawns:[{sp:'absol',min:95,max:102,w:2},{sp:'altaria',min:95,max:102,w:2},{sp:'salamence',min:100,max:106,w:.6},{sp:'sceptile',min:98,max:104,w:.8}]},
  // ============ SINNOH ============
  {id:'vila_sinnoh',   name:'Vila Sinnoh',         region:'sinnoh',biome:'town',   req:1000, pos:{x:.1,y:.8}, spawns:[]},
  {id:'rota_201',      name:'Rota 201',            region:'sinnoh',biome:'forest', req:1000, pos:{x:.26,y:.64},
    spawns:[{sp:'starly',min:110,max:118,w:3},{sp:'shinx',min:110,max:118,w:2.5},{sp:'bidoof',min:110,max:118,w:2}]},
  {id:'floresta_esmeralda',name:'Floresta Esmeralda',region:'sinnoh',biome:'forest',req:1000, pos:{x:.42,y:.5},
    spawns:[{sp:'turtwig',min:112,max:120,w:2},{sp:'grotle',min:116,max:124,w:.8},{sp:'shinx',min:112,max:120,w:2},{sp:'luxio',min:116,max:124,w:1}]},
  {id:'vulcao_diamante',name:'Vulcão Diamante',    region:'sinnoh',biome:'volcano',req:1020, pos:{x:.68,y:.16},
    spawns:[{sp:'chimchar',min:115,max:123,w:2},{sp:'monferno',min:120,max:128,w:.8},{sp:'houndour',min:112,max:120,w:2},{sp:'houndoom',min:120,max:128,w:1}]},
  {id:'praia_perola',  name:'Praia Pérola',        region:'sinnoh',biome:'beach',  req:1020, pos:{x:.55,y:.86},
    spawns:[{sp:'piplup',min:115,max:123,w:2},{sp:'prinplup',min:120,max:128,w:.8},{sp:'psyduck',min:112,max:120,w:2},{sp:'golduck',min:120,max:128,w:1}]},
  {id:'caverna_espaco',name:'Caverna do Espaço',   region:'sinnoh',biome:'cave',   req:1050, pos:{x:.85,y:.32},
    spawns:[{sp:'gible',min:125,max:132,w:2.5},{sp:'gabite',min:130,max:138,w:.8},{sp:'aron',min:120,max:130,w:2},{sp:'lairon',min:128,max:136,w:1}]},
  {id:'monte_coroa',   name:'Monte Coroa',         region:'sinnoh',biome:'mountain',req:1080, pos:{x:.9,y:.12},
    spawns:[{sp:'riolu',min:132,max:140,w:2},{sp:'lucario',min:135,max:142,w:.9},{sp:'gabite',min:132,max:140,w:1.5},{sp:'luxray',min:135,max:142,w:1.2}]},
  {id:'distorcao',     name:'Distorção Dimensional',region:'sinnoh',biome:'darkforest',req:1100, pos:{x:.72,y:.42},
    spawns:[{sp:'giratina',min:150,max:151,w:.18},{sp:'garchomp',min:145,max:152,w:.6},{sp:'luxray',min:140,max:148,w:1.5},{sp:'lucario',min:140,max:148,w:1.2},{sp:'gengar',min:140,max:148,w:1.5}]},
  {id:'vitoria_sinnoh',name:'Caminho da Vitória',  region:'sinnoh',biome:'mountain',req:1120, pos:{x:.3,y:.28},
    spawns:[{sp:'torterra',min:142,max:150,w:.8},{sp:'infernape',min:142,max:150,w:.8},{sp:'empoleon',min:142,max:150,w:.8},{sp:'dragonite',min:140,max:150,w:1},{sp:'typhlosion',min:140,max:150,w:1}]}
];

/* ---------------- Itens ---------------- */
const ITEMS = {
  pokeball:   {name:'Pokébola',     icon:'🔴', price:100,   sellPrice:50,   mult:1.0, kind:'ball',   color:'#e04848', desc:'A bola clássica. Taxa de captura padrão.'},
  greatball:  {name:'Great Ball',   icon:'🔵', price:400,   sellPrice:200,  mult:1.6, kind:'ball',   color:'#4a68d8', desc:'Bola melhor. 1.6x mais eficaz.'},
  ultraball:  {name:'Ultra Ball',   icon:'🟡', price:1200,  sellPrice:600,  mult:2.6, kind:'ball',   color:'#f2c14e', desc:'Bola avançada. 2.6x mais eficaz.'},
  masterball: {name:'Master Ball',  icon:'🟣', price:10000, sellPrice:5000, mult:1.0, kind:'ball', buyable:false, guaranteeNormal:true, color:'#a050c8', desc:'Especial: 100% de captura em Pokémon normais. Distribuída pelo Admin.'},
  night_ball: {name:'Night Ball',   icon:'🌙', price:6000,  sellPrice:3000, mult:1.0, kind:'ball', nightMult:64, dayMult:10, color:'#343078', desc:'Especial: 64x de eficácia à noite e 10x durante o dia.'},
  garden_ball:{name:'Jardim Ball',  icon:'🌿', price:7500,  sellPrice:3750, mult:1.2, kind:'ball', guaranteeShiny:true, color:'#70b85a', desc:'Especial: 100% de chance de captura em Pokémon shiny.'},
  potion:     {name:'Poção',        icon:'🧪', price:80,    sellPrice:35,   heal:60,  kind:'potion', color:'#ff8ab0', desc:'Recupera 60 de HP do Pokémon ativo.'},
  superpotion:{name:'Super Poção',  icon:'🧪', price:250,   sellPrice:110,  heal:160, kind:'potion', color:'#ff5a8a', desc:'Recupera 160 de HP do Pokémon ativo.'},
  rare_candy: {name:'Rare Candy',   icon:'🍬', price:5000,  sellPrice:2500, level:1,  kind:'candy', color:'#ef6aa8', desc:'Usável: aumenta imediatamente o nível do Pokémon ativo em +1.'},
  hot_chocolate:{name:'Hot Chocolate',icon:'☕',price:1200, sellPrice:600, durationMinutes:10, kind:'event', shinyBonusPercent:300, color:'#b66b3d', desc:'Usável: aumenta a aparição shiny em 300% durante 10 minutos.'}
};

/* ---------------- Shop premium (moeda paga: diamantes) ---------------- */
const SHOP_ITEMS = {
  pokeball_pack: {
    kind:'item', target:'pokeball', qty:5, diamondPrice:30, icon:'🔴',
    name:'Pack de Pokébolas', desc:'5 Pokébolas para sua próxima caçada.'
  },
  greatball_pack: {
    kind:'item', target:'greatball', qty:5, diamondPrice:75, icon:'🔵',
    name:'Pack de Great Balls', desc:'5 Great Balls, 1.6x mais eficazes que a Pokébola.'
  },
  ultraball: {
    kind:'item', target:'ultraball', qty:1, diamondPrice:150, icon:'🟡',
    name:'Ultra Ball', desc:'Uma bola avançada com 2.6x de eficácia.'
  },
  superpotion_pack: {
    kind:'item', target:'superpotion', qty:3, diamondPrice:60, icon:'🧪',
    name:'Pack de Super Poções', desc:'3 Super Poções para recuperar 160 de HP por uso.'
  },
  cap_dourado: {
    kind:'cosmetic', target:'cap_dourado', diamondPrice:35, icon:'🧢',
    name:'Boné Dourado', desc:'Decorativo exclusivo exibido no perfil do treinador.'
  },
  mochila_diamante: {
    kind:'cosmetic', target:'mochila_diamante', diamondPrice:50, icon:'🎒',
    name:'Mochila de Diamante', desc:'Decorativo exclusivo exibido no perfil do treinador.'
  },
  emblema_prisma: {
    kind:'cosmetic', target:'emblema_prisma', diamondPrice:80, icon:'💠',
    name:'Emblema Prisma', desc:'Decorativo exclusivo exibido no perfil do treinador.'
  },
  moldura_aurora: {
    kind:'cosmetic', target:'moldura_aurora', diamondPrice:120, icon:'🖼️',
    name:'Moldura Aurora', desc:'Decorativo exclusivo exibido no perfil do treinador.'
  },
  vitrine_shiny: {
    kind:'cosmetic', target:'vitrine_shiny', diamondPrice:180, icon:'✨',
    name:'Vitrine Shiny', desc:'Decorativo exclusivo exibido no perfil do treinador.'
  }
};

/* Conversão do RMT: 1 diamante = 1 real. A taxa de 10% fica com o jogo. */
const RMT_CONFIG = {
  rate:1, taxRate:0.10, currency:'BRL',
  taxLabel:'Taxa do jogo (10%)'
};

/* Mercado P2P: anúncios em gold pagam 2% ao vendedor; em diamantes, não. */
const P2P_CONFIG = {
  version:1,
  goldTaxRate:0.02,
  diamondsTaxRate:0,
  maxQuantity:999,
  maxUnitPrice:1000000000,
  anonymousLabel:'Anônimo'
};

/* ---------------- Pacotes VIP ---------------- */
const VIP_PACKS = {
  vip_7: {
    id:'vip_7', days:7, diamondPrice:5, icon:'👑',
    name:'VIP — 7 dias', desc:'7 dias de captura automática VIP e benefícios premium.'
  },
  vip_15: {
    id:'vip_15', days:15, diamondPrice:20, icon:'👑',
    name:'VIP — 15 dias', desc:'15 dias de captura automática VIP e benefícios premium.'
  },
  vip_30: {
    id:'vip_30', days:30, diamondPrice:80, icon:'👑',
    name:'VIP — 30 dias', desc:'30 dias de captura automática VIP e benefícios premium.'
  }
};

/* Os pacotes também aparecem no catálogo geral da Shop. */
for(const [id, pack] of Object.entries(VIP_PACKS)){
  SHOP_ITEMS[id] = {
    kind:'vip', target:id, diamondPrice:pack.diamondPrice, icon:pack.icon,
    name:pack.name, desc:pack.desc
  };
}

/* ---------------- Eventos globais administrados pelo Admin ---------------- */
const EVENT_TYPES = {
  xp:    {id:'xp',    icon:'📈', name:'+XP',    desc:'Multiplica o XP de Pokémon e de conta.'},
  loot:  {id:'loot',  icon:'🎁', name:'+Loot',  desc:'Multiplica a chance de encontrar itens.'},
  catch: {id:'catch', icon:'🎯', name:'+Catch', desc:'Multiplica a chance de captura.'},
  shiny: {id:'shiny', icon:'✨', name:'+Shiny', desc:'Multiplica a chance de encontrar shiny.'}
};

/* ---------------- Loot base das capturas selvagens ---------------- */
const LOOT_TABLE = {
  dropChance:0.20,
  items:[
    {key:'potion',     w:60},
    {key:'pokeball',   w:30},
    {key:'greatball',  w:8},
    {key:'ultraball',  w:2}
  ]
};

/* ---------------- Conquistas ---------------- */
const ACH = [
  {id:'first_kill', ico:'⚔', name:'Primeira Vitória',    desc:'Derrote seu primeiro Pokémon selvagem.', check:s=>s.stats.kills>=1},
  {id:'kill_100',   ico:'🗡', name:'Caçador Dedicado',    desc:'Derrote 100 Pokémon.',                   check:s=>s.stats.kills>=100},
  {id:'kill_500',   ico:'🔥', name:'Máquina de Caça',     desc:'Derrote 500 Pokémon.',                   check:s=>s.stats.kills>=500},
  {id:'cap_1',      ico:'🎯', name:'Primeira Captura',    desc:'Capture seu primeiro Pokémon.',          check:s=>s.stats.captures>=1},
  {id:'cap_25',     ico:'🧿', name:'Colecionador',        desc:'Capture 25 Pokémon.',                    check:s=>s.stats.captures>=25},
  {id:'cap_100',    ico:'👑', name:'Mestre das Bolas',    desc:'Capture 100 Pokémon.',                   check:s=>s.stats.captures>=100},
  {id:'shiny',      ico:'✨', name:'Sorte Brilhante',     desc:'Capture um Pokémon Shiny.',              check:s=>s.stats.shinyCaptures>=1},
  {id:'lvl_10',     ico:'📈', name:'Em Ascensão',         desc:'Alcance o nível de conta 10.',           check:s=>s.level>=10},
  {id:'lvl_50',     ico:'🛡', name:'Veterano',            desc:'Alcance o nível de conta 50.',           check:s=>s.level>=50},
  {id:'lvl_150',    ico:'🌟', name:'Elite de Johto',      desc:'Alcance o nível de conta 150.',          check:s=>s.level>=150},
  {id:'evo_1',      ico:'🧬', name:'Evolução!',           desc:'Evolua um Pokémon.',                     check:s=>s.stats.evolutions>=1},
  {id:'evo_10',     ico:'🧪', name:'Linhagem Completa',   desc:'Evolua Pokémon 10 vezes.',               check:s=>s.stats.evolutions>=10},
  {id:'rich',       ico:'💰', name:'Magnata',             desc:'Acumule 10.000 de ouro.',                check:s=>s.gold>=10000},
  {id:'team6',      ico:'👥', name:'Equipe Completa',     desc:'Tenha 6 Pokémon na equipe.',             check:s=>s.team.length>=6},
  {id:'dex_30',     ico:'📕', name:'Assistente do Oak',   desc:'Registre 30 Pokémon na Pokédex.',        check:s=>Object.keys(s.dex.caught).length>=30}
];

/* ---------------- Iniciais ---------------- */
const STARTERS = ['bulbasaur','charmander','squirtle'];

/* ---------------- Utilidades ---------------- */
let _uid = 0;
function uid(){ return 'm' + Date.now().toString(36) + (++_uid).toString(36) + Math.floor(Math.random()*1296).toString(36); }
function sp(key){ return SPECIES[key] || null; }
function areaById(id){ return AREAS.find(a=>a.id===id) || AREAS[0]; }
function regionById(id){ return REGIONS.find(r=>r.id===id) || REGIONS[0]; }
function townOfRegion(regionId){ return AREAS.find(a=>a.region===regionId && a.biome==='town') || AREAS[0]; }
function weightedPick(list){
  let total = 0; for(const it of list) total += (it.w||1);
  let r = Math.random()*total;
  for(const it of list){ r -= (it.w||1); if(r<=0) return it; }
  return list[list.length-1];
}

/* Curvas de progressão */
function xpToNext(lvl){ return Math.floor(14*Math.pow(lvl,1.85)+20); }
function accXpToNext(lvl){ return Math.floor(26*Math.pow(lvl,1.8)+40); }

/* Stats derivados: HP = base*2*nv/100 + nv + 10 + IV ; demais + 5 + IV*0.5 */
function monStats(mon){
  const s = SPECIES[mon.sp]; const L = mon.lvl;
  const iv = mon.iv || {hp:0, atk:0, def:0, spd:0};
  return {
    maxHp: Math.floor(s.base.hp*2*L/100) + L + 10 + Math.floor(iv.hp/2),
    atk:   Math.floor(s.base.atk*2*L/100) + 5 + Math.floor(iv.atk/2),
    def:   Math.floor(s.base.def*2*L/100) + 5 + Math.floor(iv.def/2),
    spd:   Math.floor(s.base.spd*2*L/100) + 5 + Math.floor(iv.spd/2)
  };
}

/* Qualidade (Q): média dos IVs em % */
function monQuality(mon){
  const iv = mon.iv || {hp:0, atk:0, def:0, spd:0};
  const avg = (iv.hp + iv.atk + iv.def + iv.spd) / 4;
  return Math.round(avg / 31 * 100);
}

/* Valor N (poder natural): powerLevel + nível */
function monNaturalPower(mon){
  return Math.round((mon.powerLevel||0) + (mon.lvl||1) * 1.5);
}
function makeMon(key, lvl, shiny){
  const s = SPECIES[key];
  /* IVs individuais (0-31) para cada stat */
  const iv = {
    hp:   Math.floor(Math.random()*32),
    atk:  Math.floor(Math.random()*32),
    def:  Math.floor(Math.random()*32),
    spd:  Math.floor(Math.random()*32)
  };
  /* Nível de poder: 1-100, baseado no nível + IVs + fator aleatório */
  const ivSum = iv.hp + iv.atk + iv.def + iv.spd;
  const basePower = Math.floor(lvl * 2.5 + ivSum * 0.8 + Math.random()*15);
  const powerLevel = Math.max(1, Math.min(100, Math.round(basePower)));
  /* Raridade baseada no nível de poder */
  let rarity = 'Comum';
  let rarityColor = '#8a8a8a';
  if(powerLevel >= 90){ rarity = 'Lendário'; rarityColor = '#ff6b6b'; }
  else if(powerLevel >= 75){ rarity = 'Épico'; rarityColor = '#a855f7'; }
  else if(powerLevel >= 60){ rarity = 'Raro'; rarityColor = '#3b82f6'; }
  else if(powerLevel >= 45){ rarity = 'Incomum'; rarityColor = '#10b981'; }

  const mon = {
    uid:uid(), sp:key, lvl, xp:0, shiny:!!shiny,
    iv, powerLevel, rarity, rarityColor,
    hp:0, maxHp:0, atk:0, def:0, spd:0
  };
  const st = monStats(mon);
  mon.hp = st.maxHp;
  mon.maxHp = st.maxHp;
  mon.atk = st.atk;
  mon.def = st.def;
  mon.spd = st.spd;
  return mon;
}

/* Save inicial de um novo treinador */
function startSave(name, starterKey){
  const starter = makeMon(starterKey, 5, false);
  return {
    v:5, name, level:1, xp:0, gold:500, diamonds:0, vipUntil:0, hotChocolateUntil:0,
    team:[starter], box:[], activeUid:starter.uid,
    inv:{pokeball:25, greatball:5, ultraball:2, masterball:0, night_ball:0, garden_ball:0,
         potion:5, superpotion:2, rare_candy:0, hot_chocolate:0},
    cosmetics:{}, equippedCosmetic:null, rmtOrders:[],
    area:'rota_1',
    dex:{seen:{[starterKey]:1}, caught:{[starterKey]:1}},
    ach:{},
    stats:{kills:0, captures:0, shinyCaptures:0, evolutions:0},
    settings:{mute:false, daylight:'auto', shake:true, floats:true,
              autoHunt:true, autoCapture:false, ballChoice:'pokeball',
              autoBallChoice:'pokeball', shinyOnly:false,
              autoPotion:true, potionPct:35}
  };
}

/* ---------------- Export ---------------- */
window.PokeDB = {
  SPECIES, MOVES, movesFor, TYPE_COLORS, typeEffect,
  REGIONS, AREAS, regionById, areaById, townOfRegion,
  ITEMS, SHOP_ITEMS, VIP_PACKS, RMT_CONFIG, P2P_CONFIG, EVENT_TYPES, LOOT_TABLE, ACH, STARTERS,
  sp, uid, weightedPick, xpToNext, accXpToNext, monStats, makeMon, monQuality, monNaturalPower, SPECIES, startSave
};
})();
