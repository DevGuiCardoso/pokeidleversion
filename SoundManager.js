/* ============================================================
   POKÉ-IDLE RPG — SOUND MANAGER
   Efeitos sonoros 8-bit/16-bit 100% sintetizados (Web Audio API)
   Sem nenhum arquivo de áudio externo.
   ============================================================ */
(function(){
'use strict';

const Sfx = {
  ctx:null, master:null, muted:false, _unlocked:false,

  /* Desbloqueia o AudioContext no primeiro gesto do usuário */
  unlock(){
    if(!this.ctx){
      try{
        const AC = window.AudioContext || window.webkitAudioContext;
        if(!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.42;
        this.master.connect(this.ctx.destination);
      }catch(e){ return; }
    }
    if(this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    this._unlocked = true;
  },

  setMuted(m){
    this.muted = m;
    if(this.master) this.master.gain.value = m ? 0 : 0.42;
  },

  /* Oscilador com envelope linear e varredura de frequência */
  tone(f0, f1, dur, type, vol, delay){
    if(!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + (delay||0);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(Math.max(20,f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20,f1||f0), t+dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol||0.2, t+0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t+dur+0.02);
  },

  /* Ruído branco filtrado (impactos, fumaça, whoosh) */
  noise(dur, vol, lp, hp, delay){
    if(!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + (delay||0);
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for(let i=0;i<len;i++) d[i] = Math.random()*2-1;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol||0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
    let node = src;
    if(lp){ const f = this.ctx.createBiquadFilter(); f.type='lowpass'; f.frequency.value=lp; node.connect(f); node=f; }
    if(hp){ const f = this.ctx.createBiquadFilter(); f.type='highpass'; f.frequency.value=hp; node.connect(f); node=f; }
    node.connect(g); g.connect(this.master);
    src.start(t);
  },

  /* Pequeno arpejo: [[freq, dur], ...] */
  arp(notes, type, vol, gap){
    if(!this.ctx || this.muted) return;
    let t = 0;
    for(const [f, d] of notes){ this.tone(f, f, d, type||'square', vol||0.18, t); t += (gap!==undefined?gap:0.09); }
  },

  /* ---- Biblioteca de efeitos ---- */
  play(name, opt){
    opt = opt || {};
    if(!this.ctx || this.muted) return;
    switch(name){
      case 'click':     this.tone(880, 620, 0.06, 'square', 0.12); break;
      case 'hover':     this.tone(520, 560, 0.03, 'square', 0.05); break;
      case 'hit':       this.noise(0.09, 0.22, 2200); this.tone(220, 80, 0.1, 'square', 0.18); break;
      case 'crit':      this.noise(0.16, 0.3, 3200); this.tone(340, 50, 0.18, 'sawtooth', 0.24); break;
      case 'fire':      this.noise(0.28, 0.24, 900); this.tone(160, 60, 0.22, 'sawtooth', 0.1); break;
      case 'water':     this.tone(700, 180, 0.2, 'sine', 0.16); this.noise(0.18, 0.12, 1400, 500); break;
      case 'grass':     this.noise(0.14, 0.16, 5000, 1200); this.tone(300, 420, 0.08, 'triangle', 0.1); break;
      case 'electric':  for(let i=0;i<4;i++) this.tone(1200+Math.random()*900, 300, 0.04, 'square', 0.1, i*0.035); break;
      case 'psychic':   this.tone(500, 900, 0.16, 'sine', 0.14); this.tone(750, 1300, 0.16, 'sine', 0.1, 0.05); break;
      case 'ghost':     this.tone(220, 90, 0.3, 'sine', 0.14); this.noise(0.25, 0.08, 500); break;
      case 'rock':      this.noise(0.14, 0.26, 700); this.tone(140, 60, 0.12, 'square', 0.16); break;
      case 'ice':       this.tone(1500, 900, 0.1, 'triangle', 0.12); this.noise(0.1, 0.1, 6000, 2500); break;
      case 'slash':     this.noise(0.08, 0.2, 4000, 900); break;
      case 'throw':     this.tone(280, 940, 0.2, 'sine', 0.15); this.noise(0.16, 0.06, 2000, 600); break;
      case 'ballopen':  this.tone(400, 1400, 0.12, 'square', 0.16); this.tone(800, 2000, 0.12, 'sine', 0.1, 0.05); break;
      case 'wobble':    this.tone(210, 175, 0.1, 'sine', 0.2); break;
      case 'capture':   this.arp([[523,0.1],[659,0.1],[784,0.1],[1047,0.22]], 'square', 0.16, 0.1); break;
      case 'fail':      this.tone(320, 110, 0.4, 'sawtooth', 0.16); break;
      case 'levelup':   this.arp([[392,0.09],[523,0.09],[659,0.09],[784,0.18]], 'triangle', 0.18, 0.08); break;
      case 'acclevel':  this.arp([[440,0.08],[554,0.08],[659,0.08],[880,0.2]], 'square', 0.14, 0.07); break;
      case 'evolve':    this.arp([[262,0.1],[330,0.1],[392,0.1],[523,0.1],[659,0.1],[784,0.1],[1047,0.3]], 'square', 0.16, 0.11); this.noise(0.8, 0.05, 3000, 800); break;
      case 'coin':      this.tone(988, 988, 0.06, 'square', 0.13); this.tone(1319, 1319, 0.14, 'square', 0.13, 0.06); break;
      case 'heal':      this.tone(660, 660, 0.1, 'sine', 0.14); this.tone(880, 880, 0.16, 'sine', 0.14, 0.09); break;
      case 'faint':     this.tone(240, 40, 0.5, 'sawtooth', 0.18); break;
      case 'encounter': this.tone(600, 900, 0.09, 'square', 0.15); this.tone(900, 1200, 0.12, 'square', 0.15, 0.1); break;
      case 'rustle':    this.noise(0.14, 0.1, 2600, 700); break;
      case 'flee':      this.tone(500, 220, 0.2, 'triangle', 0.13); break;
      case 'deny':      this.tone(180, 140, 0.12, 'square', 0.14); this.tone(140, 100, 0.14, 'square', 0.14, 0.1); break;
      case 'ach':       this.arp([[659,0.08],[784,0.08],[988,0.08],[1319,0.24]], 'triangle', 0.16, 0.08); break;
      case 'step':      this.noise(0.04, 0.05, 800); break;
      case 'cry':       { const p = opt.pitch || 300; this.tone(p*1.2, p*0.7, 0.16, 'square', 0.14); this.tone(p*0.9, p*1.4, 0.12, 'square', 0.1, 0.14); break; }
      case 'shiny':     this.arp([[1319,0.07],[1568,0.07],[2093,0.2]], 'sine', 0.13, 0.06); break;
      default: break;
    }
  }
};

/* Desbloqueio automático no primeiro gesto */
const unlockOnce = () => { Sfx.unlock(); };
window.addEventListener('pointerdown', unlockOnce);
window.addEventListener('keydown', unlockOnce);

window.Sfx = Sfx;
})();
