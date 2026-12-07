/* Driver CDP: abre o repro.html no Chrome headless, força mortes e
   coleta o estado real do renderer (transparência + vazamentos). */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];
const fs = await import('node:fs');
const chrome = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if(!chrome){ console.error('Navegador não encontrado'); process.exit(1); }

const PORT = 9455;
const here = path.dirname(fileURLToPath(import.meta.url));
const page = 'file:///' + path.join(here, 'repro.html').replace(/\\/g, '/');
const profile = path.join(process.env.TEMP || '.', 'chrome-repro-' + Date.now());

console.log('Navegador:', chrome);
console.log('Página:', page);

const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  '--disable-extensions', '--hide-scrollbars',
  '--allow-file-access-from-files',
  '--user-data-dir=' + profile,
  '--remote-debugging-port=' + PORT,
  'about:blank'
], { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
proc.stderr.on('data', d => { chromeErr += d.toString(); });

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function endpoint(){
  for(let i=0;i<80;i++){
    try{
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if(r.ok) return true;
    }catch(e){}
    await sleep(250);
  }
  throw new Error('Depuração remota não subiu:\n' + chromeErr.slice(0,2000));
}

function cdp(wsUrl){
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.onopen = () => resolve({
      send(method, params = {}){
        const mid = ++id;
        ws.send(JSON.stringify({ id: mid, method, params }));
        return new Promise((res, rej) => pending.set(mid, { res, rej }));
      },
      events,
      on(fn){ events.push(fn); },
      close(){ try{ ws.close(); }catch(e){} }
    });
    ws.onerror = e => reject(new Error('ws error ' + e.message));
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if(m.id && pending.has(m.id)){
        const { res, rej } = pending.get(m.id);
        pending.delete(m.id);
        m.error ? rej(new Error(m.error.message)) : res(m.result);
      }else if(m.method){ events.push(m); }
    };
  });
}

let code = 0;
try{
  await endpoint();
  const target = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(page)}`, { method:'PUT' }).then(r=>r.json());
  const ws = await cdp(target.webSocketDebuggerUrl);
  const logs = [];
  ws.on(m => { if(m.method==='Runtime.consoleAPICalled' || m.method==='Log.entryAdded') logs.push(JSON.stringify(m.params).slice(0,400)); });

  await ws.send('Runtime.enable');
  await ws.send('Page.enable');

  /* espera o driver interno acumular quadros com mortes forçadas */
  const out = await ws.send('Runtime.evaluate', {
    expression: `new Promise(res=>{
        const t0 = Date.now();
        const iv = setInterval(()=>{
          if(!window.__ready){ if(Date.now()-t0>20000){clearInterval(iv);res('nunca ficou pronto');} return; }
          if(window.__report.frames >= 1500){ clearInterval(iv); res('ok'); }
          else if(Date.now()-t0 > 60000){ clearInterval(iv); res('timeout'); }
        }, 100);
      })`,
    awaitPromise: true, returnByValue: true
  });
  console.log('Aguardando:', out.result && out.result.value);

  const diag = await ws.send('Runtime.evaluate', {
    expression: 'JSON.stringify(window.__diag(), null, 2)',
    returnByValue: true
  });
  console.log('\n===== DIAGNÓSTICO =====');
  console.log(diag.result && diag.result.value);

  if(logs.length){
    console.log('\n===== CONSOLE =====');
    console.log([...new Set(logs)].slice(0,15).join('\n'));
  }

  const rep = await ws.send('Runtime.evaluate', {
    expression: 'JSON.stringify({leaks:[...new Set(window.__report.stateLeaks)].slice(0,10), errs:[...new Set(window.__report.errors)].slice(0,10)})',
    returnByValue: true
  });
  console.log('\n===== VAZAMENTOS / ERROS =====');
  console.log(rep.result && rep.result.value);

  /* ---- capturas de tela: normal e com flash de dano ativo ---- */
  const { writeFileSync } = await import('node:fs');
  const shot = async (name) => {
    const s = await ws.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(path.join(here, name), Buffer.from(s.data, 'base64'));
    console.log('  screenshot ->', name);
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  await ws.send('Runtime.evaluate', { expression: 'window.__spawnWild()' });
  const spawned = await ws.send('Runtime.evaluate', {
    expression: `new Promise(res=>{ const t=Date.now(); const iv=setInterval(()=>{
        if(window.Game.wild && window.Game.wild.engaged){ clearInterval(iv); res('engaged'); }
        else if(Date.now()-t>20000){ clearInterval(iv); res('timeout'); } },60); })`,
    awaitPromise: true, returnByValue: true
  });
  console.log('selvagem:', spawned.result && spawned.result.value);
  await wait(200);
  await shot('shot_normal.png');

  /* congela o dano letal no mesmo quadro em que o flash é aplicado */
  await ws.send('Runtime.evaluate', { expression: 'window.__forceFlash()' });
  await wait(60);
  await shot('shot_flash.png');

  ws.close();
}catch(e){
  console.error('Falha do driver:', e.message);
  code = 1;
}finally{
  try{ proc.kill(); }catch(e){}
}
process.exit(code);
