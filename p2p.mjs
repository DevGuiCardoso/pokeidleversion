/* Teste headless do mercado entre jogadores (P2P).
   Uso: node tests/browser/p2p.mjs */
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

const PORT = 9463;
const here = path.dirname(fileURLToPath(import.meta.url));
const page = 'file:///' + path.join(here, '..', '..', 'index.html').replace(/\\/g, '/');
const profile = path.join(process.env.TEMP || '.', 'chrome-p2p-' + Date.now());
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
    ws.onopen = ()=>resolve({
      send(method, params={}){
        const mid = ++id;
        ws.send(JSON.stringify({id:mid, method, params}));
        return new Promise((res,rej)=>pending.set(mid,{res,rej}));
      },
      close(){ try{ws.close();}catch(e){} }
    });
    ws.onerror = e=>reject(new Error('ws error '+e.message));
    ws.onmessage = ev=>{
      const m = JSON.parse(ev.data);
      if(m.id && pending.has(m.id)){
        const p = pending.get(m.id); pending.delete(m.id);
        m.error ? p.rej(new Error(m.error.message)) : p.res(m.result);
      }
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
      expression:'!!(window.App && window.PokeDB && window.P2PMarket && window.GameEngineCls)', returnByValue:true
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

      const sellerSave = PokeDB.startSave('P2PSeller','charmander');
      sellerSave.gold = 1000;
      sellerSave.inv.pokeball = 10;
      const buyerSave = PokeDB.startSave('P2PBuyer','charmander');
      buyerSave.gold = 1000;
      buyerSave.diamonds = 50;
      buyerSave.inv.pokeball = 0;
      const accounts = JSON.parse(localStorage.getItem('pi_accounts') || '{}');
      accounts.p2pseller = {name:'P2PSeller', hash:'test', created:Date.now(), last:Date.now(), starter:'charmander', save:sellerSave};
      accounts.p2pbuyer = {name:'P2PBuyer', hash:'test', created:Date.now(), last:Date.now(), starter:'charmander', save:buyerSave};
      localStorage.setItem('pi_accounts', JSON.stringify(accounts));
      localStorage.removeItem('pi_p2p_market');

      /* Vendedor anuncia 2 Pokébolas por 100 gold cada, anonimamente. */
      App.startGame({name:'P2PSeller', starter:'charmander', save:sellerSave});
      await sleep(350);
      document.querySelector('[data-modal="marketModal"]').click();
      document.querySelector('#marketBody [data-market-tab="p2p"]').click();
      document.querySelector('#marketTabBody [data-p2p-open-create]').click();
      document.querySelector('#marketTabBody [data-p2p-select-item="pokeball"]').click();
      document.getElementById('p2pQuantity').value = '2';
      document.getElementById('p2pPrice').value = '100';
      document.getElementById('p2pCurrency').value = 'gold';
      document.getElementById('p2pAnonymous').checked = true;
      document.querySelector('#marketTabBody [data-p2p-form]').dispatchEvent(new Event('submit', {bubbles:true,cancelable:true}));
      await sleep(250);

      const market = JSON.parse(localStorage.getItem('pi_p2p_market') || '{}');
      const listing = market.listings && market.listings[0];
      out.listingCreated = !!(listing && listing.status === 'active');
      out.escrow = listing && listing.escrow === true;
      out.anonymousStored = listing && listing.anonymous === true && listing.sellerName === undefined;
      out.sellerStockAfterListing = Game.inv.pokeball;
      out.sellerGoldAfterFee = Game.player.gold;
      out.listingSellerText = document.querySelector('[data-p2p-listing] .p2p-listing-seller').textContent.trim();
      out.listingRows = document.querySelectorAll('#marketTabBody [data-p2p-listing]').length;

      /* Comprador compra o anúncio e recebe os itens. */
      Game.stop();
      App.startGame({name:'P2PBuyer', starter:'charmander', save:buyerSave});
      await sleep(350);
      document.querySelector('[data-modal="marketModal"]').click();
      document.querySelector('#marketBody [data-market-tab="p2p"]').click();
      out.buyerListingVisible = !!document.querySelector('#marketTabBody [data-p2p-listing]');
      out.buyerSellerText = document.querySelector('#marketTabBody .p2p-listing-seller').textContent.trim();
      document.querySelector('#marketTabBody [data-p2p-buy]').click();
      await sleep(250);
      out.buyerStockAfterBuy = Game.inv.pokeball;
      out.buyerGoldAfterBuy = Game.player.gold;
      const after = JSON.parse(localStorage.getItem('pi_p2p_market') || '{}');
      out.listingSold = !!(after.listings && after.listings[0] && after.listings[0].status === 'sold');
      const stored = JSON.parse(localStorage.getItem('pi_accounts') || '{}');
      out.sellerGoldAfterSale = stored.p2pseller.save.gold;
      out.sellerStockAfterSale = stored.p2pseller.save.inv.pokeball;

      /* Um anúncio em diamantes não paga taxa e pode ser cancelado devolvendo escrow. */
      Game.stop();
      App.startGame({name:'P2PSeller', starter:'charmander', save:stored.p2pseller.save});
      await sleep(300);
      document.querySelector('[data-modal="marketModal"]').click();
      document.querySelector('#marketBody [data-market-tab="p2p"]').click();
      document.querySelector('#marketTabBody [data-p2p-open-create]').click();
      document.querySelector('#marketTabBody [data-p2p-select-item="pokeball"]').click();
      document.getElementById('p2pQuantity').value = '1';
      document.getElementById('p2pPrice').value = '7';
      document.getElementById('p2pCurrency').value = 'diamonds';
      document.getElementById('p2pAnonymous').checked = false;
      document.querySelector('#marketTabBody [data-p2p-form]').dispatchEvent(new Event('submit', {bubbles:true,cancelable:true}));
      await sleep(150);
      const diamondGoldBeforeCancel = Game.player.gold;
      document.querySelector('#marketTabBody [data-p2p-cancel]').click();
      await sleep(150);
      out.diamondFee = Game.player.gold - diamondGoldBeforeCancel;
      out.stockAfterCancel = Game.inv.pokeball;
      const cancelled = JSON.parse(localStorage.getItem('pi_p2p_market') || '{}');
      out.cancelled = !!(cancelled.listings && cancelled.listings.some(l=>l.status==='cancelled'));
      return out;
    })()`,
    awaitPromise:true, returnByValue:true
  });

  const value = result.result && result.result.value;
  const failures = [];
  if(!value) failures.push('browser não retornou estado');
  else {
    if(!value.listingCreated || !value.escrow) failures.push('anúncio P2P não foi criado com escrow');
    if(!value.anonymousStored || value.listingSellerText !== 'Anônimo') failures.push('anonimato do anúncio falhou');
    if(value.sellerStockAfterListing !== 8) failures.push('quantidade não foi retida em escrow');
    if(value.sellerGoldAfterFee !== 996) failures.push('taxa de 2% do anúncio em gold falhou');
    if(value.listingRows !== 1) failures.push('listagem do anúncio falhou');
    if(!value.buyerListingVisible || value.buyerSellerText !== 'Anônimo') failures.push('comprador não viu o anúncio anônimo');
    if(value.buyerStockAfterBuy !== 2 || value.buyerGoldAfterBuy !== 800) failures.push('compra P2P não transferiu item/pagamento');
    if(!value.listingSold) failures.push('anúncio não foi marcado como vendido');
    if(value.sellerGoldAfterSale !== 1196 || value.sellerStockAfterSale !== 8) failures.push('pagamento ao vendedor/escrow falhou');
    if(value.diamondFee !== 0) failures.push('anúncio em diamantes cobrou taxa');
    if(value.stockAfterCancel !== 8 || !value.cancelled) failures.push('cancelamento não devolveu o item em escrow');
    if(value.errors.length) failures.push('erros JS: '+value.errors.join(' | '));
  }
  console.log(JSON.stringify(value, null, 2));
  if(failures.length){
    console.error('\n✗ Falhas:\n- '+failures.join('\n- '));
    code = 1;
  }else{
    console.log('\n✓ Mercado P2P validado no Chromium.');
  }
  ws.close();
}catch(e){
  console.error('Falha no teste P2P:', e.message);
  code = 1;
}finally{
  try{proc.kill();}catch(e){}
}
process.exit(code);
