/* Claude Toronto Hackathon 2027 — soundtrack + flight sounds (Web Audio API).
   Music: plays music.mp3 from next to index.html. If that file is missing, a built-in synthwave track
   (synthesised here, no audio files) plays instead and builds as the drone flies.
   Flight sounds: a soft rushing-air bed that swells with speed, a whoosh on take-off, a sub drop on landing.
   Public API (window.ClaudeAudio): toggle(), setLevel(stopIndex), flight(ms), land(stopIndex), air(0..1), on. */
(() => {
  const BPM = 118, SPB = 60 / BPM, S16 = SPB / 4, LOOK = 0.3;   // generous lookahead so a slow frame never starves the music
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  // A minor: Am – F – C – G (i – VI – III – VII), one bar each
  const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
  const ROOTS = [45, 41, 48, 43];
  const BASS = [0, 12, 0, 12, 0, 12, 0, 12];                     // octave-pumping eighths
  const ARP = [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 2, 3];   // indexes into chord tones + octave
  // four-bar lead hook: [step16, midi, length16]
  const LEAD = [
    [[0, 76, 3], [3, 74, 1], [4, 72, 2], [6, 69, 2], [8, 72, 4], [12, 74, 2], [14, 76, 2]],
    [[0, 77, 4], [4, 76, 2], [6, 74, 2], [8, 72, 6], [14, 69, 2]],
    [[0, 76, 3], [3, 74, 1], [4, 72, 2], [6, 67, 2], [8, 72, 4], [12, 74, 4]],
    [[0, 71, 4], [4, 74, 4], [8, 79, 6], [14, 76, 2]]
  ];

  let ctx = null, on = false, level = 0, pendingLevel = 0, timer = 0, nextT = 0, step = 0;
  let master, music, musicLP, pump, fx, revIn, dlyIn, noise;
  // the soundtrack file sits next to index.html; if it can't load, the built-in synth track plays instead
  // the soundtrack: a copy next to index.html if there is one, otherwise streamed from the composer's site.
  // "Simulacra" by Scott Buckley - released under CC-BY 4.0. www.scottbuckley.com.au
  const TRACK_URLS = [window.CLAUDE_MUSIC || 'music.mp3', 'https://www.scottbuckley.com.au/library/wp-content/uploads/2025/03/Simulacra.mp3'], TRACK_GAIN = 0.85;
  let track = null, trackMode = '';                 // '' | 'pending' | 'web' (through Web Audio) | 'el' (plain <audio>) | 'synth'
  let airG, airLP, airLast = -1;

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = 0;
    master.connect(comp).connect(ctx.destination);
    music = ctx.createGain(); music.gain.value = 0.9;
    musicLP = ctx.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.frequency.value = 18000; musicLP.Q.value = 0.7;
    music.connect(musicLP).connect(master);
    pump = ctx.createGain(); pump.connect(music);                 // side-chained by the kick
    fx = ctx.createGain(); fx.gain.value = 0.9; fx.connect(master);
    // reverb from a generated impulse
    const len = Math.floor(ctx.sampleRate * 2.4), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    const rev = ctx.createConvolver(); rev.buffer = ir;
    revIn = ctx.createGain(); revIn.gain.value = 0.32; revIn.connect(rev).connect(music);
    // dotted-eighth delay for the arp and lead
    const dly = ctx.createDelay(1.5); dly.delayTime.value = SPB * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.34;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 3200;
    dlyIn = ctx.createGain(); dlyIn.gain.value = 0.28;
    dlyIn.connect(dly); dly.connect(dlp).connect(fb).connect(dly); dlp.connect(pump);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    buildAir();
  }

  // soft rushing-air bed: brown noise in two slightly different loops, with slow gusts; swells while flying
  function buildAir() {
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } }
    airLP = filt('lowpass', 450, 0.6); airG = ctx.createGain(); airG.gain.value = 0.03;
    airLP.connect(airG).connect(fx);
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(airLP); src.start();
    const gust = ctx.createOscillator(), gg = ctx.createGain(); gust.frequency.value = 0.13; gg.gain.value = 0.014; gust.connect(gg).connect(airG.gain); gust.start();
    const sway = ctx.createOscillator(), sg = ctx.createGain(); sway.frequency.value = 0.07; sg.gain.value = 140; sway.connect(sg).connect(airLP.frequency); sway.start();
  }

  function startSynth() {
    trackMode = 'synth';
    if (on && !timer) { nextT = ctx.currentTime + 0.08; step = 0; timer = setInterval(tick, 25); }
  }
  function startTrack(i = 0) {
    trackMode = 'pending';
    const url = TRACK_URLS[i], el = track = new Audio(); el.loop = true; el.preload = 'auto';
    el.addEventListener('error', () => { if (track !== el) return; track = null; if (i + 1 < TRACK_URLS.length) { startTrack(i + 1); if (on) fadeEl(TRACK_GAIN * 0.8, 600); } else startSynth(); }, { once: true });
    el.src = url;
    const sameOrigin = new URL(url, location.href).origin === location.origin;
    if (/^https?:$/.test(location.protocol) && sameOrigin) {
      try { const src = ctx.createMediaElementSource(el), g = ctx.createGain(); g.gain.value = TRACK_GAIN; src.connect(g).connect(music); trackMode = 'web'; }
      catch (e) { trackMode = 'el'; }
    } else trackMode = 'el';                           // from disk or another site: the browser won't let Web Audio read it, so play it directly
    if (trackMode === 'el') el.volume = 0;
    el.play().catch(() => {});
  }
  function fadeEl(to, ms) {
    if (!track) return;
    const from = track.volume, t0 = performance.now();
    const f = () => { const k = Math.min(1, (performance.now() - t0) / ms); if (track) track.volume = from + (to - from) * k; if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }

  const env = (g, t, a, peak, d, end = 0.0001) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(end, t + a + d); };
  const osc = (type, f, t, stop, dest, detune = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = detune; o.connect(dest); o.start(t); o.stop(stop); return o; };
  const noiseSrc = (t, stop, dest) => { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.connect(dest); s.start(t, Math.random() * 0.5); s.stop(stop); return s; };
  const filt = (type, f, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };

  function kick(t) {
    const g = ctx.createGain(); g.connect(music); env(g, t, 0.003, 0.95, 0.34);
    const o = osc('sine', 150, t, t + 0.4, g); o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
    const c = ctx.createGain(); c.connect(music); env(c, t, 0.001, 0.25, 0.02);
    osc('square', 1200, t, t + 0.03, c);
    pump.gain.cancelScheduledValues(t); pump.gain.setValueAtTime(0.22, t); pump.gain.linearRampToValueAtTime(1, t + SPB * 0.85);
  }
  function snare(t, vol = 0.42) {
    const g = ctx.createGain(); env(g, t, 0.002, vol, 0.2); g.connect(music); g.connect(revIn);
    const bp = filt('bandpass', 1900, 0.8); bp.connect(g); noiseSrc(t, t + 0.3, bp);
    const tg = ctx.createGain(); env(tg, t, 0.002, vol * 0.5, 0.09); tg.connect(music);
    const o = osc('triangle', 200, t, t + 0.12, tg); o.frequency.exponentialRampToValueAtTime(140, t + 0.1);
  }
  function hat(t, open, vol) {
    const g = ctx.createGain(); env(g, t, 0.001, vol, open ? 0.24 : 0.035); g.connect(music);
    const hp = filt('highpass', open ? 6500 : 8000, 0.9); hp.connect(g); noiseSrc(t, t + (open ? 0.3 : 0.06), hp);
  }
  function crash(t, vol = 0.16) {
    const g = ctx.createGain(); env(g, t, 0.002, vol, 1.8); g.connect(music); g.connect(revIn);
    const hp = filt('highpass', 4500, 0.5); hp.connect(g); noiseSrc(t, t + 2, hp);
  }
  function bass(t, midi, dur) {
    const g = ctx.createGain(); env(g, t, 0.006, 0.3, dur * 0.9); g.connect(pump);
    const lp = filt('lowpass', 260, 7); lp.connect(g);
    lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(1100, t + 0.025); lp.frequency.exponentialRampToValueAtTime(320, t + dur);
    osc('sawtooth', mtof(midi), t, t + dur + 0.05, lp, -7); osc('sawtooth', mtof(midi), t, t + dur + 0.05, lp, 7);
    osc('sine', mtof(midi - 12), t, t + dur + 0.05, g);
  }
  function pad(t, notes, dur, vol) {
    const g = ctx.createGain(); g.connect(pump); g.connect(revIn);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.35); g.gain.setValueAtTime(vol, t + dur - 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.4);
    const lp = filt('lowpass', 1500, 1.2); lp.connect(g);
    notes.forEach(n => { osc('sawtooth', mtof(n), t, t + dur + 0.45, lp, -11); osc('sawtooth', mtof(n), t, t + dur + 0.45, lp, 11); });
  }
  function arp(t, midi, vol, bright) {
    const g = ctx.createGain(); env(g, t, 0.003, vol, 0.13); g.connect(pump); g.connect(dlyIn);
    const lp = filt('lowpass', bright, 3); lp.connect(g);
    osc('square', mtof(midi), t, t + 0.18, lp);
  }
  function lead(t, midi, dur, vol) {
    const g = ctx.createGain(); g.connect(pump); g.connect(dlyIn); g.connect(revIn);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.setValueAtTime(vol, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
    const lp = filt('lowpass', 3400, 2); lp.connect(g);
    const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 5.5; vg.gain.value = 9; vib.connect(vg);
    const a = osc('sawtooth', mtof(midi), t, t + dur + 0.15, lp, -6), b = osc('square', mtof(midi), t, t + dur + 0.15, lp, 6);
    vg.connect(a.detune); vg.connect(b.detune); vib.start(t + 0.12); vib.stop(t + dur + 0.15);
  }

  // one sixteenth of the arrangement; `level` = how far along the flight we are (0..5)
  function play(t) {
    const s = step % 16, bar = Math.floor(step / 16), ch = bar % 4, L = level;
    if (s === 0) { level = pendingLevel; if (bar % 4 === 0 && L >= 3) crash(t, L >= 5 ? 0.2 : 0.12); }
    if (s === 0) pad(t, CHORDS[ch], SPB * 4, L >= 4 ? 0.035 : 0.045);
    arp(t, CHORDS[ch][ARP[s] % 3] + 12 * (1 + Math.floor(ARP[s] / 3)), L >= 1 ? 0.07 : 0.05, 900 + L * 600);
    if (L >= 1 && s % 4 === 0) kick(t);
    if (L >= 1 && s % 2 === 0) bass(t, ROOTS[ch] + BASS[s / 2], S16 * 1.7);
    if (L >= 2) { if (s % 2 === 1) hat(t, false, s % 4 === 3 ? 0.09 : 0.05); if (s === 4 || s === 12) snare(t); }
    if (L >= 3 && s % 4 === 2) hat(t, true, 0.07);
    if (L >= 3 && s === 15 && bar % 2 === 1) snare(t, 0.22);
    if (L >= 4) LEAD[ch].forEach(([st, m, len]) => { if (st === s) lead(t, m + (L >= 5 && bar % 8 >= 4 ? 12 : 0), len * S16, 0.075); });
  }
  function tick() {
    if (!ctx) return;
    if (nextT < ctx.currentTime - 0.6) nextT = ctx.currentTime + 0.05;   // tab was asleep: skip ahead, don't burst
    while (nextT < ctx.currentTime + LOOK) { play(nextT); nextT += S16; step++; }
  }

  // browsers only start sound after a click, tap or key press (a mouse-wheel scroll doesn't count), so if
  // sound was switched on before that, it starts on the visitor's first interaction
  let armed = false, started = false, want = true;
  function armUnlock() {
    if (armed || ctx.state === 'running') return;
    armed = true;
    const evs = ['pointerdown', 'keydown', 'touchend'];
    const go = () => { if (!on) return; if (track) track.play().catch(() => {}); ctx.resume().then(() => { evs.forEach(e => removeEventListener(e, go, true)); armed = false; }); };
    evs.forEach(e => addEventListener(e, go, true));
  }
  function setOn(v) {
    on = v;
    if (on) {
      if (!ctx) build();
      ctx.resume();
      armUnlock();
      if (!trackMode) startTrack();
      else if (trackMode === 'synth') startSynth();
      else if (track) track.play().catch(() => {});
      if (trackMode === 'el') fadeEl(TRACK_GAIN * 0.8, 600);
      master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0.62, ctx.currentTime, 0.25);
    } else if (ctx) {
      master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      if (trackMode === 'el') fadeEl(0, 400);
      setTimeout(() => { if (!on) { clearInterval(timer); timer = 0; if (track) track.pause(); ctx.suspend(); } }, 500);
    }
    document.dispatchEvent(new CustomEvent('claudeaudio', { detail: { on } }));
  }

  const api = {
    // sound is on by default, but nothing plays until the drop starts (start()); toggling before that just flips the preference
    get on() { return started ? on : want; },
    get _ctx() { return ctx; }, get _out() { return master; }, get _mode() { return trackMode; },   // used by the test harness
    // called every frame with how hard the drone is flying (0 hovering .. 1 full speed)
    air(v) {
      if (!on || !ctx || !airG || Math.abs(v - airLast) < 0.03) return;
      airLast = v; const t = ctx.currentTime;
      airG.gain.setTargetAtTime(0.03 + v * 0.26, t, 0.25); airLP.frequency.setTargetAtTime(450 + v * 2600, t, 0.3);
    },
    toggle() { if (!started) { want = !want; document.dispatchEvent(new CustomEvent('claudeaudio', { detail: { on: want } })); } else setOn(!on); },
    start() { if (started) return; started = true; if (want) setOn(true); },
    setLevel(i) { pendingLevel = Math.max(0, Math.min(5, i)); if (!timer) level = pendingLevel; },
    // drone takes off: whoosh, and the music is filtered down then swept open for the landing
    flight(ms) {
      if (!on || !ctx) return;
      const t = ctx.currentTime, d = Math.max(0.6, ms / 1000);
      const g = ctx.createGain(); g.connect(fx); g.connect(revIn);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.34, t + d * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      const bp = filt('bandpass', 300, 1.4); bp.connect(g);
      bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(2800, t + d * 0.5); bp.frequency.exponentialRampToValueAtTime(500, t + d);
      noiseSrc(t, t + d + 0.1, bp);
      musicLP.frequency.cancelScheduledValues(t); musicLP.frequency.setValueAtTime(musicLP.frequency.value, t);
      musicLP.frequency.exponentialRampToValueAtTime(700, t + d * 0.3); musicLP.frequency.exponentialRampToValueAtTime(18000, t + d);
    },
    // touchdown: sub drop + crash
    land(i) {
      api.setLevel(i);
      if (!on || !ctx) return;
      const t = ctx.currentTime + 0.01;
      const synth = trackMode === 'synth';
      const g = ctx.createGain(); env(g, t, 0.004, synth ? 0.8 : 0.45, 0.9); g.connect(fx);
      const o = osc('sine', 110, t, t + 1, g); o.frequency.exponentialRampToValueAtTime(32, t + 0.6);
      if (synth) crash(t, 0.12);
    }
  };
  window.ClaudeAudio = api;
  document.addEventListener('visibilitychange', () => {
    if (!ctx || !on) return;
    if (document.hidden) { ctx.suspend(); if (track) track.pause(); }
    else { ctx.resume(); nextT = ctx.currentTime + 0.05; if (track) track.play().catch(() => {}); }
  });
})();
