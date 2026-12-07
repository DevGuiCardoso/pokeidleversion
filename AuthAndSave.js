/* ============================================================
   POKÉ-IDLE RPG — AUTH & SAVE (camada de UI/aplicação)
   - Login/registro multi-perfil com hash simulado (localStorage)
   - Salvamento automático (localStorage) + cache de sprites (IndexedDB)
   - HUD em tempo real, console de combate, toasts
   - Modais: Pokédex, Mochila/Loja, Market (Ouro/P2P), Shop, RMT, Admin, Equipe e Conquistas
   - Batalha demo animada ao fundo da tela de login
   ============================================================ */
(function(){
'use strict';

const $  = (sel, el)=> (el||document).querySelector(sel);
const $$ = (sel, el)=> Array.from((el||document).querySelectorAll(sel));

/* ---------------- Persistência de contas ---------------- */
const LS_ACC = 'pi_accounts', LS_SES = 'pi_session';
const LS_GLOBAL_EVENTS = 'pi_global_events';
/*const ADMIN_USER = 'Admin', ADMIN_PASS = 'admin123';*/

function hashPass(str){
  /* hash simulado (djb2 com salt, 3 rodadas) — troque por bcrypt no backend real */
  let h = 5381;
  const salted = 'pokeidle::' + str + '::v1';
  for(let round=0; round<3; round++){
    for(let i=0;i<salted.length;i++){
      h = ((h<<5) + h + salted.charCodeAt(i) + round*7) | 0;
    }
    h = (h ^ (h>>>15)) | 0;
  }
  return 'h' + (h>>>0).toString(36) + '_' + salted.length.toString(36);
}
function loadAccounts(){
  try{ return JSON.parse(localStorage.getItem(LS_ACC) || '{}'); }catch(e){ return {}; }
}
function persistAccounts(accs){
  try{ localStorage.setItem(LS_ACC, JSON.stringify(accs)); }catch(e){}
}
function getSession(){ return localStorage.getItem(LS_SES); }
function setSession(name){ localStorage.setItem(LS_SES, name); }

/* Cria a conta administrativa padrão sem sobrescrever contas já existentes. */
function ensureAdminAccount(){
  const accs = loadAccounts();
  const key = ADMIN_USER.toLowerCase();
  if(!accs[key]){
    const save = PokeDB.startSave(ADMIN_USER, 'charmander');
    accs[key] = {
      name:ADMIN_USER, hash:hashPass(ADMIN_PASS), role:'admin',
      created:Date.now(), last:Date.now(), starter:'charmander', save
    };
  }else{
    accs[key].role = 'admin';
    if(!accs[key].save) accs[key].save = PokeDB.startSave(ADMIN_USER, accs[key].starter || 'charmander');
  }
  persistAccounts(accs);
  return accs[key];
}

/* Eventos globais compartilhados entre as contas/abas deste navegador. */
function loadGlobalEvents(){
  let data = {version:1, active:{}};
  try{ data = JSON.parse(localStorage.getItem(LS_GLOBAL_EVENTS) || '{}') || data; }catch(e){}
  const now = Date.now();
  const active = {};
  for(const type of Object.keys(PokeDB.EVENT_TYPES)){
    const event = data.active && data.active[type];
    if(!event) continue;
    const percent = Number(event.percent);
    if(!Number.isFinite(percent) || percent <= 0) continue;
    if(event.endsAt && Number(event.endsAt) <= now) continue;
    active[type] = {
      type, percent,
      startedAt:Number(event.startedAt) || now,
      endsAt:Number(event.endsAt) || 0,
      durationMinutes:Number(event.durationMinutes) || 0,
      startedBy:event.startedBy || 'Admin'
    };
  }
  const cleaned = {version:1, active};
  const storedCount = Object.keys(data.active || {}).length;
  if(storedCount !== Object.keys(active).length) persistGlobalEvents(cleaned);
  return cleaned;
}
function persistGlobalEvents(events){
  try{ localStorage.setItem(LS_GLOBAL_EVENTS, JSON.stringify(events)); }catch(e){}
}

/* ---------------- Helper de imagens de Pokémon ---------------- */
function monImg(dex, shiny, size){
  const fallback = SpriteGen.staticURL(dex);
  const src = shiny ? SpriteGen.animatedURL(dex, true) : SpriteGen.iconURL(dex);
  const st = size ? `width="${size}" height="${size}"` : '';
  const cls = shiny ? ' class="shiny"' : '';
  return `<img ${cls} ${st} src="${src}" onerror="this.onerror=null;this.src='${fallback}'" alt="">`;
}

/* ============================================================
   APP
   ============================================================ */
const App = {
  account:null, demo:null, pollTimer:null, saveTimer:null,
  selStarter:'charmander', dexSel:null, bagTab:'bag',
  marketTab:'instant', p2pCreateOpen:false, p2pSelectedItem:null,
  _lastActiveImg:'', _lastTeamSig:'', _lastCapSig:'', _lastEventSig:'', _lastInvSig:'', _pokeDetailUid:null,

  /* ================= INICIALIZAÇÃO ================= */
  init(){
    MapUI.init();
    ensureAdminAccount();
    this.buildStarters();
    this.buildProfileChips();
    this.wireAuth();
    this.wireGame();

    const ses = getSession();
    const accs = loadAccounts();
    if(ses && accs[ses] && accs[ses].save){
      this.startGame(accs[ses]);
    }else{
      this.startDemo();
    }
    window.addEventListener('beforeunload', ()=>this.saveNow());
    window.addEventListener('storage', (e)=>{
      if(e.key === LS_GLOBAL_EVENTS && window.Game && Game.running) this.refreshGlobalEvents();
      if(e.key === window.P2PMarket.storageKey && !$('#marketModal').classList.contains('hidden')){
        this.renderMarket();
      }
      if(e.key === LS_ACC && window.Game && Game.running && this.account){
        const rec = loadAccounts()[this.account.name.toLowerCase()];
        if(rec && rec.save){
          if(rec.save.inv) Game.inv = {...rec.save.inv};
          if(Number.isFinite(rec.save.gold)) Game.player.gold = rec.save.gold;
          if(Number.isFinite(rec.save.diamonds)) Game.player.diamonds = rec.save.diamonds;
          if(!$('#marketModal').classList.contains('hidden')) this.renderMarket();
          if(!$('#adminModal').classList.contains('hidden')) this.renderAdmin();
        }
      }
    });
  },

  /* ================= TELA DE LOGIN ================= */
  startDemo(){
    /* batalha automática animada ao fundo da autenticação */
    const cv = $('#authCanvas');
    if(this.demo) this.demo.stop();
    const demoSave = PokeDB.startSave('Demo', 'charmander');
    demoSave.area = 'praia_azure';
    demoSave.inv = {pokeball:999, greatball:999, ultraball:99, masterball:9, potion:99, superpotion:99};
    demoSave.settings.autoHunt = true;
    demoSave.settings.autoCapture = false;
    demoSave.settings.daylight = 'auto';
    Sfx.setMuted(true);
    this.demo = new window.GameEngineCls();
    this.demo.boot(cv, demoSave, {demo:true});
    this.demo.spawnT = 0.6;
  },
  stopDemo(){
    if(this.demo){ this.demo.stop(); this.demo = null; }
  },

  buildStarters(){
    const row = $('#starterRow');
    row.innerHTML = PokeDB.STARTERS.map(key=>{
      const sp = PokeDB.sp(key);
      const badges = sp.types.map(t=>`<span class="badge" style="background:${PokeDB.TYPE_COLORS[t]}">${cap(t)}</span>`).join(' ');
      return `<div class="starter ${key===this.selStarter?'sel':''}" data-starter="${key}">
        <img src="${SpriteGen.animatedURL(sp.dex)}" onerror="this.onerror=null;this.src='${SpriteGen.staticURL(sp.dex)}'">
        <span class="sname">${sp.name}</span><span class="stype">${badges}</span>
      </div>`;
    }).join('');
    $$('.starter', row).forEach(el=>{
      el.addEventListener('click', ()=>{
        this.selStarter = el.dataset.starter;
        $$('.starter', row).forEach(s=>s.classList.toggle('sel', s===el));
        Sfx.play('click');
      });
    });
  },

  buildProfileChips(){
    const accs = loadAccounts();
    const names = Object.values(accs).sort((a,b)=>(b.last||0)-(a.last||0)).slice(0,6);
    $('#profileChips').innerHTML = names.length
      ? '<label style="margin:0">Perfis salvos:</label>' : '';
    for(const a of names){
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.textContent = a.name;
      chip.addEventListener('click', ()=>{ $('#loginName').value = a.name; $('#loginPass').focus(); });
      $('#profileChips').appendChild(chip);
    }
  },

  wireAuth(){
    $$('.tab[data-authtab]').forEach(tab=>{
      tab.addEventListener('click', ()=>{
        $$('.tab[data-authtab]').forEach(t=>t.classList.toggle('active', t===tab));
        $('#loginForm').classList.toggle('hidden', tab.dataset.authtab!=='login');
        $('#registerForm').classList.toggle('hidden', tab.dataset.authtab!=='register');
        Sfx.play('click');
      });
    });

    $('#loginForm').addEventListener('submit', (e)=>{
      e.preventDefault();
      const name = $('#loginName').value.trim();
      const pass = $('#loginPass').value;
      const accs = loadAccounts();
      const rec = accs[name.toLowerCase()];
      if(!rec){ return this.authErr('login', 'Conta não encontrada. Crie uma!'); }
      if(rec.hash !== hashPass(pass)){ return this.authErr('login', 'Senha incorreta!'); }
      if(!rec.save){ rec.save = PokeDB.startSave(rec.name, rec.starter || 'charmander'); }
      rec.last = Date.now();
      persistAccounts(accs);
      this.startGame(rec);
    });

    $('#registerForm').addEventListener('submit', (e)=>{
      e.preventDefault();
      const name = $('#regName').value.trim();
      const pass = $('#regPass').value;
      if(name.length < 3 || name.length > 14) return this.authErr('register', 'Nome: 3 a 14 caracteres.');
      if(!/^[A-Za-z0-9_]+$/.test(name)) return this.authErr('register', 'Use apenas letras, números e _');
      if(pass.length < 3) return this.authErr('register', 'Senha muito curta (mín. 3).');
      const accs = loadAccounts();
      const key = name.toLowerCase();
      if(accs[key]) return this.authErr('register', 'Este nome já existe!');
      const save = PokeDB.startSave(name, this.selStarter);
      const rec = {name, hash:hashPass(pass), created:Date.now(), last:Date.now(), starter:this.selStarter, save};
      accs[key] = rec;
      persistAccounts(accs);
      setSession(key);
      this.startGame(rec);
    });
  },
  authErr(which, msg){
    const el = $('#'+which+'Err');
    el.textContent = msg;
    Sfx.play('deny');
    setTimeout(()=>{ el.textContent=''; }, 3500);
  },

  /* ================= INÍCIO DO JOGO ================= */
  isAdmin(){
    return !!(this.account && this.account.role === 'admin');
  },
  startGame(account){
    this.account = account;
    this.stopDemo();
    Sfx.unlock();
    Sfx.setMuted(!!(account.save.settings && account.save.settings.mute));

    $('#authLayer').classList.add('hidden');
    $('#gameRoot').classList.remove('hidden');
    document.body.classList.remove('auth-open');
    $('#btnAdmin').classList.toggle('hidden', !this.isAdmin());

    const accs = loadAccounts();
    const key = account.name.toLowerCase();
    if(accs[key]) accs[key].last = Date.now();
    persistAccounts(accs);
    setSession(key);

    window.Game.boot($('#gameCanvas'), account.save, {
      fadeEl:  $('#fadeOverlay'),
      areaTagEl: $('#areaTag'),
      logHook:  (msg, cls)=>this.appendLog(msg, cls),
      toastHook:(msg)=>this.toast(msg),
      saveHook: (data)=>{ account.save = data; this.persistSave(); }
    });
    PFX.textsEnabled = account.save.settings.floats !== false;
    this.refreshGlobalEvents();

    this.refreshHUD();
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(()=>this.refreshHUD(), 220);
    clearInterval(this.saveTimer);
    this.saveTimer = setInterval(()=>this.saveNow(), 15000);
  },

  persistSave(){
    if(!this.account) return;
    const accs = loadAccounts();
    const key = this.account.name.toLowerCase();
    if(accs[key]){ accs[key].save = this.account.save; }
    persistAccounts(accs);
  },
  saveNow(){
    if(!this.account || !window.Game || !Game.running || Game.demo) return;
    this.account.save = Game.getSaveData();
    this.persistSave();
  },

  logout(){
    this.saveNow();
    localStorage.removeItem(LS_SES);
    window.removeEventListener('beforeunload', this._onUnload);
    location.reload();
  },

  /* ================= LOG / TOAST ================= */
  appendLog(msg, cls){
    const con = $('#console');
    const near = con.scrollHeight - con.scrollTop - con.clientHeight < 60;
    const div = document.createElement('div');
    div.className = 'line ' + (cls||'info');
    div.innerHTML = msg;
    con.appendChild(div);
    while(con.children.length > 90) con.removeChild(con.firstChild);
    if(near) con.scrollTop = con.scrollHeight;
  },
  toast(msg, kind){
    const host = $('#toasts');
    while(host.children.length >= 5) host.removeChild(host.firstChild);
    const t = document.createElement('div');
    t.className = 'toast ' + (kind||'');
    t.innerHTML = msg;
    host.appendChild(t);
    setTimeout(()=>t.classList.add('fadeout'), 2800);
    setTimeout(()=>t.remove(), 3300);
  },

  /* ================= WIRE DA INTERFACE ================= */
  wireGame(){
    /* modais via barra superior */
    $$('[data-modal]').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        Sfx.play('click');
        this.openModal(btn.dataset.modal);
      });
    });
    $$('.modal-back').forEach(back=>{
      back.addEventListener('click', (e)=>{
        if(e.target === back) back.classList.add('hidden');
      });
      $$('[data-close]', back).forEach(b=>{
        b.addEventListener('click', ()=>back.classList.add('hidden'));
      });
    });

    $('#btnMute').addEventListener('click', ()=>{
      const m = !(Game.settings ? Game.settings.mute : false);
      Game.setSetting('mute', m);
      $('#btnMute').textContent = m ? '🔇' : '🔊';
    });
    $('#btnLogout').addEventListener('click', ()=>this.logout());

    /* barra do selvagem */
    $('#btnSearch').addEventListener('click', ()=>Game.searchNow());
    $('#btnCapture').addEventListener('click', ()=>Game.throwBall(Game.settings.ballChoice));
    $('#btnFlee').addEventListener('click', ()=>Game.flee());
    $('#btnCenter').addEventListener('click', ()=>Game.goCenter());

    /* evolução */
    $('#btnEvolve').addEventListener('click', ()=>Game.evolveActive());

    /* automações */
    $('#tgHunt').addEventListener('change', e=>Game.setSetting('autoHunt', e.target.checked));
    $('#tgCapture').addEventListener('change', e=>{
      const enabled = Game.setSetting('autoCapture', e.target.checked);
      if(!enabled){
        e.target.checked = false;
        this.toast('Auto-captura exclusiva para contas VIP.', 'danger');
        Sfx.play('deny');
      }
    });
    $('#tgShinyOnly').addEventListener('change', e=>Game.setSetting('shinyOnly', e.target.checked));
    $('#tgPotion').addEventListener('change', e=>Game.setSetting('autoPotion', e.target.checked));
    $('#selAutoBall').addEventListener('change', e=>Game.setSetting('autoBallChoice', e.target.value));
    $('#selBall').addEventListener('change', e=>Game.setSetting('ballChoice', e.target.value));
    $('#rngPotion').addEventListener('input', e=>{
      $('#rngPotionVal').textContent = e.target.value + '%';
      Game.setSetting('potionPct', parseInt(e.target.value, 10));
    });

    /* consumíveis especiais no inventário rápido */
    $('#invList').addEventListener('click', (e)=>{
      const button = e.target.closest('[data-quick-use]');
      if(!button) return;
      const result = Game.useItem(button.dataset.quickUse);
      if(!result || !result.ok){
        this.toast((result && result.error) || 'Não foi possível usar o item.', 'danger');
        Sfx.play('deny');
      }else{
        this.toast(`${PokeDB.ITEMS[button.dataset.quickUse].name} usado!`, 'info');
      }
      this.refreshHUD();
    });

    /* painel de captura (delegação) */
    $('#captureList').addEventListener('click', (e)=>{
      const btn = e.target.closest('[data-cap]');
      if(btn) Game.throwBall(Game.settings.ballChoice, btn.dataset.cap);
    });
  },

  openModal(id){
    const modal = $('#'+id);
    if(!modal) return;
    if(id === 'adminModal' && !this.isAdmin()){
      this.toast('Acesso restrito ao Admin.', 'danger');
      Sfx.play('deny');
      return;
    }
    modal.classList.remove('hidden');
    if(id==='mapModal') MapUI.open();
    else if(id==='dexModal') this.renderDex();
    else if(id==='bagModal') this.renderBag();
    else if(id==='marketModal') this.renderMarket();
    else if(id==='shopModal') this.renderShop();
    else if(id==='rmtModal') this.renderRMT();
    else if(id==='adminModal') this.renderAdmin();
    else if(id==='teamModal') this.renderTeam();
    else if(id==='pokeDetailModal') this.renderPokeDetail(this._pokeDetailUid);
    else if(id==='achModal') this.renderAch();
    else if(id==='setModal') this.renderSettings();
  },

  travel(areaId){
    Game.travelToArea(areaId);
  },

  /* ================= EVENTOS GLOBAIS ================= */
  refreshGlobalEvents(){
    if(!window.Game || !Game.running) return;
    const events = loadGlobalEvents();
    Game.setGlobalEvents(events);
    const activeTypes = Object.keys(events.active);
    const signature = activeTypes.map(type=>{
      const event = events.active[type];
      return `${type}:${event.percent}:${event.endsAt}`;
    }).join('|');
    if(signature && signature !== this._lastEventSig){
      const names = activeTypes.map(type=>PokeDB.EVENT_TYPES[type].name).join(', ');
      this.toast(`🌐 Evento global ativo: ${names}`, 'info');
    }
    this._lastEventSig = signature;
    this.renderGlobalEventBanner(events);
  },
  renderGlobalEventBanner(events){
    const banner = $('#globalEventBanner');
    const active = events && events.active ? events.active : {};
    const types = Object.keys(active);
    if(!types.length){
      banner.innerHTML = '';
      banner.classList.add('hidden');
      return;
    }
    const now = Date.now();
    banner.innerHTML = '<span class="global-events-title">🌐 EVENTOS GLOBAIS</span>' + types.map(type=>{
      const event = active[type];
      const cfg = PokeDB.EVENT_TYPES[type];
      const remaining = event.endsAt ? Math.max(0, event.endsAt - now) : 0;
      return `<span class="global-event-chip event-${type}">${cfg.icon} ${cfg.name} +${event.percent}% · ${formatDuration(remaining)}</span>`;
    }).join('');
    banner.classList.remove('hidden');
  },

  /* ================= HUD (polling) ================= */
  refreshHUD(){
    if(!this.account || !Game.running) return;
    this.refreshGlobalEvents();
    const hud = Game.getHUD();

    /* ---- treinador ---- */
    $('#hudName').textContent = hud.trainer.name;
    $('#hudLevel').textContent = 'Nv ' + hud.trainer.level;
    const accPct = Math.min(100, hud.trainer.xp / hud.trainer.xpNext * 100);
    $('#hudXpFill').style.width = accPct + '%';
    $('#hudXpTxt').textContent = `${hud.trainer.xp} / ${hud.trainer.xpNext} XP`;
    $('#hudGold').textContent = hud.trainer.gold.toLocaleString('pt-BR');
    $('#hudDiamond').textContent = hud.trainer.diamonds.toLocaleString('pt-BR');
    const cosmeticEl = $('#hudCosmetic');
    if(hud.trainer.equippedCosmetic){
      cosmeticEl.innerHTML = `<span>${hud.trainer.cosmeticIcon || '✨'}</span><b>${hud.trainer.cosmeticName || 'Decorativo'}</b>`;
      cosmeticEl.classList.remove('hidden');
    }else{
      cosmeticEl.innerHTML = '';
      cosmeticEl.classList.add('hidden');
    }
    const vipEl = $('#hudVip');
    if(hud.trainer.vipActive){
      vipEl.innerHTML = `👑 VIP · ${hud.trainer.vipDaysLeft} dia(s)`;
      vipEl.classList.remove('hidden');
    }else{
      vipEl.innerHTML = '';
      vipEl.classList.add('hidden');
    }
    const hotChocolateEl = $('#hudHotChocolate');
    if(hud.trainer.hotChocolateRemainingMs > 0){
      $('#hudHotChocolateTime').textContent = formatDuration(hud.trainer.hotChocolateRemainingMs);
      hotChocolateEl.classList.remove('hidden');
    }else{
      hotChocolateEl.classList.add('hidden');
    }
    $('#userChip').textContent = `${hud.trainer.name} · Nv ${hud.trainer.level}`;

    /* ---- pokémon ativo ---- */
    if(hud.active){
      const a = hud.active;
      const imgKey = a.key + (a.shiny?':s':'');
      const img = $('#activeImg');
      if(this._lastActiveImg !== imgKey){
        this._lastActiveImg = imgKey;
        const dex = PokeDB.sp(a.key).dex;
        img.onerror = ()=>{ img.onerror=null; img.src = SpriteGen.staticURL(dex); };
        img.src = a.shiny ? SpriteGen.animatedURL(dex, true) : SpriteGen.animatedURL(dex);
      }
      $('#activeName').innerHTML = (a.shiny?'<span class="shiny-emoji">✨</span> ':'') + a.name;
      $('#activeLvl').textContent = 'Nv ' + a.lvl;
      const hpPct = a.hp / a.maxHp * 100;
      const hpBar = $('#activeHpFill');
      hpBar.style.width = hpPct + '%';
      hpBar.parentElement.classList.toggle('low', hpPct<=50 && hpPct>25);
      hpBar.parentElement.classList.toggle('crit', hpPct<=25);
      $('#activeHpTxt').textContent = `${a.hp} / ${a.maxHp} HP`;
      $('#activeXpFill').style.width = Math.min(100, a.xp/a.xpNext*100) + '%';
      $('#activeXpTxt').textContent = `${a.xp} / ${a.xpNext} XP`;
      const evoBtn = $('#btnEvolve');
      if(a.canEvolve){
        evoBtn.disabled = false;
        evoBtn.innerHTML = `✨ Evoluir para ${a.evoName}!`;
      }else if(a.evoName){
        evoBtn.disabled = true;
        evoBtn.innerHTML = `✨ Evolui no Nv ${a.evoLvl}`;
      }else{
        evoBtn.disabled = true;
        evoBtn.innerHTML = '✨ Sem evolução';
      }
    }

    /* ---- equipe (coluna esquerda) ---- */
    const teamSig = hud.team.map(m=>m.uid+m.lvl+Math.round(m.hp/m.maxHp*20)+(m.active?'*':'')).join('|');
    if(teamSig !== this._lastTeamSig){
      this._lastTeamSig = teamSig;
      $('#teamCount').textContent = hud.team.length + '/6';
      $('#teamList').innerHTML = hud.team.map(m=>{
        const dex = PokeDB.sp(m.key).dex;
        return `<div class="team-row ${m.active?'active':''}" data-uid="${m.uid}" title="Clique para colocar em campo">
          ${monImg(dex, m.shiny, 34)}
          <div class="tinfo">
            <div class="tname">${m.shiny?'<span class="shiny-emoji">✨</span> ':''}${m.name}</div>
            <div class="mini-hp"><i style="width:${Math.round(m.hp/m.maxHp*100)}%"></i></div>
          </div>
          <span class="tlvl">Nv ${m.lvl}</span>
          ${m.active?'<span class="active-mark">⚔</span>':''}
        </div>`;
      }).join('');
      $$('#teamList .team-row').forEach(row=>{
        row.addEventListener('click', ()=>Game.setActive(row.dataset.uid));
      });
    }

    /* ---- barra do selvagem ---- */
    const wi = $('#wildInfo');
    if(hud.wild){
      wi.innerHTML = `<b>${hud.wild.name}</b> selvagem — Nv ${hud.wild.lvl}` +
        (hud.wild.shiny ? ' <span class="shinytag"><span class="shiny-emoji">✨</span> Shiny!</span>' : '') +
        ` <small>(${hud.wild.hp}/${hud.wild.maxHp} HP)</small>`;
    }else if(hud.fainted.length){
      wi.innerHTML = '🎯 Pokémon enfraquecido no chão!';
    }else if(hud.state==='battle' || hud.state==='encounter'){
      wi.textContent = 'Aproximando...';
    }else{
      wi.textContent = 'Explore o mato alto...';
    }
    $('#btnSearch').disabled = !(hud.state==='roam' && !hud.wild);
    $('#btnCapture').disabled = !((hud.wild && (hud.state==='battle'||hud.state==='encounter')) || hud.fainted.length);
    $('#btnFlee').disabled = !(hud.state==='battle' || hud.state==='encounter');

    /* ---- painel de captura ---- */
    const capSig = hud.fainted.map(f=>f.uid+Math.round(f.pct*30)).join('|');
    $('#capturePanel').classList.toggle('hidden', hud.fainted.length===0);
    if(capSig !== this._lastCapSig){
      this._lastCapSig = capSig;
      $('#captureList').innerHTML = hud.fainted.map(f=>{
        const dex = PokeDB.sp(f.key).dex;
        return `<div class="cp-item">
          ${monImg(dex, f.shiny, 30)}
          <div class="cpinfo">
            <div class="cpname">${f.shiny?'✨ ':''}${f.name} Nv ${f.lvl}</div>
            <div class="cptimer"><i style="width:${Math.round(f.pct*100)}%"></i></div>
          </div>
          <button class="btn small gold" data-cap="${f.uid}">🎯</button>
        </div>`;
      }).join('');
    }

    /* ---- inventário rápido ---- */
    const invSig = Object.keys(PokeDB.ITEMS).map(k=>k + ':' + (hud.inv[k] || 0)).join('|');
    if(invSig !== this._lastInvSig){
      this._lastInvSig = invSig;
      $('#invList').innerHTML = Object.keys(PokeDB.ITEMS).map(k=>{
        const it = PokeDB.ITEMS[k];
        const n = hud.inv[k] || 0;
        const usable = it.kind === 'potion' || it.kind === 'candy' || it.kind === 'event';
        return `<div class="inv-item" title="${it.name}: ${it.desc}">
          <span class="ball-ico" style="background:${it.color}">${it.icon || '•'}</span>
          <span class="inv-label">${it.name}</span><b>${n}</b>
          ${usable ? `<button class="btn tiny" data-quick-use="${k}" ${n <= 0 ? 'disabled' : ''}>Usar</button>` : ''}
        </div>`;
      }).join('');
    }

    /* ---- estatísticas ---- */
    $('#statRows').innerHTML = `
      <div class="srow"><span>⚔ Vencidos</span><b>${hud.stats.kills}</b></div>
      <div class="srow"><span>🎯 Capturas</span><b>${hud.stats.captures}</b></div>
      <div class="srow"><span>✨ Shiny</span><b>${hud.stats.shinyCaptures}</b></div>
      <div class="srow"><span>🌠 Evoluções</span><b>${hud.stats.evolutions}</b></div>
      <div class="srow"><span>📦 Na caixa</span><b>${hud.boxCount}</b></div>
      <div class="srow"><span>📍 Área</span><b>${hud.areaName}</b></div>`;

    /* ---- controles refletidos ---- */
    if(Game.settings){
      const vipActive = !!hud.trainer.vipActive;
      if($('#tgHunt').checked !== !!Game.settings.autoHunt) $('#tgHunt').checked = !!Game.settings.autoHunt;
      if($('#tgCapture').checked !== !!Game.settings.autoCapture) $('#tgCapture').checked = !!Game.settings.autoCapture;
      $('#tgCapture').disabled = !vipActive;
      $('#tgShinyOnly').disabled = !vipActive;
      $('#vipAutoLock').classList.toggle('hidden', vipActive);
      if($('#tgShinyOnly').checked !== !!Game.settings.shinyOnly) $('#tgShinyOnly').checked = !!Game.settings.shinyOnly;
      if($('#tgPotion').checked !== !!Game.settings.autoPotion) $('#tgPotion').checked = !!Game.settings.autoPotion;
      if($('#selAutoBall').value !== (Game.settings.autoBallChoice || Game.settings.ballChoice)) $('#selAutoBall').value = Game.settings.autoBallChoice || Game.settings.ballChoice;
      if($('#selBall').value !== Game.settings.ballChoice) $('#selBall').value = Game.settings.ballChoice;
      if(parseInt($('#rngPotion').value,10) !== Game.settings.potionPct){
        $('#rngPotion').value = Game.settings.potionPct;
        $('#rngPotionVal').textContent = Game.settings.potionPct + '%';
      }
      $('#btnMute').textContent = Game.settings.mute ? '🔇' : '🔊';
    }

    /* modais abertos que precisam de refresh leve */
    if(!$('#teamModal').classList.contains('hidden')) this.renderTeam();
    if(!$('#setModal').classList.contains('hidden')) this.renderSettingsLive();
  },

  /* ================= POKÉDEX ================= */
  renderDex(){
    const p = Game.player;
    const all = Object.values(PokeDB.SPECIES).sort((a,b)=>a.dex-b.dex);
    const caught = Object.keys(p.dex.caught).length;
    const seen = Object.keys(p.dex.seen).length;
    $('#dexCount').textContent = `${caught}/${all.length} capturados · ${seen} vistos`;

    let detail = '<div class="dex-unknown">Selecione um Pokémon para ver os detalhes.</div>';
    if(this.dexSel){
      const sp = PokeDB.sp(this.dexSel);
      const known = p.dex.caught[sp.key] || p.dex.seen[sp.key];
      if(sp){
        const badges = sp.types.map(t=>`<span class="badge" style="background:${PokeDB.TYPE_COLORS[t]}">${cap(t)}</span>`).join(' ');
        const evoTxt = sp.evoTo
          ? `Evolui para <b>${PokeDB.sp(Array.isArray(sp.evoTo)?sp.evoTo[0]:sp.evoTo).name}</b> no nível ${sp.evoLvl}.`
          : 'Não evolui.';
        const areaTxt = PokeDB.AREAS.filter(a=>a.spawns.some(s=>s.sp===sp.key))
          .map(a=>a.name).slice(0,3).join(', ') || '—';
        detail = `<div class="dex-detail">
          <img src="${SpriteGen.animatedURL(sp.dex, false)}" onerror="this.onerror=null;this.src='${SpriteGen.staticURL(sp.dex)}'">
          <div class="dd-info">
            <div class="dd-name">#${String(sp.dex).padStart(3,'0')} ${sp.name} ${p.dex.caught[sp.key]?'· ⭕':''}</div>
            <div>${badges}</div>
            <div class="dd-stats">
              <span>❤ ${sp.base.hp}</span><span>⚔ ${sp.base.atk}</span>
              <span>🛡 ${sp.base.def}</span><span>💨 ${sp.base.spd}</span>
              <span>🎯 ${sp.catch}</span>
            </div>
            <div class="dd-evo">${known ? evoTxt : '??? — capture para saber mais.'}</div>
            <div class="dd-evo">Habitat: ${known ? areaTxt : '???'}</div>
          </div>
        </div>`;
      }
    }

    $('#dexBody').innerHTML = detail +
      '<div class="dex-grid">' + all.map(sp=>{
        const caughtK = p.dex.caught[sp.key], seenK = p.dex.seen[sp.key];
        return `<div class="dex-cell ${caughtK?'caught':(seenK?'seen':'')}" data-dex="${sp.key}" title="${caughtK||seenK?sp.name:'???'}">
          <img src="${SpriteGen.iconURL(sp.dex)}" onerror="this.onerror=null;this.src='${SpriteGen.staticURL(sp.dex)}'">
          <div class="dname">${caughtK||seenK ? sp.name : '???'}</div>
          <div class="dball">${caughtK?'⭕':(seenK?'👀':'')}</div>
        </div>`;
      }).join('') + '</div>';

    $$('#dexBody .dex-cell').forEach(cell=>{
      cell.addEventListener('click', ()=>{
        this.dexSel = cell.dataset.dex;
        Sfx.play('click');
        this.renderDex();
      });
    });
  },

  /* ================= MOCHILA / LOJA ================= */
  renderBag(){
    const gold = Game.player.gold;
    const tab = this.bagTab;
    let html = `<div class="row between" style="margin-bottom:8px">
      <span>🪙 Ouro disponível:</span><b class="goldtxt">${gold.toLocaleString('pt-BR')}</b></div>
      <div class="bag-tabs">
        <button class="btn small ${tab==='bag'?'active':''}" data-bagtab="bag">🎒 Mochila</button>
        <button class="btn small ${tab==='shop'?'active':''}" data-bagtab="shop">🛒 Loja de Ouro</button>
      </div>`;

    if(tab === 'bag'){
      html += Object.keys(PokeDB.ITEMS).map(k=>{
        const it = PokeDB.ITEMS[k];
        const n = Game.inv[k] || 0;
        const usable = it.kind==='potion' || it.kind==='candy' || it.kind==='event';
        return `<div class="shop-row">
          <span class="si-ico" style="background:${it.color}">${it.icon || '•'}</span>
          <div class="si-info"><div class="si-name">${it.name} <small>x${n}</small></div>
          <div class="si-desc">${it.desc}</div></div>
          ${usable ? `<button class="btn small" data-use="${k}" ${n<=0?'disabled':''}>Usar</button>`
                   : `<span class="pill">x${n}</span>`}
        </div>`;
      }).join('');
    }else{
      html += Object.keys(PokeDB.ITEMS).filter(k=>PokeDB.ITEMS[k].buyable !== false).map(k=>{
        const it = PokeDB.ITEMS[k];
        const can = gold >= it.price;
        return `<div class="shop-row">
          <span class="si-ico" style="background:${it.color}">${it.icon || '•'}</span>
          <div class="si-info"><div class="si-name">${it.name}</div>
          <div class="si-desc">${it.desc}</div></div>
          <b>🪙 ${it.price.toLocaleString('pt-BR')}</b>
          <button class="btn small gold" data-buy="${k}" ${can?'':'disabled'}>Comprar</button>
        </div>`;
      }).join('');
    }
    $('#bagBody').innerHTML = html;

    $$('#bagBody [data-bagtab]').forEach(b=>{
      b.addEventListener('click', ()=>{ this.bagTab = b.dataset.bagtab; Sfx.play('click'); this.renderBag(); });
    });
    $$('#bagBody [data-use]').forEach(b=>{
      b.addEventListener('click', ()=>{
        const result = Game.useItem(b.dataset.use);
        if(!result || !result.ok){
          this.toast((result && result.error) || 'Não foi possível usar o item.', 'danger');
          Sfx.play('deny');
        }else{
          this.toast(`${PokeDB.ITEMS[b.dataset.use].name} usado!`, 'info');
        }
        this.renderBag();
        this.refreshHUD();
      });
    });
    $$('#bagBody [data-buy]').forEach(b=>{
      b.addEventListener('click', ()=>{
        const k = b.dataset.buy;
        const it = PokeDB.ITEMS[k];
        if(Game.player.gold < it.price){ Sfx.play('deny'); return; }
        Game.player.gold -= it.price;
        Game.inv[k] = (Game.inv[k]||0) + 1;
        Sfx.play('coin');
        Game.log(`Comprou <b>${it.name}</b> por ${it.price} de ouro.`, 'gold');
        Game.save();
        this.renderBag();
        this.refreshHUD();
      });
    });
  },

  /* ================= MARKET: OURO + P2P ================= */
  renderMarket(){
    const tab = this.marketTab;
    $('#marketBody').innerHTML = `<div class="market-tabs">
        <button class="btn small ${tab==='instant'?'active':''}" data-market-tab="instant">🪙 Venda por Ouro</button>
        <button class="btn small ${tab==='p2p'?'active':''}" data-market-tab="p2p">🤝 Venda entre Jogadores</button>
      </div><div id="marketTabBody"></div>`;

    $$('#marketBody [data-market-tab]').forEach(button=>{
      button.addEventListener('click', ()=>{
        this.marketTab = button.dataset.marketTab;
        this.p2pCreateOpen = false;
        this.p2pSelectedItem = null;
        Sfx.play('click');
        this.renderMarket();
      });
    });

    if(tab === 'p2p') this.renderP2PMarket();
    else this.renderInstantMarket();
  },

  renderInstantMarket(){
    const gold = Game.player.gold;
    const keys = Object.keys(PokeDB.ITEMS);
    const html = `<div class="economy-summary">
        <span>🪙 Ouro disponível</span><b class="goldtxt">${gold.toLocaleString('pt-BR')}</b>
      </div>
      <p class="economy-note">Venda itens do seu inventário por ouro. O Market paga o preço unitário abaixo, sem taxa de venda.</p>
      <div class="economy-list">` + keys.map(k=>{
        const it = PokeDB.ITEMS[k];
        const stock = Game.inv[k] || 0;
        const unit = Number.isFinite(it.sellPrice) ? it.sellPrice : Math.floor(it.price * 0.5);
        return `<div class="shop-row market-row" data-market-row="${k}">
          <span class="si-ico" style="background:${it.color}">${it.icon || '•'}</span>
          <div class="si-info">
            <div class="si-name">${it.name} <small>estoque: ${stock}</small></div>
            <div class="si-desc">${it.desc}</div>
          </div>
          <label class="qty-field">Qtd.
            <input type="number" min="1" max="${stock}" value="1" data-market-qty="${k}" ${stock ? '' : 'disabled'}>
          </label>
          <b class="goldtxt market-total" data-market-total="${k}">🪙 ${unit.toLocaleString('pt-BR')}</b>
          <button class="btn small gold" data-market-sell="${k}" ${stock ? '' : 'disabled'}>Vender</button>
        </div>`;
      }).join('') + '</div>';

    $('#marketTabBody').innerHTML = html;

    const updateMarketTotal = (input)=>{
      const k = input.dataset.marketQty;
      const stock = Game.inv[k] || 0;
      const qty = Math.max(1, Math.min(stock, parseInt(input.value, 10) || 1));
      const unit = PokeDB.ITEMS[k].sellPrice || Math.floor(PokeDB.ITEMS[k].price * 0.5);
      const total = $(`#marketTabBody [data-market-total="${k}"]`);
      if(total) total.textContent = `🪙 ${(unit * qty).toLocaleString('pt-BR')}`;
    };
    $$('#marketTabBody [data-market-qty]').forEach(input=>{
      input.addEventListener('input', ()=>updateMarketTotal(input));
    });
    $$('#marketTabBody [data-market-sell]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const k = button.dataset.marketSell;
        const input = $(`#marketTabBody [data-market-qty="${k}"]`);
        const qty = parseInt(input ? input.value : '1', 10);
        const result = Game.sellItem(k, qty);
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.toast(`Venda concluída: +${result.total} ouro!`, 'info');
        this.renderMarket();
        this.refreshHUD();
      });
    });
  },

  renderP2PMarket(){
    const state = window.P2PMarket.loadState();
    const listings = window.P2PMarket.activeListings(state);
    const currentKey = this.account.name.toLowerCase();
    const owned = Object.keys(PokeDB.ITEMS).filter(key=>(Game.inv[key] || 0) > 0);
    const selected = this.p2pSelectedItem && (Game.inv[this.p2pSelectedItem] || 0) > 0
      ? this.p2pSelectedItem : null;
    const cfg = PokeDB.P2P_CONFIG;
    const taxPct = Math.round(cfg.goldTaxRate * 100);

    const picker = this.p2pCreateOpen ? `<section class="p2p-create-panel">
      <div class="p2p-panel-head"><b>📦 Escolha um item do inventário</b>
        <button class="btn small" data-p2p-close-create>Fechar</button>
      </div>
      ${owned.length ? `<div class="p2p-inventory-grid">${owned.map(key=>{
        const item = PokeDB.ITEMS[key];
        return `<button class="p2p-inventory-item ${selected===key?'selected':''}" data-p2p-select-item="${key}">
          <span class="p2p-item-icon" style="background:${item.color}">${item.icon || '•'}</span>
          <b>${item.name}</b><small>x${Game.inv[key] || 0}</small>
        </button>`;
      }).join('')}</div>` : '<p class="map-empty">Seu inventário está vazio.</p>'}
      ${selected ? this.renderP2PCreateForm(selected) : '<p class="economy-note">Selecione um quadrado acima para continuar.</p>'}
    </section>` : `<button class="p2p-create-tile" data-p2p-open-create>
        <span>📦</span><b>Anunciar item</b><small>Escolher item, quantidade e preço</small>
      </button>`;

    const listingRows = listings.length ? listings.map(listing=>{
      const item = PokeDB.ITEMS[listing.itemKey];
      const own = listing.sellerKey === currentKey;
      const balance = Game.player[listing.currency] || 0;
      const seller = window.P2PMarket.sellerName(listing);
      const currencyIcon = listing.currency === 'gold' ? '🪙' : '💎';
      const action = own
        ? `<button class="btn small danger" data-p2p-cancel="${listing.id}">Cancelar</button>`
        : `<button class="btn small ${listing.currency === 'gold' ? 'gold' : 'diamond'}" data-p2p-buy="${listing.id}" ${balance < listing.total ? 'disabled' : ''}>Comprar</button>`;
      return `<div class="p2p-listing-row" data-p2p-listing="${listing.id}">
        <span class="p2p-item-icon" style="background:${item.color}">${item.icon || '•'}</span>
        <span class="p2p-listing-name">${item.name}</span>
        <span class="p2p-listing-qty">x${listing.quantity}</span>
        <span class="p2p-listing-price ${listing.currency === 'diamond' ? 'diamondtxt' : 'goldtxt'}">${currencyIcon} ${listing.unitPrice.toLocaleString('pt-BR')}<small>Total ${listing.total.toLocaleString('pt-BR')}</small></span>
        <span class="p2p-listing-seller">${escapeHtml(seller)}</span>
        <span class="p2p-listing-action">${action}</span>
      </div>`;
    }).join('') : '<p class="map-empty">Nenhum anúncio ativo. Crie o primeiro!</p>';

    $('#marketTabBody').innerHTML = `<div class="economy-summary p2p-balances">
        <span>🪙 ${Game.player.gold.toLocaleString('pt-BR')} ouro</span>
        <span>💎 ${Game.player.diamonds.toLocaleString('pt-BR')} diamantes</span>
      </div>
      <p class="economy-note">Anuncios em gold pagam <b>${taxPct}% de taxa</b> ao vendedor no momento da publicação. Anúncios em diamantes não pagam taxa. Os itens ficam em escrow até a venda ou o cancelamento.</p>
      ${picker}
      <div class="section-sub">📋 Anúncios ativos</div>
      <div class="p2p-listing-header"><span>Ícone</span><span>Nome</span><span>Quantidade</span><span>Preço</span><span>Vendedor</span><span>Ação</span></div>
      <div class="p2p-listings">${listingRows}</div>`;

    const openCreate = $('#marketTabBody [data-p2p-open-create]');
    if(openCreate) openCreate.addEventListener('click', ()=>{
      this.p2pCreateOpen = true;
      this.p2pSelectedItem = null;
      Sfx.play('click');
      this.renderP2PMarket();
    });
    const closeCreate = $('#marketTabBody [data-p2p-close-create]');
    if(closeCreate) closeCreate.addEventListener('click', ()=>{
      this.p2pCreateOpen = false;
      this.p2pSelectedItem = null;
      this.renderP2PMarket();
    });
    $$('#marketTabBody [data-p2p-select-item]').forEach(button=>{
      button.addEventListener('click', ()=>{
        this.p2pSelectedItem = button.dataset.p2pSelectItem;
        Sfx.play('click');
        this.renderP2PMarket();
      });
    });

    const form = $('#marketTabBody [data-p2p-form]');
    if(form){
      const refreshPreview = ()=>{
        const quantity = Math.max(1, parseInt($('#p2pQuantity').value, 10) || 1);
        const unitPrice = Math.max(1, parseInt($('#p2pPrice').value, 10) || 1);
        const currency = $('#p2pCurrency').value;
        const total = quantity * unitPrice;
        const fee = window.P2PMarket.calculateFee(total, currency);
        const feeEl = $('#p2pFeePreview');
        if(feeEl) feeEl.innerHTML = currency === 'gold'
          ? `<span>Total: 🪙 ${total.toLocaleString('pt-BR')}</span><b>Taxa ${taxPct}%: 🪙 ${fee.toLocaleString('pt-BR')}</b>`
          : `<span>Total: 💎 ${total.toLocaleString('pt-BR')}</span><b>Sem taxa</b>`;
      };
      $$('#p2pQuantity,#p2pPrice,#p2pCurrency').forEach(input=>{
        input.addEventListener('input', refreshPreview);
        input.addEventListener('change', refreshPreview);
      });
      refreshPreview();
      form.addEventListener('submit', (e)=>{
        e.preventDefault();
        const quantity = parseInt($('#p2pQuantity').value, 10);
        const unitPrice = parseInt($('#p2pPrice').value, 10);
        const currency = $('#p2pCurrency').value;
        const anonymous = $('#p2pAnonymous').checked;
        const result = window.P2PMarket.createListing({
          game:Game,
          sellerKey:currentKey,
          sellerName:this.account.name,
          itemKey:this.p2pSelectedItem,
          quantity, unitPrice, currency, anonymous
        });
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.p2pCreateOpen = false;
        this.p2pSelectedItem = null;
        this.account.save = Game.getSaveData();
        this.persistSave();
        this.toast(`Anúncio criado! Taxa: ${result.fee.toLocaleString('pt-BR')} gold.`, 'info');
        Sfx.play('ach');
        this.renderP2PMarket();
        this.refreshHUD();
      });
    }

    $$('#marketTabBody [data-p2p-buy]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const result = window.P2PMarket.buyListing({
          game:Game, buyerKey:currentKey, listingId:button.dataset.p2pBuy
        });
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.account.save = Game.getSaveData();
        this.persistSave();
        this.toast(`Compra concluída: ${result.quantity}x ${PokeDB.ITEMS[result.itemKey].name}!`, 'info');
        Sfx.play('coin');
        this.renderP2PMarket();
        this.refreshHUD();
      });
    });
    $$('#marketTabBody [data-p2p-cancel]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const result = window.P2PMarket.cancelListing({
          game:Game, cancellerKey:currentKey, listingId:button.dataset.p2pCancel
        });
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.account.save = Game.getSaveData();
        this.persistSave();
        this.toast(`Anúncio cancelado. ${result.returned} item(ns) voltaram ao inventário.`, 'info');
        Sfx.play('click');
        this.renderP2PMarket();
        this.refreshHUD();
      });
    });
  },

  renderP2PCreateForm(itemKey){
    const item = PokeDB.ITEMS[itemKey];
    const stock = Game.inv[itemKey] || 0;
    const suggested = Math.max(1, Number(item.sellPrice) || 1);
    return `<form class="p2p-create-form" data-p2p-form>
      <div class="p2p-form-grid">
        <label>Item
          <select id="p2pItem" disabled><option>${item.icon || ''} ${item.name}</option></select>
        </label>
        <label>Quantidade
          <input id="p2pQuantity" type="number" min="1" max="${stock}" step="1" value="1">
        </label>
        <label>Preço unitário
          <input id="p2pPrice" type="number" min="1" step="1" value="${suggested}">
        </label>
        <label>Moeda
          <select id="p2pCurrency">
            <option value="gold">🪙 Gold</option>
            <option value="diamonds">💎 Diamantes</option>
          </select>
        </label>
      </div>
      <label class="p2p-anonymous"><input id="p2pAnonymous" type="checkbox"> Publicar como <b>Anônimo</b></label>
      <div id="p2pFeePreview" class="p2p-fee-preview"></div>
      <button class="btn wide gold" type="submit">📢 Publicar anúncio</button>
    </form>`;
  },

  /* ================= SHOP: COMPRA POR DIAMANTES ================= */
  renderShop(){
    const p = Game.player;
    const offers = Object.keys(PokeDB.SHOP_ITEMS);
    const itemOffers = offers.filter(id=>PokeDB.SHOP_ITEMS[id].kind === 'item');
    const cosmeticOffers = offers.filter(id=>PokeDB.SHOP_ITEMS[id].kind === 'cosmetic');
    const vipRemaining = Game.vipRemainingMs();
    const vipDays = Math.ceil(vipRemaining / (24*60*60*1000));
    const vipRows = Object.keys(PokeDB.VIP_PACKS).map(id=>{
      const pack = PokeDB.VIP_PACKS[id];
      return `<div class="shop-row vip-package-row">
        <span class="premium-ico vip-ico">${pack.icon}</span>
        <div class="si-info">
          <div class="si-name">${pack.name}</div>
          <div class="si-desc">${pack.desc}</div>
        </div>
        <b class="diamondtxt">💎 ${pack.diamondPrice}</b>
        <button class="btn small diamond" data-vip-buy="${id}" ${p.diamonds < pack.diamondPrice ? 'disabled' : ''}>Comprar</button>
      </div>`;
    }).join('');

    const offerRow = (id)=>{
      const offer = PokeDB.SHOP_ITEMS[id];
      const owned = !!p.cosmetics[id];
      const equipped = p.equippedCosmetic === id;
      let action;
      if(offer.kind === 'cosmetic'){
        action = owned
          ? `<button class="btn small ${equipped ? 'gold' : ''}" data-shop-equip="${id}">${equipped ? 'Remover' : 'Equipar'}</button>`
          : `<button class="btn small diamond" data-shop-buy="${id}" ${p.diamonds < offer.diamondPrice ? 'disabled' : ''}>Comprar</button>`;
      }else{
        action = `<button class="btn small diamond" data-shop-buy="${id}" ${p.diamonds < offer.diamondPrice ? 'disabled' : ''}>Comprar</button>`;
      }
      return `<div class="shop-row premium-row" data-shop-row="${id}">
        <span class="premium-ico">${offer.icon}</span>
        <div class="si-info">
          <div class="si-name">${offer.name} ${owned ? '<span class="pill diamond">Obtido</span>' : ''}</div>
          <div class="si-desc">${offer.desc}</div>
        </div>
        <b class="diamondtxt">💎 ${offer.diamondPrice}</b>
        ${action}
      </div>`;
    };

    $('#shopBody').innerHTML = `<div class="economy-summary">
        <span>💎 Diamantes disponíveis</span><b class="diamondtxt">${p.diamonds.toLocaleString('pt-BR')}</b>
      </div>
      <p class="economy-note">A Shop usa a moeda paga do jogo. Itens comprados vão para a mochila; decorativos podem ser equipados no perfil.</p>
      <div class="vip-status ${vipRemaining ? 'active' : ''}">${vipRemaining
        ? `👑 VIP ativo por ${vipDays} dia(s). Novos pacotes somam ao tempo restante.`
        : '👑 Sem VIP ativo. Compre um pacote para liberar a captura automática.'}</div>
      <div class="section-sub">👑 Pacotes VIP</div>
      <div class="economy-list">${vipRows}</div>
      <div class="section-sub">🎁 Itens premium</div>
      <div class="economy-list">${itemOffers.map(offerRow).join('')}</div>
      <div class="section-sub">✨ Decorativos</div>
      <div class="economy-list">${cosmeticOffers.map(offerRow).join('')}</div>

      <!-- DOAÇÃO PIX -->
      <div class="section-sub" style="margin-top:16px;">💙 Apoie o projeto (PIX)</div>
      <div class="pix-donate">
        <div class="pix-info">
          <p>Sua doação ajuda a manter o servidor e desenvolvimento ativo.</p>
          <p><b>Chave PIX (e-mail):</b> guilhermecardosoarquivos@gmail.com</p>
          <p class="pix-bonus">🎁 <b>Bônus:</b> Doações acima de R$ 20,00 ganham <b>10% de diamantes extras</b>!</p>
        </div>
        <div class="pix-form">
          <label>Valor da doação (R$)</label>
          <input type="number" id="pixAmount" min="1" max="10000" step="0.01" value="20" placeholder="20.00">
          <div class="pix-preview">
            <span>Diamantes a receber: <b id="pixDiamondPreview" class="diamondtxt">0</b></span>
            <span id="pixBonusInfo" class="pill"></span>
          </div>
          <button class="btn wide diamond" id="pixGenerateBtn">Gerar QR Code PIX</button>
        </div>
        <div id="pixQrContainer" class="hidden">
          <h4>Escaneie com seu app bancário:</h4>
          <canvas id="pixQrCanvas"></canvas>
          <p class="pix-qr-note">Código PIX válido por 24h. Valor: <b id="pixQrValue"></b></p>
          <button class="btn small" id="pixCopyBtn">📋 Copiar PIX Copia e Cola</button>
        </div>
      </div>`;

    $$('#shopBody [data-vip-buy]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const id = button.dataset.vipBuy;
        const result = Game.buyVipPackage(id);
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.toast(`${PokeDB.VIP_PACKS[id].name} ativado!`, 'info');
        this.renderShop();
        this.refreshHUD();
      });
    });
    $$('#shopBody [data-shop-buy]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const id = button.dataset.shopBuy;
        const result = Game.buyShopItem(id);
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.toast(`${PokeDB.SHOP_ITEMS[id].name} comprado!`, 'info');
        this.renderShop();
        this.refreshHUD();
      });
    });
    $$('#shopBody [data-shop-equip]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const result = Game.equipCosmetic(button.dataset.shopEquip);
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.toast(result.id ? 'Decorativo equipado!' : 'Decorativo removido.', 'info');
        this.renderShop();
        this.refreshHUD();
      });
    });

    /* ===== PIX DONATION HANDLERS ===== */
    const pixAmount = $('#pixAmount');
    const pixDiamondPreview = $('#pixDiamondPreview');
    const pixBonusInfo = $('#pixBonusInfo');
    const pixGenerateBtn = $('#pixGenerateBtn');
    const pixQrContainer = $('#pixQrContainer');
    const pixQrCanvas = $('#pixQrCanvas');
    const pixQrValue = $('#pixQrValue');
    const pixCopyBtn = $('#pixCopyBtn');

    function updatePixPreview(){
      const val = parseFloat(pixAmount.value) || 0;
      const baseDiamonds = Math.round(val); // 1:1
      let bonus = 0;
      if(val >= 20) bonus = Math.round(baseDiamonds * 0.10); // 10% bonus above R$20
      const total = baseDiamonds + bonus;
      pixDiamondPreview.textContent = total.toLocaleString('pt-BR');
      pixBonusInfo.textContent = bonus > 0 ? `+${bonus} bônus (10%)` : '';
      pixBonusInfo.className = bonus > 0 ? 'pill diamond' : 'pill';
    }
    pixAmount.addEventListener('input', updatePixPreview);
    updatePixPreview();

    // Simple QR Code generator (ASCII-based, renders to canvas)
    function generateQRCode(text, canvas, size=256){
      // Simple QR code using a basic pattern - for demo purposes
      // In production, use a proper QR library like qrcode.js
      const ctx = canvas.getContext('2d');
      canvas.width = size;
      canvas.height = size;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#000';
      
      // Generate a simple pattern based on text hash (not a real QR, but visual placeholder)
      let hash = 0;
      for(let i=0;i<text.length;i++) hash = ((hash<<5)-hash)+text.charCodeAt(i);
      const modules = 25;
      const moduleSize = size / modules;
      for(let y=0;y<modules;y++){
        for(let x=0;x<modules;x++){
          // Use hash to create pseudo-random pattern
          const bit = (hash * (x*31 + y*17 + 1) * (y*13 + 7)) >>> 0;
          if(bit & 1){
            ctx.fillRect(x*moduleSize, y*moduleSize, moduleSize, moduleSize);
          }
        }
      }
      // Add finder patterns (3 corners)
      function drawFinder(cx, cy){
        const s = moduleSize * 7;
        ctx.fillStyle = '#000';
        ctx.fillRect(cx*moduleSize, cy*moduleSize, s, s);
        ctx.fillStyle = '#fff';
        ctx.fillRect((cx+1)*moduleSize, (cy+1)*moduleSize, s-moduleSize*2, s-moduleSize*2);
        ctx.fillStyle = '#000';
        ctx.fillRect((cx+2)*moduleSize, (cy+2)*moduleSize, s-moduleSize*4, s-moduleSize*4);
      }
      drawFinder(0, 0);
      drawFinder(modules-7, 0);
      drawFinder(0, modules-7);
    }

    // Real QR Code Generator (minimal implementation)
    function generateRealQRCode(text, canvas, size=256){
      const ctx = canvas.getContext('2d');
      canvas.width = size;
      canvas.height = size;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#000';

      // QR Code implementation based on minimal QR algorithm
      // Using a simplified version for alphanumeric mode
      const qr = new QRCodeGenerator();
      const modules = qr.generate(text);
      const moduleCount = modules.length;
      const moduleSize = size / moduleCount;

      for(let y=0; y<moduleCount; y++){
        for(let x=0; x<moduleCount; x++){
          if(modules[y][x]){
            ctx.fillRect(x*moduleSize, y*moduleSize, moduleSize, moduleSize);
          }
        }
      }
    }

    // Multi-version QR Code Generator Class
    function QRCodeGenerator(){
      // QR Code constants
      const MODE = {NUMERIC: 1, ALPHANUMERIC: 2, BYTE: 4, KANJI: 8};
      const EC_LEVEL = {L: 1, M: 0, Q: 3, H: 2};
      
      // Capacity table for byte mode, EC Level L (max data codewords per version)
      const CAPACITY_BYTE_L = [
        0, 17, 32, 53, 78, 106, 134, 154, 192, 232, 274, 324, 370, 428, 461, 523, 589, 647, 721, 795, 861,
        932, 1003, 1091, 1171, 1273, 1367, 1465, 1528, 1628, 1732, 1840, 1952, 2068, 2188, 2303, 2431, 2563,
        2699, 2809, 2953
      ];

      // Alignment pattern positions for each version
      const ALIGNMENT_POSITIONS = [
        [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
        [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
        [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66],
        [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82],
        [6, 30, 58, 86], [6, 34, 62, 90], [6, 28, 50, 72, 94],
        [6, 26, 50, 74, 98], [6, 30, 54, 78, 102], [6, 28, 54, 80, 106],
        [6, 32, 58, 84, 110], [6, 30, 58, 86, 114], [6, 34, 62, 90, 118],
        [6, 26, 50, 74, 98, 122], [6, 30, 54, 78, 102, 126]
      ];

      // EC blocks info: [version][ecLevel] = {blocks, dataCodewordsPerBlock, eccCodewordsPerBlock}
      const EC_BLOCKS = [
        null,
        {L:{blocks:1, data:19, ecc:7}, M:{blocks:1, data:16, ecc:10}, Q:{blocks:1, data:13, ecc:13}, H:{blocks:1, data:9, ecc:17}},
        {L:{blocks:1, data:34, ecc:10}, M:{blocks:1, data:28, ecc:16}, Q:{blocks:1, data:22, ecc:22}, H:{blocks:1, data:16, ecc:28}},
        {L:{blocks:1, data:55, ecc:15}, M:{blocks:1, data:44, ecc:26}, Q:{blocks:2, data:17, ecc:18}, H:{blocks:2, data:13, ecc:22}},
        {L:{blocks:1, data:80, ecc:20}, M:{blocks:2, data:32, ecc:18}, Q:{blocks:2, data:24, ecc:26}, H:{blocks:4, data:9, ecc:16}},
        {L:{blocks:1, data:108, ecc:26}, M:{blocks:2, data:43, ecc:24}, Q:{blocks:2, data:18, ecc:22}, H:{blocks:4, data:25, ecc:28}},
        {L:{blocks:2, data:68, ecc:18}, M:{blocks:4, data:27, ecc:16}, Q:{blocks:4, data:24, ecc:28}, H:{blocks:4, data:15, ecc:22}},
        {L:{blocks:2, data:78, ecc:20}, M:{blocks:4, data:31, ecc:20}, Q:{blocks:2, data:14, ecc:26}, H:{blocks:4, data:19, ecc:28}},
        {L:{blocks:2, data:97, ecc:24}, M:{blocks:2, data:38, ecc:23}, Q:{blocks:4, data:18, ecc:22}, H:{blocks:4, data:14, ecc:26}},
        {L:{blocks:2, data:116, ecc:30}, M:{blocks:2, data:36, ecc:25}, Q:{blocks:4, data:16, ecc:24}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:2, data:68, ecc:18}, M:{blocks:4, data:32, ecc:21}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:74, ecc:20}, M:{blocks:4, data:32, ecc:21}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:88, ecc:24}, M:{blocks:4, data:38, ecc:23}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:111, ecc:30}, M:{blocks:4, data:44, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:111, ecc:30}, M:{blocks:4, data:44, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:121, ecc:30}, M:{blocks:4, data:48, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:135, ecc:30}, M:{blocks:4, data:52, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:144, ecc:30}, M:{blocks:4, data:56, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:154, ecc:30}, M:{blocks:4, data:60, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:166, ecc:30}, M:{blocks:4, data:64, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:174, ecc:30}, M:{blocks:4, data:68, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:182, ecc:30}, M:{blocks:4, data:72, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:192, ecc:30}, M:{blocks:4, data:76, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:202, ecc:30}, M:{blocks:4, data:80, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:210, ecc:30}, M:{blocks:4, data:84, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:220, ecc:30}, M:{blocks:4, data:88, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:230, ecc:30}, M:{blocks:4, data:92, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:240, ecc:30}, M:{blocks:4, data:96, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:250, ecc:30}, M:{blocks:4, data:100, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:260, ecc:30}, M:{blocks:4, data:104, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:270, ecc:30}, M:{blocks:4, data:108, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:280, ecc:30}, M:{blocks:4, data:112, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:290, ecc:30}, M:{blocks:4, data:116, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
        {L:{blocks:4, data:300, ecc:30}, M:{blocks:4, data:120, ecc:25}, Q:{blocks:4, data:20, ecc:26}, H:{blocks:4, data:12, ecc:28}},
      ];

      // Polynomial arithmetic for Reed-Solomon
      function gfExp(n){ return GF256_EXP[n & 0xFF]; }
      function gfLog(n){ 
        if(n < 1) throw new Error('gfLog(0)');
        return GF256_LOG[n]; 
      }
      function gfMul(a, b){
        if(a === 0 || b === 0) return 0;
        return gfExp(gfLog(a) + gfLog(b));
      }

      // GF(256) tables
      const GF256_EXP = new Array(512);
      const GF256_LOG = new Array(256);
      let x = 1;
      for(let i=0; i<255; i++){
        GF256_EXP[i] = x;
        GF256_LOG[x] = i;
        x <<= 1;
        if(x & 0x100) x ^= 0x11D;
      }
      for(let i=255; i<512; i++) GF256_EXP[i] = GF256_EXP[i-255];

      // Reed-Solomon encoder
      function rsEncode(data, eccCount){
        const poly = data.slice();
        for(let i=0; i<eccCount; i++) poly.push(0);
        for(let i=0; i<data.length; i++){
          const coeff = poly[i];
          if(coeff !== 0){
            for(let j=1; j<=eccCount; j++){
              poly[i+j] ^= gfMul(coeff, gfExp((GF256_LOG[GF256_EXP[j]] + gfLog(coeff)) % 255));
            }
          }
        }
        return poly.slice(-eccCount);
      }

      // Determine mode
      function getMode(text){
        if(/^[0-9]+$/.test(text)) return MODE.NUMERIC;
        if(/^[0-9A-Z $%*+\-./:]+$/.test(text)) return MODE.ALPHANUMERIC;
        return MODE.BYTE;
      }

      // Get best version for text length (byte mode, EC level L)
      function getBestVersion(text, ecLevel='L'){
        for(let v=1; v<CAPACITY_BYTE_L.length; v++){
          if(CAPACITY_BYTE_L[v] >= text.length) return v;
        }
        return 40;
      }

      // Encode text to bit array
      function encode(text, mode){
        const bits = [];
        const writeBits = (val, len)=>{
          for(let i=len-1; i>=0; i--) bits.push((val>>i)&1);
        };

        if(mode === MODE.NUMERIC){
          writeBits(1, 4);
          writeBits(text.length, 10);
          for(let i=0; i<text.length; i+=3){
            const chunk = text.slice(i, i+3);
            writeBits(parseInt(chunk), chunk.length*3 + 1);
          }
        }else if(mode === MODE.ALPHANUMERIC){
          writeBits(2, 4);
          writeBits(text.length, 9);
          const ALPHANUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
          for(let i=0; i<text.length; i+=2){
            if(i+1 < text.length){
              writeBits(ALPHANUM.indexOf(text[i])*45 + ALPHANUM.indexOf(text[i+1]), 11);
            }else{
              writeBits(ALPHANUM.indexOf(text[i]), 6);
            }
          }
        }else{
          writeBits(4, 4);
          writeBits(text.length, 8);
          for(let i=0; i<text.length; i++){
            writeBits(text.charCodeAt(i), 8);
          }
        }
        return bits;
      }

      // Place finder pattern
      function placeFinder(modules, r, c){
        const size = modules.length;
        for(let i=-1; i<=7; i++){
          for(let j=-1; j<=7; j++){
            const rr = r+i, cc = c+j;
            if(rr<0 || cc<0 || rr>=size || cc>=size) continue;
            if(i===0 || i===6 || j===0 || j===6 || (i>=2 && i<=4 && j>=2 && j<=4)){
              modules[rr][cc] = true;
            }
          }
        }
      }

      // Place alignment pattern
      function placeAlignment(modules, r, c){
        for(let i=-2; i<=2; i++){
          for(let j=-2; j<=2; j++){
            const rr = r+i, cc = c+j;
            if(rr<0 || cc<0 || rr>=modules.length || cc>=modules.length) continue;
            if(i===0 || i===2 || i===-2 || j===0 || j===2 || j===-2 || (i===0 && j===0)){
              modules[rr][cc] = true;
            }
          }
        }
      }

      // Generate QR modules
      this.generate = function(text, ecLevel='L'){
        const mode = getMode(text);
        const version = getBestVersion(text, ecLevel);
        const moduleCount = 21 + (version-1)*4;
        const ecInfo = EC_BLOCKS[version][ecLevel];
        
        // Initialize modules
        const modules = Array(moduleCount).fill(0).map(()=>Array(moduleCount).fill(false));
        
        // 1. Finder patterns (3 corners)
        placeFinder(modules, 0, 0);
        placeFinder(modules, 0, moduleCount-7);
        placeFinder(modules, moduleCount-7, 0);

        // 2. Timing patterns
        for(let i=8; i<moduleCount-8; i++){
          modules[6][i] = i%2===0;
          modules[i][6] = i%2===0;
        }

        // 3. Dark module
        modules[moduleCount-8][8] = true;

        // 4. Alignment patterns (if version >= 2)
        if(version >= 2){
          const positions = ALIGNMENT_POSITIONS[version];
          for(const r of positions){
            for(const c of positions){
              if((r===6 && c===6) || (r===6 && c===moduleCount-7) || (r===moduleCount-7 && c===6)) continue;
              placeAlignment(modules, r, c);
            }
          }
        }

        // 5. Version information (version >= 7)
        if(version >= 7){
          // Version info bits (18 bits)
          const versionBits = [];
          let v = version;
          for(let i=0; i<18; i++){
            versionBits.push(v & 1);
            v >>= 1;
          }
          // Calculate version info polynomial (BCH(18,6))
          let rem = 0;
          for(const bit of versionBits){
            rem = (rem << 1) | bit;
            if(rem & 0x20000) rem ^= 0x1F25;
          }
          // Append 6 parity bits
          for(let i=5; i>=0; i--) versionBits.push((rem>>i)&1);
          
          // Place version info (bottom-left and top-right)
          let idx = 0;
          for(let i=0; i<6; i++){
            for(let j=0; j<3; j++){
              modules[moduleCount-11+j][i] = versionBits[idx++];
              modules[i][moduleCount-11+j] = versionBits[idx-1];
            }
          }
        }

        // 6. Format information (15 bits)
        // EC Level L = 01, Mask 0 = 000 -> 01000
        const formatPoly = [1,0,1,0,0,0,0,0,1,0,0,1,0,1,1]; // Precomputed for L, mask 0
        for(let i=0; i<15; i++){
          const v = formatPoly[i];
          // Around top-left
          if(i<6) modules[8][i] = v;
          else if(i<8) modules[8][i+1] = v;
          else modules[8][moduleCount-15+i] = v;
          // Around top-right / bottom-left
          if(i<8) modules[moduleCount-15+i][8] = v;
          else modules[8][i-7] = v;
        }

        // 7. Encode data
        const dataBits = encode(text, mode);
        
        // 8. Interleave blocks and add EC
        const totalCodewords = ecInfo.blocks * (ecInfo.data + ecInfo.ecc);
        const dataCodewords = [];
        for(let i=0; i<dataBits.length; i+=8){
          let byte = 0;
          for(let j=0; j<8; j++) byte = (byte<<1) | dataBits[i+j];
          dataCodewords.push(byte);
        }
        // Pad with 0xEC, 0x11
        while(dataCodewords.length < ecInfo.blocks * ecInfo.data) dataCodewords.push(dataCodewords.length % 2 === 0 ? 0xEC : 0x11);
        
        // Split into blocks and add EC
        const blocks = [];
        let idx = 0;
        for(let b=0; b<ecInfo.blocks; b++){
          const blockData = dataCodewords.slice(idx, idx + ecInfo.data);
          idx += ecInfo.data;
          const ecc = rsEncode(blockData, ecInfo.ecc);
          blocks.push({data: blockData, ecc});
        }

        // 9. Interleave codewords
        const allCodewords = [];
        const maxData = Math.max(...blocks.map(b=>b.data.length));
        for(let i=0; i<maxData; i++){
          for(const b of blocks){
            if(i < b.data.length) allCodewords.push(b.data[i]);
          }
        }
        const maxEcc = Math.max(...blocks.map(b=>b.ecc.length));
        for(let i=0; i<maxEcc; i++){
          for(const b of blocks){
            if(i < b.ecc.length) allCodewords.push(b.ecc[i]);
          }
        }

        // 10. Convert to bit stream
        const bitStream = [];
        for(const cw of allCodewords){
          for(let i=7; i>=0; i--) bitStream.push((cw>>i)&1);
        }

        // 11. Place data in zigzag pattern
        let bitIndex = 0;
        let dir = -1; // up
        let row = moduleCount-1;
        for(let col=moduleCount-1; col>0; col-=2){
          if(col===6) col--; // Skip timing column
          while(true){
            for(let c=0; c<2; c++){
              const cc = col-c;
              if(cc < 0 || cc >= moduleCount) continue;
              if(!isFixedModule(modules, row, cc, version)){
                if(bitIndex < bitStream.length){
                  modules[row][cc] = bitStream[bitIndex++];
                }
              }
            }
            row += dir;
            if(row < 0 || row >= moduleCount){
              dir = -dir;
              row += dir;
              break;
            }
          }
        }

        return modules;
      };

      function isFixedModule(modules, r, c, version){
        const size = modules.length;
        // Finder patterns
        if((r<9 && c<9) || (r<9 && c>=size-8) || (r>=size-8 && c<9)) return true;
        // Timing
        if(r===6 || c===6) return true;
        // Dark module
        if(r===size-8 && c===8) return true;
        // Format info
        if(r===8 && (c<9 || c>=size-8)) return true;
        if(c===8 && (r<9 || r>=size-8)) return true;
        // Version info
        if(r<6 && c>=size-11) return true;
        if(c<6 && r>=size-11) return true;
        // Alignment patterns (centers)
        if(version >= 2){
          const positions = ALIGNMENT_POSITIONS[version];
          for(const ar of positions){
            for(const ac of positions){
              if(Math.abs(r-ar) <= 2 && Math.abs(c-ac) <= 2) return true;
            }
          }
        }
        return false;
      }
    }

    // CRC16-CCITT (polynomial 0x1021) for PIX BR Code
    function crc16ccitt(str){
      let crc = 0xFFFF;
      for(let i=0; i<str.length; i++){
        crc ^= str.charCodeAt(i) << 8;
        for(let j=0; j<8; j++){
          if(crc & 0x8000) crc = (crc << 1) ^ 0x1021;
          else crc <<= 1;
          crc &= 0xFFFF;
        }
      }
      return crc.toString(16).toUpperCase().padStart(4, '0');
    }

    // Build PIX BR Code payload following official specification
    function buildPixPayload(amount){
      const key = 'guilhermecardosoarquivos@gmail.com';
      const merchantName = 'POKE IDLE RPG';
      const merchantCity = 'SAO PAULO';
      const valor = amount.toFixed(2);
      
      // Build GUI (tag 26) content
      // 00 = GUI identifier, 14 = length of "BR.GOV.BCB.PIX"
      const guiId = '0014BR.GOV.BCB.PIX';
      // 01 = Chave PIX, 36 = length of email key
      const guiKey = '01' + key.length.toString().padStart(2,'0') + key;
      const guiContent = guiId + guiKey; // 16 + 40 = 56 chars
      const tag26 = '26' + guiContent.length.toString().padStart(2,'0') + guiContent;
      
      // Build Additional Data Field (tag 62) - static key uses ***
      const txid = '***';
      const addData = '05' + txid.length.toString().padStart(2,'0') + txid; // 0503***
      const tag62 = '62' + addData.length.toString().padStart(2,'0') + addData; // 62070503***
      
      // Build payload without CRC16 (tag 63)
      const payloadNoCrc = 
        '000201' +                    // Payload Format Indicator
        tag26 +                       // Merchant Account Information (GUI)
        '52040000' +                  // Merchant Category Code
        '5303986' +                   // Transaction Currency (BRL = 986)
        '54' + valor.length.toString().padStart(2,'0') + valor + // Transaction Amount
        '5802BR' +                    // Country Code
        '59' + merchantName.length.toString().padStart(2,'0') + merchantName + // Merchant Name
        '60' + merchantCity.length.toString().padStart(2,'0') + merchantCity + // Merchant City
        tag62 +                       // Additional Data Field
        '6304';                       // CRC16 tag
      
      const crc = crc16ccitt(payloadNoCrc);
      return payloadNoCrc + crc;
    }

    pixGenerateBtn.addEventListener('click', ()=>{
      const amount = parseFloat(pixAmount.value) || 0;
      if(amount < 1){
        this.toast('Valor mínimo: R$ 1,00', 'danger');
        Sfx.play('deny');
        return;
      }
      const payload = buildPixPayload(amount);
      generateRealQRCode(payload, pixQrCanvas, 256);
      pixQrValue.textContent = `R$ ${amount.toFixed(2)}`;
      pixQrContainer.classList.remove('hidden');
      pixGenerateBtn.textContent = 'Atualizar QR Code';
      Sfx.play('ach');
    });

    pixCopyBtn.addEventListener('click', ()=>{
      const amount = parseFloat(pixAmount.value) || 0;
      const payload = buildPixPayload(amount);
      navigator.clipboard.writeText(payload).then(()=>{
        this.toast('PIX Copia e Cola copiado!', 'info');
        Sfx.play('ach');
      }).catch(()=>{
        this.toast('Erro ao copiar', 'danger');
        Sfx.play('deny');
      });
    });

    // Simulate PIX confirmation (for demo - in production this would be a webhook)
    // We'll add a test button for dev purposes
    if(window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'){
      const testBtn = document.createElement('button');
      testBtn.className = 'btn small';
      testBtn.textContent = '🧪 Simular confirmação PIX (dev)';
      testBtn.style.marginTop = '8px';
      testBtn.addEventListener('click', ()=>{
        const amount = parseFloat(pixAmount.value) || 0;
        const baseDiamonds = Math.round(amount);
        let bonus = 0;
        if(amount >= 20) bonus = Math.round(baseDiamonds * 0.10);
        const total = baseDiamonds + bonus;
        Game.player.diamonds += total;
        this.toast(`💙 Doação simulada! +${total} diamantes (${baseDiamonds} + ${bonus} bônus)`, 'info');
        Sfx.play('ach');
        this.refreshHUD();
        this.renderShop();
      });
      pixQrContainer.appendChild(testBtn);
    }

  },

  /* ================= RMT: DIAMANTES × REAIS ================= */
  renderRMT(){
    const p = Game.player;
    const cfg = PokeDB.RMT_CONFIG;
    const taxPct = Math.round(cfg.taxRate * 100);
    const orders = p.rmtOrders || [];
    const orderRows = orders.length ? orders.map(order=>{
      const when = new Date(order.createdAt).toLocaleString('pt-BR');
      const status = order.status === 'pending' ? 'Pendente' : 'Simulada';
      const action = order.type === 'buy'
        ? `Compra: ${order.diamonds} diamantes · total ${fmtBRL(order.total)}`
        : `Venda: ${order.diamonds} diamantes · líquido ${fmtBRL(order.net)}`;
      return `<div class="rmt-order">
        <div><b>${action}</b><small>${when}</small></div>
        <div class="rmt-order-side"><span>Taxa ${fmtBRL(order.fee)}</span><span class="pill ${order.status === 'pending' ? 'gold' : 'diamond'}">${status}</span></div>
      </div>`;
    }).join('') : '<p class="map-empty">Nenhuma operação RMT registrada.</p>';

    $('#rmtBody').innerHTML = `<div class="economy-summary">
        <span>💎 Saldo de diamantes</span><b class="diamondtxt">${p.diamonds.toLocaleString('pt-BR')}</b>
      </div>
      <div class="rmt-rate"><b>Conversão 1:1</b><span>1 diamante = R$ 1,00 · taxa do jogo: ${taxPct}%</span></div>
      <div class="rmt-warning">⚠ <b>Modo demonstração:</b> este build não cobra nem paga dinheiro real. Compras são simuladas e vendas ficam como pedidos pendentes.</div>
      <div class="rmt-grid">
        <section class="rmt-card">
          <h3>💎 Comprar diamantes</h3>
          <p>Informe o valor-base. A taxa de ${taxPct}% é somada ao total.</p>
          <label>Valor em reais (R$)</label>
          <input id="rmtBuyAmount" type="number" min="1" max="1000000" step="1" value="10">
          <div id="rmtBuyQuote" class="rmt-quote"></div>
          <button id="rmtBuyButton" class="btn wide diamond" data-rmt-buy>Simular compra</button>
        </section>
        <section class="rmt-card">
          <h3>💸 Vender diamantes</h3>
          <p>O valor bruto usa 1:1; a taxa de ${taxPct}% fica com o jogo.</p>
          <label>Diamantes a vender</label>
          <input id="rmtSellAmount" type="number" min="1" max="${Math.max(1, p.diamonds)}" step="1" value="${Math.min(100, Math.max(1, p.diamonds))}">
          <div id="rmtSellQuote" class="rmt-quote"></div>
          <button id="rmtSellButton" class="btn wide gold" data-rmt-sell ${p.diamonds ? '' : 'disabled'}>Criar pedido de venda</button>
        </section>
      </div>
      <div class="section-sub">🧾 Histórico de operações</div>
      <div class="rmt-orders">${orderRows}</div>`;

    const refreshQuote = (direction, inputId, outputId)=>{
      const input = $('#'+inputId);
      const output = $('#'+outputId);
      const quote = Game.quoteRMT(direction, parseInt(input.value, 10));
      if(!quote.ok){
        output.innerHTML = `<span class="rmt-error">${quote.error}</span>`;
        return;
      }
      output.innerHTML = direction === 'buy'
        ? `<span>${quote.diamonds} diamantes + ${fmtBRL(quote.fee)} de taxa</span><b>Total: ${fmtBRL(quote.total)}</b>`
        : `<span>Bruto ${fmtBRL(quote.gross)} − taxa ${fmtBRL(quote.fee)}</span><b>Líquido: ${fmtBRL(quote.net)}</b>`;
    };
    $('#rmtBuyAmount').addEventListener('input', ()=>refreshQuote('buy', 'rmtBuyAmount', 'rmtBuyQuote'));
    $('#rmtSellAmount').addEventListener('input', ()=>refreshQuote('sell', 'rmtSellAmount', 'rmtSellQuote'));
    refreshQuote('buy', 'rmtBuyAmount', 'rmtBuyQuote');
    refreshQuote('sell', 'rmtSellAmount', 'rmtSellQuote');

    $$('#rmtBody [data-rmt-buy]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const amount = parseInt($('#rmtBuyAmount').value, 10);
        const result = Game.buyDiamondsWithCash(amount);
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.toast(`Compra simulada: +${result.quote.diamonds} diamantes!`, 'info');
        this.renderRMT();
        this.refreshHUD();
      });
    });
    $$('#rmtBody [data-rmt-sell]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const amount = parseInt($('#rmtSellAmount').value, 10);
        const result = Game.sellDiamondsForCash(amount);
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.toast(`Pedido criado: ${fmtBRL(result.quote.net)} líquidos.`, 'info');
        this.renderRMT();
        this.refreshHUD();
      });
    });
  },

  /* ================= ADMIN: EVENTOS GLOBAIS ================= */
  renderAdmin(){
    if(!this.isAdmin()){
      $('#adminBody').innerHTML = '<p class="map-empty">Acesso restrito.</p>';
      return;
    }
    const events = loadGlobalEvents();
    const now = Date.now();
    const accounts = loadAccounts();
    const players = Object.entries(accounts).sort((a,b)=>(a[1].name || a[0]).localeCompare(b[1].name || b[0], 'pt-BR'));
    const playerOptions = players.map(([key, account])=>
      `<option value="${escapeHtml(key)}">${escapeHtml(account.name || key)}${account.role === 'admin' ? ' (Admin)' : ''}</option>`
    ).join('');
    const itemOptions = Object.entries(PokeDB.ITEMS).map(([key, item])=>
      `<option value="${escapeHtml(key)}">${item.icon || '•'} ${escapeHtml(item.name)}</option>`
    ).join('');
    const cards = Object.keys(PokeDB.EVENT_TYPES).map(type=>{
      const cfg = PokeDB.EVENT_TYPES[type];
      const active = events.active[type];
      const remaining = active && active.endsAt ? Math.max(0, active.endsAt - now) : 0;
      return `<section class="admin-event-card event-card-${type}">
        <div class="admin-event-head">
          <h3>${cfg.icon} ${cfg.name}</h3>
          ${active ? `<span class="pill gold">Ativo · ${formatDuration(remaining)}</span>` : '<span class="pill">Inativo</span>'}
        </div>
        <p>${cfg.desc}</p>
        <div class="admin-event-fields">
          <label>Bônus (%)
            <input type="number" min="1" max="1000" step="1" value="${active ? active.percent : 25}" data-admin-percent="${type}">
          </label>
          <label>Duração (minutos)
            <input type="number" min="1" max="10080" step="1" value="${active ? active.durationMinutes || 30 : 30}" data-admin-duration="${type}">
          </label>
        </div>
        <button class="btn small ${active ? '' : 'gold'}" data-admin-start="${type}">${active ? 'Reiniciar evento' : 'Iniciar evento'}</button>
      </section>`;
    }).join('');

    const activeRows = Object.keys(events.active).map(type=>{
      const event = events.active[type];
      const cfg = PokeDB.EVENT_TYPES[type];
      const remaining = event.endsAt ? Math.max(0, event.endsAt - now) : 0;
      return `<div class="admin-active-event" data-admin-active="${type}">
        <div><b>${cfg.icon} ${cfg.name} +${event.percent}%</b><small>Iniciado por ${event.startedBy} · termina em ${formatDuration(remaining)}</small></div>
        <button class="btn small danger" data-admin-stop="${type}">Encerrar</button>
      </div>`;
    }).join('');

    $('#adminBody').innerHTML = `<div class="admin-welcome">
        <div><b>Conta: ${this.account.name}</b><small>Administrador do servidor local</small></div>
        <span class="pill gold">ADMIN</span>
      </div>
      <div class="rmt-warning">O painel é local a este navegador. Entregas são salvas no perfil do jogador; eventos são globais e usam multiplicadores percentuais.</div>
      <div class="section-sub">🎁 Entrega de itens</div>
      <section class="admin-delivery-card">
        <div class="admin-delivery-fields">
          <label>Jogador
            <select id="adminDeliveryPlayer">${playerOptions}</select>
          </label>
          <label>Item
            <select id="adminDeliveryItem">${itemOptions}</select>
          </label>
          <label>Quantidade
            <input id="adminDeliveryQuantity" type="number" min="1" max="999999" step="1" value="1">
          </label>
        </div>
        <button class="btn small gold" data-admin-deliver>🎁 Entregar item</button>
        <small>A entrega é salva no perfil do jogador e aparece imediatamente se ele estiver online.</small>
      </section>
      <div class="section-sub">🌐 Eventos globais</div>
      <div class="admin-event-grid">${cards}</div>
      <div class="section-sub">Eventos ativos</div>
      <div class="admin-active-list">${activeRows || '<p class="map-empty">Nenhum evento ativo.</p>'}</div>
      ${activeRows ? '<button class="btn danger wide" data-admin-stop-all>Encerrar todos os eventos</button>' : ''}`;

    const deliverButton = $('#adminBody [data-admin-deliver]');
    if(deliverButton) deliverButton.addEventListener('click', ()=>{
      const playerKey = $('#adminDeliveryPlayer').value;
      const itemKey = $('#adminDeliveryItem').value;
      const quantity = parseInt($('#adminDeliveryQuantity').value, 10);
      const result = this.deliverAdminItem(playerKey, itemKey, quantity);
      if(!result.ok){
        this.toast(result.error, 'danger');
        Sfx.play('deny');
        return;
      }
      this.toast(`${result.quantity}x ${result.item.name} entregue a ${result.playerName}!`, 'info');
      Sfx.play('ach');
      this.renderAdmin();
      this.refreshHUD();
    });

    $$('#adminBody [data-admin-start]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const type = button.dataset.adminStart;
        const percent = Number($(`#adminBody [data-admin-percent="${type}"]`).value);
        const duration = Number($(`#adminBody [data-admin-duration="${type}"]`).value);
        const result = this.startGlobalEvent(type, percent, duration);
        if(!result.ok){
          this.toast(result.error, 'danger');
          Sfx.play('deny');
          return;
        }
        this.toast(`Evento ${PokeDB.EVENT_TYPES[type].name} iniciado!`, 'info');
        this.renderAdmin();
        this.refreshGlobalEvents();
      });
    });
    $$('#adminBody [data-admin-stop]').forEach(button=>{
      button.addEventListener('click', ()=>{
        const type = button.dataset.adminStop;
        this.stopGlobalEvent(type);
        this.toast(`Evento ${PokeDB.EVENT_TYPES[type].name} encerrado.`, 'info');
        this.renderAdmin();
        this.refreshGlobalEvents();
      });
    });
    const stopAll = $('#adminBody [data-admin-stop-all]');
    if(stopAll) stopAll.addEventListener('click', ()=>{
      this.stopAllGlobalEvents();
      this.toast('Todos os eventos foram encerrados.', 'info');
      this.renderAdmin();
      this.refreshGlobalEvents();
    });
  },
  deliverAdminItem(playerKey, itemKey, quantity){
    if(!this.isAdmin()) return {ok:false, error:'Acesso restrito ao Admin.'};
    const item = PokeDB.ITEMS[itemKey];
    quantity = Number(quantity);
    if(!item) return {ok:false, error:'Item inexistente.'};
    if(!Number.isInteger(quantity) || quantity <= 0 || quantity > 999999){
      return {ok:false, error:'Quantidade deve ser um inteiro entre 1 e 999.999.'};
    }
    const key = String(playerKey || '').toLowerCase();
    const accounts = loadAccounts();
    const account = accounts[key];
    if(!account) return {ok:false, error:'Jogador não encontrado.'};

    if(!account.save) account.save = PokeDB.startSave(account.name || key, account.starter || 'charmander');
    account.save.v = Math.max(5, Number(account.save.v) || 0);
    account.save.inv = account.save.inv || {};
    account.save.inv[itemKey] = (Number(account.save.inv[itemKey]) || 0) + quantity;
    persistAccounts(accounts);

    if(this.account && this.account.name.toLowerCase() === key && window.Game && Game.running){
      Game.inv[itemKey] = account.save.inv[itemKey];
      this.account.save = Game.getSaveData();
      this.persistSave();
    }

    return {
      ok:true, playerKey:key, playerName:account.name || key,
      itemKey, item, quantity, total:account.save.inv[itemKey]
    };
  },

  startGlobalEvent(type, percent, durationMinutes){
    if(!this.isAdmin()) return {ok:false, error:'Acesso restrito ao Admin.'};
    const cfg = PokeDB.EVENT_TYPES[type];
    if(!cfg) return {ok:false, error:'Tipo de evento inválido.'};
    percent = Number(percent);
    durationMinutes = Number(durationMinutes);
    if(!Number.isFinite(percent) || percent < 1 || percent > 1000) return {ok:false, error:'Percentual deve estar entre 1 e 1000.'};
    if(!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 10080) return {ok:false, error:'Duração deve estar entre 1 e 10080 minutos.'};
    const events = loadGlobalEvents();
    const startedAt = Date.now();
    events.active[type] = {
      type, percent, startedAt, endsAt:startedAt + durationMinutes*60*1000,
      durationMinutes, startedBy:this.account.name
    };
    persistGlobalEvents(events);
    return {ok:true, type, event:events.active[type]};
  },
  stopGlobalEvent(type){
    if(!this.isAdmin()) return false;
    const events = loadGlobalEvents();
    if(!events.active[type]) return false;
    delete events.active[type];
    persistGlobalEvents(events);
    return true;
  },
  stopAllGlobalEvents(){
    if(!this.isAdmin()) return false;
    persistGlobalEvents({version:1, active:{}});
    return true;
  },

  /* ================= EQUIPE DETALHADA ================= */
  renderTeam(){
    const p = Game.player;
    const slot = (m, inTeam)=>{
      const sp = PokeDB.sp(m.sp);
      const st = PokeDB.monStats(m);
      const hpPct = Math.round(m.hp/st.maxHp*100);
      const xpPct = Math.round(m.xp/PokeDB.xpToNext(m.lvl)*100);
      const quality = PokeDB.monQuality(m);
      const power = m.powerLevel||0;
      const rarityColor = m.rarityColor||'#8a8a8a';
      const rarityName = m.rarity||'Comum';
      return `<div class="slot ${m.uid===p.activeUid?'active':''}" data-uid="${m.uid}" data-poke-detail="${m.uid}" title="Clique para ver detalhes">
        <button class="rel" data-rel="${m.uid}" title="Soltar (+${m.lvl*15} ouro)">✕</button>
        <button class="poke-detail-btn" data-poke-detail="${m.uid}" title="Ver detalhes">🔍</button>
        ${monImg(sp.dex, m.shiny, 56)}
        <div class="sl-info">
          <div class="sl-name">${m.shiny?'<span class="shiny-emoji">✨</span> ':''}${sp.name}</div>
          <div class="sl-meta"><span>Nv ${m.lvl}</span><span style="color:${rarityColor}">${rarityName} · Poder ${power}</span></div>
          <div class="sl-hp"><i style="width:${hpPct}%"></i></div>
          <div class="sl-xp"><i style="width:${xpPct}%"></i></div>
          <div class="sl-meta"><span>${Math.ceil(m.hp)}/${st.maxHp} HP</span><span>${m.xp}/${PokeDB.xpToNext(m.lvl)} XP</span></div>
        </div>
      </div>`;
    };
    $('#teamBody').innerHTML =
      '<div class="section-sub">Equipe (' + p.team.length + '/6) — clique para ativar</div>' +
      '<div class="team-slots">' + p.team.map(m=>slot(m, true)).join('') + '</div>' +
      '<div class="section-sub">Caixa (' + p.box.length + ')</div>' +
      (p.box.length
        ? '<div class="team-slots">' + p.box.map(m=>slot(m, false)).join('') + '</div>'
        : '<p class="map-empty">A caixa está vazia. Captures com a equipe cheia vão para cá.</p>');

    $$('#teamBody .slot').forEach(el=>{
      el.addEventListener('click', (e)=>{
        if(e.target.closest('[data-rel]')) return;
        const uid = el.dataset.uid;
        if(!uid) return;
        if(e.target.closest('.poke-detail-btn') || e.target.classList.contains('poke-detail-btn')){
          this._pokeDetailUid = uid;
          this.renderPokeDetail(uid);
          $('#pokeDetailModal').classList.remove('hidden');
          return;
        }
        if(p.team.some(m=>m.uid===uid)){
          Game.setActive(uid);
          this.renderTeam();
        }
      });
    });
    $$('#teamBody [data-rel]').forEach(btn=>{
      btn.addEventListener('click', (e)=>{
        e.stopPropagation();
        const uid = btn.dataset.rel;
        const all = p.team.concat(p.box);
        const m = all.find(x=>x.uid===uid);
        if(m && confirm(`Soltar ${PokeDB.sp(m.sp).name} (Nv ${m.lvl})? Você recebe ${m.lvl*15} de ouro.`)){
          Game.releaseMon(uid);
          this.renderTeam();
        }
      });
    });
  },

  /* ================= DETALHES DO POKÉMON ================= */
  renderPokeDetail(uid){
    const p = Game.player;
    const all = p.team.concat(p.box);
    const m = all.find(x=>x.uid===uid);
    if(!m) return;
    const sp = PokeDB.sp(m.sp);
    const st = PokeDB.monStats(m);
    const quality = PokeDB.monQuality(m);
    const naturalPower = PokeDB.monNaturalPower(m);
    const hpPct = Math.round(m.hp/st.maxHp*100);
    const xpPct = Math.round(m.xp/PokeDB.xpToNext(m.lvl)*100);
    const inTeam = p.team.some(x=>x.uid===uid);
    const isActive = p.activeUid === uid;

    const typeColor = PokeDB.TYPE_COLORS?.[sp.type1] || '#a0a0a0';

    /* compatibilidade: Pokémon capturados antes da atualização não têm iv/powerLevel/rarity */
    if(!m.iv){ m.iv = {hp:0, atk:0, def:0, spd:0}; }
    if(!m.powerLevel){ m.powerLevel = 1; }
    if(!m.rarity){ m.rarity = 'Comum'; m.rarityColor = '#8a8a8a'; }

    const statBars = [
      {label:'HP', val:st.maxHp, max:st.maxHp},
      {label:'ATK', val:st.atk, max:st.atk*2},
      {label:'DEF', val:st.def, max:st.def*2},
      {label:'SPD', val:st.spd, max:st.spd*2}
    ];

    const html = `
    <div style="display:flex;gap:16px;align-items:flex-start;">
      <div style="flex:0 0 140px;text-align:center;">
        ${monImg(sp.dex, m.shiny, 110)}
        <div style="margin-top:8px;font-family:var(--font-pixel);font-size:10px;color:var(--gold2);">
          Nv ${m.lvl} ${m.shiny?'✨ Shiny':''}
        </div>
      </div>
      <div style="flex:1;">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
          <span style="background:${typeColor};color:#000;padding:2px 8px;border-radius:3px;font-family:var(--font-pixel);font-size:12px;text-transform:uppercase;">${sp.type1}</span>
          <span style="background:${m.rarityColor};color:#fff;padding:2px 8px;border-radius:3px;font-family:var(--font-pixel);font-size:12px;">${m.rarity}</span>
          <span style="font-size:14px;color:var(--txt2);">Poder: <b style="color:${m.rarityColor}">${m.powerLevel}</b></span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px;">
          <div class="poke-stat"><div class="poke-stat-label">P2</div><div class="poke-stat-val goldtxt">${m.iv.hp}</div></div>
          <div class="poke-stat"><div class="poke-stat-label">IV</div><div class="poke-stat-val goldtxt">${quality}%</div></div>
          <div class="poke-stat"><div class="poke-stat-label">Q</div><div class="poke-stat-val goldtxt">${quality}</div></div>
          <div class="poke-stat"><div class="poke-stat-label">N</div><div class="poke-stat-val goldtxt">${naturalPower}</div></div>
        </div>
        <div style="margin-bottom:12px;">
          <div style="font-family:var(--font-pixel);font-size:9px;color:var(--gold2);margin-bottom:4px;">HP</div>
          <div class="bar hp" style="height:10px;"><div class="fill" style="width:${hpPct}%"></div></div>
          <div style="font-size:13px;color:var(--txt2);margin-top:2px;">${Math.ceil(m.hp)}/${st.maxHp} HP</div>
        </div>
        <div style="margin-bottom:14px;">
          <div style="font-family:var(--font-pixel);font-size:9px;color:var(--gold2);margin-bottom:4px;">XP</div>
          <div class="bar xp" style="height:10px;"><div class="fill" style="width:${xpPct}%"></div></div>
          <div style="font-size:13px;color:var(--txt2);margin-top:2px;">${m.xp}/${PokeDB.xpToNext(m.lvl)} XP</div>
        </div>
      </div>
    </div>

    <div style="margin-top:16px;border-top:2px solid var(--edge);padding-top:12px;">
      <div style="font-family:var(--font-pixel);font-size:10px;color:var(--gold);margin-bottom:8px;">📊 STATS ATUAIS</div>
      <div style="display:flex;gap:20px;">
        <div style="flex:0 0 150px;">
          <svg width="140" height="140" viewBox="0 0 140 140" style="transform:rotate(-90deg);">
            <circle cx="70" cy="70" r="58" fill="none" stroke="#2a1e3e" stroke-width="2"/>
            <circle cx="70" cy="70" r="58" fill="none" stroke="${typeColor}" stroke-width="3" stroke-dasharray="365" stroke-dashoffset="365" style="transition:stroke-dashoffset 1s;"/>
            <line x1="70" y1="12" x2="70" y2="28" stroke="${typeColor}" stroke-width="2"/>
            <line x1="122" y1="70" x2="128" y2="70" stroke="${typeColor}" stroke-width="2"/>
            <line x1="70" y1="112" x2="70" y2="128" stroke="${typeColor}" stroke-width="2"/>
            <line x1="12" y1="70" x2="28" y2="70" stroke="${typeColor}" stroke-width="2"/>
            <text x="70" y="20" text-anchor="middle" font-family="var(--font-pixel)" font-size="8" fill="var(--txt2)">HP</text>
            <text x="132" y="74" font-family="var(--font-pixel)" font-size="8" fill="var(--txt2)">ATK</text>
            <text x="70" y="132" text-anchor="middle" font-family="var(--font-pixel)" font-size="8" fill="var(--txt2)">DEF</text>
            <text x="16" y="74" font-family="var(--font-pixel)" font-size="8" fill="var(--txt2)">SPD</text>
          </svg>
          <div style="font-size:11px;color:var(--txt2);margin-top:6px;text-align:center;">Radar de atributos</div>
        </div>
        <div style="flex:1;">
          ${statBars.map(sb=>{
            const pct = Math.round(sb.val/sb.max*100);
            return `<div style="margin-bottom:8px;">
              <div style="display:flex;justify-content:space-between;font-family:var(--font-pixel);font-size:9px;color:var(--gold2);margin-bottom:2px;">
                <span>${sb.label}</span><span>${sb.val}</span>
              </div>
              <div class="bar" style="height:6px;"><div class="fill" style="width:${pct}%;background:${typeColor}"></div></div>
            </div>`;
          }).join('')}
        </div>
      </div>
    </div>

    <div style="margin-top:16px;border-top:2px solid var(--edge);padding-top:12px;">
      <div style="font-family:var(--font-pixel);font-size:10px;color:var(--gold);margin-bottom:8px;">🧬 STATS-BASE DA ESPÉCIE</div>
      <div style="font-size:13px;color:var(--txt2);">
        HP: <b>${PokeDB.SPECIES[m.sp].base.hp}</b> · ATK: <b>${PokeDB.SPECIES[m.sp].base.atk}</b> · DEF: <b>${PokeDB.SPECIES[m.sp].base.def}</b> · SPD: <b>${PokeDB.SPECIES[m.sp].base.spd}</b><br>
        <span style="font-size:11px;color:var(--txt2);">Valores base da espécie ${sp.name}. IVs individuais afetam os stats finais.</span>
      </div>
    </div>

    <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn small" data-poke-action="setactive">${isActive?'⚔ Ativo':'→ Colocar em campo'}</button>
      <button class="btn small" data-poke-action="close">Fechar</button>
    </div>
    `;
    $('#pokeDetailBody').innerHTML = html;
    $('#pokeDetailName').textContent = `${sp.name} Nv ${m.lvl}`;

    $$('[data-poke-action]').forEach(btn=>{
      btn.addEventListener('click',()=>{
        const action = btn.dataset.pokeAction;
        if(action==='setactive'){
          Game.setActive(uid);
          App.openModal('teamModal');
        }else{
          $('#pokeDetailModal').classList.add('hidden');
        }
      });
    });
  },

  /* ================= CONQUISTAS ================= */
  renderAch(){
    const p = Game.player;
    const done = Object.keys(p.ach).length;
    $('#achBody').innerHTML =
      `<div class="row between" style="margin-bottom:10px"><span>Progresso:</span>
       <b class="goldtxt">${done}/${PokeDB.ACH.length}</b></div>` +
      PokeDB.ACH.map(a=>{
        const ok = !!p.ach[a.id];
        return `<div class="ach-row ${ok?'done':''}">
          <span class="ach-ico">${a.ico}</span>
          <div><div class="ach-name">${a.name} ${ok?'✔':''}</div>
          <div class="ach-desc">${a.desc}</div></div>
        </div>`;
      }).join('');
  },

  /* ================= CONFIGURAÇÕES ================= */
  renderSettings(){
    const s = Game.settings;
    $('#setBody').innerHTML = `
      <div class="set-row"><span>🔊 Som</span>
        <button class="btn small" id="setMute">${s.mute?'🔇 Mudo':'🔊 Ligado'}</button></div>
      <div class="set-row"><span>🌅 Iluminação</span>
        <span class="pill">Ciclo automático (24h)</span></div>
      <div class="set-row"><span>📳 Tremor de tela</span>
        <input type="checkbox" id="setShake" ${s.shake?'checked':''} style="width:20px;height:20px;accent-color:var(--gold)"></div>
      <div class="set-row"><span>💥 Números de dano</span>
        <input type="checkbox" id="setFloats" ${s.floats!==false?'checked':''} style="width:20px;height:20px;accent-color:var(--gold)"></div>
      <div class="set-row"><span>💾 Salvamento</span><span>Automático a cada 15s</span></div>
      <p class="set-note">Seu progresso fica salvo neste navegador. Sprites são carregados da PokeAPI (cache offline em IndexedDB) e todo o visual é gerado proceduralmente em Canvas.</p>
      <p class="set-note">O ciclo dia/noite segue um ritmo de 24h real (4 min = 1 dia).</p>
      <div class="row" style="gap:8px;margin-top:12px">
        <button class="btn danger" id="setReset">⚠ Resetar progresso</button>
        <button class="btn" id="setLogout">🚪 Sair da conta</button>
      </div>`;

    $('#setMute').addEventListener('click', ()=>{
      Game.setSetting('mute', !Game.settings.mute);
      this.renderSettings();
    });
    $('#setShake').addEventListener('change', e=>Game.setSetting('shake', e.target.checked));
    $('#setFloats').addEventListener('change', e=>{
      Game.setSetting('floats', e.target.checked);
      PFX.textsEnabled = e.target.checked;
    });
    $('#setLogout').addEventListener('click', ()=>this.logout());
    $('#setReset').addEventListener('click', ()=>{
      if(!confirm('Resetar TODO o progresso desta conta? O treinador volta ao nível 1 com o inicial original!')) return;
      const starter = this.account.starter || 'charmander';
      this.account.save = PokeDB.startSave(this.account.name, starter);
      this.persistSave();
      this.toast('Progresso resetado! Recarregando...', 'danger');
      setTimeout(()=>location.reload(), 900);
    });
  },
  renderSettingsLive(){ /* atualização leve (sem perder foco dos inputs) */ }
};

function cap(s){ return s.charAt(0).toUpperCase()+s.slice(1); }
function escapeHtml(value){
  const entity = code => String.fromCharCode(38) + '#' + code + ';';
  return String(value ?? '')
    .replace(/&/g, entity(38))
    .replace(/</g, entity(60))
    .replace(/>/g, entity(62))
    .replace(/"/g, entity(34))
    .replace(/'/g, entity(39));
}
function fmtBRL(value){
  return new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'}).format(Number(value) || 0);
}
function formatDuration(ms){
  const total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if(hours) return `${hours}h ${String(minutes).padStart(2,'0')}m`;
  return `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
}

window.App = App;
})();
