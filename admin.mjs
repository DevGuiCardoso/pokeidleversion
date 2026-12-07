/* Teste headless da conta Admin, pacotes VIP e eventos globais.
   Uso: node tests/browser/admin.mjs */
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

const PORT = 9462;
const here = path.dirname(fileURLToPath(import.meta.url));
const page = 'file:///' + path.join(here, '..', '..', 'index.html').replace(/\\/g, '/');
const profile = path.join(process.env.TEMP || '.', 'chrome-admin-' + Date.now());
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

      const seeded = JSON.parse(localStorage.getItem('pi_accounts') || '{}');
      out.adminSeeded = !!(seeded.admin && seeded.admin.role === 'admin' && seeded.admin.save);
      const targetSave = PokeDB.startSave('AlvoAdmin','charmander');
      targetSave.inv.rare_candy = 0;
      seeded.alvoadmin = {name:'AlvoAdmin', hash:'test', created:Date.now(), last:Date.now(), starter:'charmander', save:targetSave};
      localStorage.setItem('pi_accounts', JSON.stringify(seeded));

      document.getElementById('loginName').value = 'Admin';
      document.getElementById('loginPass').value = 'admin123';
      document.getElementById('loginForm').dispatchEvent(new Event('submit', {bubbles:true,cancelable:true}));
      await sleep(600);
      out.loggedIn = document.getElementById('authLayer').classList.contains('hidden') && !document.getElementById('gameRoot').classList.contains('hidden');
      out.adminButtonVisible = !document.getElementById('btnAdmin').classList.contains('hidden');
      out.captureLockedBeforeVip = document.getElementById('tgCapture').disabled;

      /* RMT demo para obter diamantes e comprar VIP */
      document.querySelector('[data-modal="rmtModal"]').click();
      document.getElementById('rmtBuyAmount').value = '100';
      document.getElementById('rmtBuyAmount').dispatchEvent(new Event('input'));
      document.querySelector('#rmtBody [data-rmt-buy]').click();
      await sleep(100);
      out.diamondsBeforeVip = Game.player.diamonds;

      document.querySelector('[data-modal="shopModal"]').click();
      document.querySelector('#shopBody [data-vip-buy="vip_7"]').click();
      await sleep(100);
      out.diamondsAfterVip = Game.player.diamonds;
      out.vipActive = Game.hasVip();
      out.vipBadgeVisible = !document.getElementById('hudVip').classList.contains('hidden');
      out.captureEnabled = !document.getElementById('tgCapture').disabled;

      const captureToggle = document.getElementById('tgCapture');
      captureToggle.checked = true;
      captureToggle.dispatchEvent(new Event('change'));
      const shinyToggle = document.getElementById('tgShinyOnly');
      shinyToggle.checked = true;
      shinyToggle.dispatchEvent(new Event('change'));
      const ballSelect = document.getElementById('selAutoBall');
      ballSelect.value = 'greatball';
      ballSelect.dispatchEvent(new Event('change'));
      out.autoCapture = Game.settings.autoCapture;
      out.shinyOnly = Game.settings.shinyOnly;
      out.autoBall = Game.settings.autoBallChoice;

      /* Admin inicia um evento global */
      document.querySelector('[data-modal="adminModal"]').click();
      out.adminOpen = !document.getElementById('adminModal').classList.contains('hidden');

      /* Admin entrega um item especial a um jogador específico. */
      document.getElementById('adminDeliveryPlayer').value = 'alvoadmin';
      document.getElementById('adminDeliveryItem').value = 'rare_candy';
      document.getElementById('adminDeliveryQuantity').value = '3';
      document.querySelector('#adminBody [data-admin-deliver]').click();
      await sleep(350);
      const afterDelivery = JSON.parse(localStorage.getItem('pi_accounts') || '{}');
      out.deliveredItem = afterDelivery.alvoadmin && afterDelivery.alvoadmin.save.inv.rare_candy;
      out.deliveryPlayerVisible = !!document.querySelector('#adminDeliveryPlayer option[value="alvoadmin"]');

      /* Entrega ao próprio Admin também aparece ao vivo no inventário. */
      document.getElementById('adminDeliveryPlayer').value = 'admin';
      document.getElementById('adminDeliveryItem').value = 'masterball';
      document.getElementById('adminDeliveryQuantity').value = '2';
      document.querySelector('#adminBody [data-admin-deliver]').click();
      await sleep(250);
      out.adminLiveMaster = Game.inv.masterball;

      document.querySelector('#adminBody [data-admin-percent="xp"]').value = '50';
      document.querySelector('#adminBody [data-admin-duration="xp"]').value = '15';
      document.querySelector('#adminBody [data-admin-start="xp"]').click();
      await sleep(350);
      out.bannerVisible = !document.getElementById('globalEventBanner').classList.contains('hidden');
      out.bannerText = document.getElementById('globalEventBanner').textContent.replace(/\\s+/g,' ').trim();
      out.engineXpBonus = Game.globalModifiers.xp;
      const storedEvents = JSON.parse(localStorage.getItem('pi_global_events') || '{}');
      out.storedXpPercent = storedEvents.active && storedEvents.active.xp && storedEvents.active.xp.percent;
      out.storedDuration = storedEvents.active && storedEvents.active.xp && storedEvents.active.xp.durationMinutes;

      /* Admin encerra o evento */
      document.querySelector('#adminBody [data-admin-stop="xp"]').click();
      await sleep(350);
      out.bannerHiddenAfterStop = document.getElementById('globalEventBanner').classList.contains('hidden');
      const afterStop = JSON.parse(localStorage.getItem('pi_global_events') || '{}');
      out.eventRemoved = !(afterStop.active && afterStop.active.xp);

      /* Usuários comuns não podem abrir o painel */
      document.getElementById('adminModal').classList.add('hidden');
      const oldRole = App.account.role;
      App.account.role = 'user';
      App.openModal('adminModal');
      out.adminRestricted = document.getElementById('adminModal').classList.contains('hidden');
      App.account.role = oldRole;
      return out;
    })()`,
    awaitPromise:true, returnByValue:true
  });

  const value = result.result && result.result.value;
  const failures = [];
  if(!value) failures.push('browser não retornou estado');
  else {
    if(!value.adminSeeded) failures.push('conta Admin não foi criada');
    if(!value.loggedIn || !value.adminButtonVisible) failures.push('login/visibilidade do Admin falhou');
    if(!value.captureLockedBeforeVip) failures.push('auto-captura não ficou bloqueada antes do VIP');
    if(value.diamondsBeforeVip !== 100) failures.push('RMT não forneceu os diamantes de teste');
    if(value.diamondsAfterVip !== 95 || !value.vipActive) failures.push('pacote VIP de 7 dias falhou');
    if(!value.vipBadgeVisible || !value.captureEnabled) failures.push('UI do VIP não foi liberada');
    if(!value.autoCapture || !value.shinyOnly || value.autoBall !== 'greatball') failures.push('automações VIP não foram salvas');
    if(!value.adminOpen || !value.bannerVisible || value.engineXpBonus !== 50) failures.push('evento Admin não foi aplicado');
    if(value.deliveredItem !== 3 || !value.deliveryPlayerVisible) failures.push('entrega Admin de item específico falhou');
    if(value.adminLiveMaster !== 2) failures.push('entrega Admin ao vivo não atualizou o inventário');
    if(value.storedXpPercent !== 50 || value.storedDuration !== 15) failures.push('percentual/duração do evento não foram persistidos');
    if(!value.bannerHiddenAfterStop || !value.eventRemoved) failures.push('Admin não encerrou o evento');
    if(!value.adminRestricted) failures.push('usuário comum acessou o painel Admin');
    if(value.errors.length) failures.push('erros JS: '+value.errors.join(' | '));
  }
  console.log(JSON.stringify(value, null, 2));
  if(failures.length){
    console.error('\n✗ Falhas:\n- '+failures.join('\n- '));
    code = 1;
  }else{
    console.log('\n✓ Admin, VIP e eventos globais validados no Chromium.');
  }
  ws.close();
}catch(e){
  console.error('Falha no teste de UI:', e.message);
  code = 1;
}finally{
  try{proc.kill();}catch(e){}
}
process.exit(code);
