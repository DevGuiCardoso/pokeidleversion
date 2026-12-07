/* Teste headless da UI de economia (Market / Shop / RMT).
   Uso: node tests/browser/economy.mjs */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const chrome = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if(!chrome){ console.error('Navegador não encontrado'); process.exit(1); }

const PORT = 9461;
const here = path.dirname(fileURLToPath(import.meta.url));
const page = 'file:///' + path.join(here, '..', '..', 'index.html').replace(/\\/g, '/');
const profile = path.join(process.env.TEMP || '.', 'chrome-economy-' + Date.now());
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--allow-file-access-from-files',
  '--user-data-dir=' + profile, '--remote-debugging-port=' + PORT, 'about:blank'
], {stdio:['ignore','ignore','pipe']});

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function endpoint(){
  for(let i=0;i<80;i++){
    try{
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if(r.ok) return true;
    }catch(e){}
    await sleep(250);
  }
  throw new Error('Depuração remota não subiu');
}
function cdp(wsUrl){
  return new Promise((resolve,reject)=>{
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.onopen = ()=>resolve({
      send(method, params={}){
        const mid = ++id;
        ws.send(JSON.stringify({id:mid, method, params}));
        return new Promise((res,rej)=>pending.set(mid,{res,rej}));
      },
      events,
      close(){ try{ws.close();}catch(e){} }
    });
    ws.onerror = e=>reject(new Error('ws error '+e.message));
    ws.onmessage = ev=>{
      const m = JSON.parse(ev.data);
      if(m.id && pending.has(m.id)){
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
      }else if(m.method){ events.push(m); }
    };
  });
}

let code = 0;
try{
  await endpoint();
  const target = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(page)}`, {method:'PUT'}).then(r=>r.json());
  const ws = await cdp(target.webSocketDebuggerUrl);
  await ws.send('Runtime.enable');
  await ws.send('Page.enable');

  for(let i=0;i<80;i++){
    const ready = await ws.send('Runtime.evaluate', {
      expression:'!!(window.App && window.PokeDB && window.GameEngineCls)', returnByValue:true
    });
    if(ready.result && ready.result.value) break;
    await sleep(100);
  }

  const result = await ws.send('Runtime.evaluate', {
    expression:`(async()=>{
      const sleep = ms => new Promise(r=>setTimeout(r,ms));
      const out = {errors:[]};
      window.addEventListener('error', e=>out.errors.push(e.message));
      window.addEventListener('unhandledrejection', e=>out.errors.push(String(e.reason)));

      const save = PokeDB.startSave('BrowserEconomy','charmander');
      save.diamonds = 100;
      save.inv.pokeball = 5;
      const accountRecords = JSON.parse(localStorage.getItem('pi_accounts') || '{}');
      accountRecords.browsereconomy = {name:'BrowserEconomy', hash:'browser-test', created:Date.now(), last:Date.now(), starter:'charmander', save};
      localStorage.setItem('pi_accounts', JSON.stringify(accountRecords));
      App.startGame({name:'BrowserEconomy', starter:'charmander', save});
      await sleep(350);
      out.adminHiddenForUser = document.getElementById('btnAdmin').classList.contains('hidden');

      document.querySelector('[data-modal="marketModal"]').click();
      out.marketOpen = !document.getElementById('marketModal').classList.contains('hidden');
      out.marketRows = document.querySelectorAll('#marketBody [data-market-sell]').length;
      const goldBefore = Game.player.gold;
      document.querySelector('#marketBody [data-market-qty="pokeball"]').value = '2';
      document.querySelector('#marketBody [data-market-sell="pokeball"]').click();
      out.marketStock = Game.inv.pokeball;
      out.marketGold = Game.player.gold - goldBefore;
      out.masterMarketSellable = !!document.querySelector('#marketBody [data-market-row="masterball"]');

      /* Master Ball continua vendável, mas não comprável na loja de gold. */
      document.querySelector('[data-modal="bagModal"]').click();
      App.bagTab = 'shop';
      App.renderBag();
      out.masterGoldBuyable = !!document.querySelector('#bagBody [data-buy="masterball"]');

      document.querySelector('[data-modal="shopModal"]').click();
      out.shopOpen = !document.getElementById('shopModal').classList.contains('hidden');
      out.shopRows = document.querySelectorAll('#shopBody [data-shop-buy]').length;
      document.querySelector('#shopBody [data-shop-buy="pokeball_pack"]').click();
      out.shopStock = Game.inv.pokeball;
      out.shopDiamonds = Game.player.diamonds;
      document.querySelector('#shopBody [data-shop-buy="cap_dourado"]').click();
      out.cosmeticOwned = Game.player.cosmetics.cap_dourado === 1;
      out.cosmeticEquipped = Game.player.equippedCosmetic === 'cap_dourado';

      document.querySelector('[data-modal="rmtModal"]').click();
      out.rmtOpen = !document.getElementById('rmtModal').classList.contains('hidden');
      document.getElementById('rmtBuyAmount').value = '100';
      document.getElementById('rmtBuyAmount').dispatchEvent(new Event('input'));
      out.rmtQuote = document.getElementById('rmtBuyQuote').textContent.replace(/\\s+/g,' ').trim();
      document.querySelector('#rmtBody [data-rmt-buy]').click();
      out.rmtDiamonds = Game.player.diamonds;
      out.rmtOrders = Game.player.rmtOrders.length;
      out.rmtStatus = Game.player.rmtOrders[0] && Game.player.rmtOrders[0].status;

      await sleep(900);
      out.hudDiamond = document.getElementById('hudDiamond').textContent;
      out.hudCosmetic = document.getElementById('hudCosmetic').textContent.replace(/\\s+/g,' ').trim();
      const accounts = JSON.parse(localStorage.getItem('pi_accounts') || '{}');
      out.persistedDiamonds = accounts.browsereconomy && accounts.browsereconomy.save
        ? accounts.browsereconomy.save.diamonds : null;
      return out;
    })()`,
    awaitPromise:true, returnByValue:true
  });

  const value = result.result && result.result.value;
  const failures = [];
  if(!value) failures.push('browser não retornou estado');
  else {
    if(!value.adminHiddenForUser) failures.push('usuário comum viu o botão Admin');
    if(!value.marketOpen || value.marketRows < 1) failures.push('Market não abriu');
    if(value.marketStock !== 3 || value.marketGold !== 100) failures.push('venda do Market incorreta');
    if(!value.masterMarketSellable) failures.push('Master Ball deixou de estar disponível para venda');
    if(value.masterGoldBuyable) failures.push('Master Ball continua comprável na loja de gold');
    if(!value.shopOpen || value.shopRows < 1) failures.push('Shop não abriu');
    if(value.shopStock !== 8 || value.shopDiamonds !== 70) failures.push('compra da Shop incorreta');
    if(!value.cosmeticOwned || !value.cosmeticEquipped) failures.push('decorativo não foi comprado/equipado');
    if(!value.rmtOpen || value.rmtOrders !== 1 || value.rmtStatus !== 'simulated') failures.push('RMT não criou a operação');
    if(value.rmtDiamonds !== 135) failures.push('RMT não creditou os diamantes');
    if(value.persistedDiamonds !== 135) failures.push('RMT não foi persistido');
    if(value.errors.length) failures.push('erros JS: '+value.errors.join(' | '));
  }
  console.log(JSON.stringify(value, null, 2));
  if(failures.length){
    console.error('\n✗ Falhas:\n- '+failures.join('\n- '));
    code = 1;
  }else{
    console.log('\n✓ UI de economia validada no Chromium.');
  }
  ws.close();
}catch(e){
  console.error('Falha no teste de UI:', e.message);
  code = 1;
}finally{
  try{proc.kill();}catch(e){}
}
process.exit(code);
