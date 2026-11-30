(() => {
  'use strict';
  // Frequencies are integers in tenths of a MHz, so "exactly 404.4" is an exact comparison.
  const MIN = 3800, MAX = 4300, TARGET = 4044, RADIUS = 90, SNAP = 4, COOL = 2500;
  const GLYPHS = '░▒▓█#%&?/\\|<>=+*';
  const BANDS = ['No carrier', 'Faint carrier', 'Signal rising', 'Near lock', 'Locked'];
  const SAYS = [
    'No signal. Turn the dial and listen for a carrier.',
    'Faint carrier. Something is out there.',
    'Signal rising. Fragments are surfacing.',
    'Near lock. Tune gently, one step at a time.',
    'Locked at 404.4 megahertz. Transmission recovered.',
  ];
  const $ = (s) => document.querySelector(s);
  const root = document.documentElement, stage = $('#stage');
  const dial = $('#dial'), freqEl = $('#freq'), lcd = $('#lcd'), status = $('#status');
  const meter = $('.meter'), badge = $('#badge'), wave = $('#wave'), h2 = $('#log-h');
  const replay = $('#replay'), reset = $('#reset'), pingBtn = $('#ping'), soundBtn = $('#sound');
  const slog = $('#slog'), heard = $('#heard'), fragList = $('#frags'), knob = $('.knob');
  let cx = null;
  try { cx = wave.getContext ? wave.getContext('2d') : null; } catch { cx = null; }
  const calm = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false, addEventListener() {}, addListener() {} };

  // Small deterministic hash: stable "random" numbers for garbling and noise.
  const hash = (i, k) => {
    let h = Math.imul(i + 1, 374761393) ^ Math.imul(k + 1, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const strength = (v) => { const d = Math.abs(v - TARGET); return d >= RADIUS ? 0 : (1 - d / RADIUS) ** 2; };
  const bandOf = (v, signal = sig) => {
    const d = Math.abs(v - TARGET);
    // Lock is confirmed only when both the dial and the received signal have settled.
    // The meter, status badge, and replay action therefore cannot claim a lock prematurely.
    return d === 0 ? (signal >= 0.998 ? 4 : 3) : d <= 25 ? 3 : d <= 55 ? 2 : Math.round(strength(v) * 100) > 0 ? 1 : 0;
  };

  // The missing path names the station and decides where the dial starts (always out of range).
  let pathHash = 2166136261;
  for (const c of location.pathname) pathHash = Math.imul(pathHash ^ c.codePointAt(0), 16777619);
  pathHash >>>= 0;
  const txId = 'LT-' + (pathHash & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  let p = location.pathname;
  try { p = decodeURIComponent(p); } catch { /* keep the raw path */ }
  const known = Boolean(p) && p !== '/404.html';
  const shown = !known ? 'this address' : p.length > 48 ? p.slice(0, 47) + '…' : p;
  const short = !known ? 'this address' : p.length > 26 ? p.slice(0, 25) + '…' : p;
  const startFreq = () => {
    let v = MIN + Math.round((pathHash / 4294967295) * (MAX - MIN));
    if (Math.abs(v - TARGET) < RADIUS) v += v < TARGET ? -RADIUS : RADIUS;
    return v;
  };

  const begin = startFreq();
  let f = begin, band = -1, goal = 0, sig = 0, rate = 0.14, tick = 0, started = false;
  let raf = 0, idle = 0, last = 0, lastDraw = 0, activeUntil = 0, onscreen = true;
  let hintLevel = 0, coolUntil = 0, shoutTimer = 0, pingTimer = 0;
  // Replay progress is separate from RF signal strength: a locked receiver stays at 100%.
  let replayProgress = null;
  const REPLAY_DURATION = 4200;

  // Every timer goes through here so reset and pagehide can cancel them all.
  const timers = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  };
  const cancelTimer = (id) => {
    if (!id) return;
    clearTimeout(id);
    timers.delete(id);
  };
  const clearTimers = () => {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    shoutTimer = 0;
    pingTimer = 0;
  };
  const setStatus = (m) => {
    cancelTimer(shoutTimer);
    shoutTimer = 0;
    status.textContent = m;
  };
  // Blank-then-set makes a live region repeat identical text; a newer message cancels a pending one.
  const shout = (m) => {
    cancelTimer(shoutTimer);
    status.textContent = '';
    shoutTimer = later(() => {
      shoutTimer = 0;
      status.textContent = m;
    }, 60);
  };

  // Fragments: .g is decorative (hidden from assistive tech); #heard is what screen readers get, once per fragment.
  const frags = [...fragList.querySelectorAll('.g')].map((g) => ({
    g, said: false,
    text: (g.dataset.text || g.textContent).trim().replace('{tx}', txId).replace('{path}', short),
  }));
  fragList.setAttribute('aria-hidden', 'true');
  const paint = () => {
    const progress = replayProgress === null ? sig : replayProgress;
    frags.forEach((fr, i) => {
      const c = Math.max(0, Math.min(1, (progress - i * 0.18 - 0.05) / 0.35));
      const out = c >= 1 ? fr.text : [...fr.text].map((ch, j) =>
        ch === ' ' || hash(j, i) < c ? ch : GLYPHS[(hash(j, tick + 31) * GLYPHS.length) | 0]).join('');
      if (fr.g.textContent !== out) fr.g.textContent = out;
      fr.g.classList.toggle('ok', c >= 1);
      if (c >= 1 && !fr.said) {
        fr.said = true;
        const line = document.createElement('p');
        line.textContent = `Fragment ${i + 1} of ${frags.length}: ${fr.text}`;
        heard.append(line);
      }
    });
  };

  // Optional synthesized audio: no files, never started automatically, one set of nodes for the page's life.
  const audio = (() => {
    let c = null, master, noiseG, toneG, osc, on = false, busy = false, requestId = 0;
    const supported = Boolean(window.AudioContext || window.webkitAudioContext);
    const ui = (state) => {
      soundBtn.setAttribute('aria-pressed', String(state === 'on'));
      soundBtn.setAttribute('aria-busy', String(state === 'busy'));
      soundBtn.textContent = { on: 'Sound: on', off: 'Sound: off', busy: 'Starting…', na: 'Sound unavailable' }[state];
      soundBtn.disabled = state === 'na' || state === 'busy';
    };
    const init = () => {
      if (c) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      let created = null;
      try {
        created = new AC();
        c = created;
        const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        const src = c.createBufferSource(), bp = c.createBiquadFilter();
        src.buffer = buf; src.loop = true; bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.6;
        master = c.createGain(); master.gain.value = 0; master.connect(c.destination);
        noiseG = c.createGain(); toneG = c.createGain(); noiseG.gain.value = 0; toneG.gain.value = 0;
        osc = c.createOscillator();
        src.connect(bp); bp.connect(noiseG); noiseG.connect(master);
        osc.connect(toneG); toneG.connect(master);
        src.start(); osc.start();
        c.onstatechange = () => { if (on && c && c.state !== 'running') off(); };
        return true;
      } catch {
        if (created) created.close().catch(() => {});
        c = null; return false;
      }
    };
    const mix = () => {
      if (!on) return;
      const t = c.currentTime;
      noiseG.gain.setTargetAtTime(0.004 + (1 - sig) * 0.03, t, 0.05);
      toneG.gain.setTargetAtTime(sig * 0.02 * (band === 4 ? 0.4 : 1), t, 0.05);
      osc.frequency.setTargetAtTime(180 + sig * 260, t, 0.05);
    };
    const beep = (hz, ms, vol = 0.06, when = 0) => {
      if (!on) return;
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + when;
      o.frequency.value = hz; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + ms / 1000 + 0.02);
    };
    const off = () => {
      requestId += 1;
      on = false; busy = false;
      if (c) {
        const t = c.currentTime;                       // mute first so it is silent immediately
        master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(0, t);
        if (c.state === 'running') c.suspend().catch(() => {});
      }
      ui(supported ? 'off' : 'na');
    };
    const toggle = async () => {
      if (busy) return;
      if (on) { off(); return; }
      if (!init()) { ui('na'); shout('Sound is not available in this browser.'); return; }
      const attempt = ++requestId;
      busy = true; ui('busy');
      try { await c.resume(); } catch { /* the state check below decides */ }
      if (attempt !== requestId) return;
      busy = false;
      if (c && c.state === 'running') {
        on = true; master.gain.setValueAtTime(1, c.currentTime); ui('on'); mix(); beep(520, 90, 0.04);
      } else { ui('off'); shout('Sound could not start. The page works without it.'); }
    };
    const dispose = () => {
      requestId += 1; on = false; busy = false;
      if (c) { c.close().catch(() => {}); c = null; }
      ui(supported ? 'off' : 'na');
    };
    if (!supported) ui('na');
    return { toggle, mix, beep, off, dispose, get on() { return on; } };
  })();

  const setSig = (v) => {
    sig = v;
    root.style.setProperty('--s', v.toFixed(3));
    root.style.setProperty('--n', (1 - v).toFixed(3));
    const pct = Math.round(v * 100), txt = `${pct} percent, ${BANDS[Math.max(band, 0)].toLowerCase()}`;
    if (meter.getAttribute('aria-valuetext') !== txt) { meter.setAttribute('aria-valuenow', pct); meter.setAttribute('aria-valuetext', txt); }
    audio.mix();
  };

  const draw = (t) => {
    if (!cx) return; // Keep the controls usable even if Canvas 2D is unavailable.
    const w = wave.width, h = wave.height, mid = h / 2, wt = calm.matches ? 0 : (t / 60) | 0;
    cx.clearRect(0, 0, w, h);
    cx.lineWidth = 2.5; cx.lineJoin = 'round';
    cx.strokeStyle = band === 4 ? '#4de3ff' : sig > 0.05 ? '#7aa7ff' : '#54648f';
    cx.beginPath();
    for (let x = 0; x <= w; x += 4) {
      const y = mid + Math.sin(x / 52 + t / 260) * (0.12 + 0.62 * sig) * mid + (hash(x, wt) - 0.5) * (1 - sig) * 1.5 * mid;
      if (x) cx.lineTo(x, y); else cx.moveTo(x, y);
    }
    cx.stroke();
  };

  // Animation loop: ~30 fps while the visitor is tuning or the signal is easing, ~8 fps when idle,
  // none when locked and settled, hidden, offscreen, or reduced motion (then one redraw per change).
  const frame = (t) => {
    raf = 0;
    const easing = Math.abs(goal - sig) > 0.002;
    const active = easing || replayProgress !== null || t < activeUntil;
    if (active && t - lastDraw < 33) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(100, t - (last || t)); last = lastDraw = t;
    if (easing) setSig(sig + (goal - sig) * (1 - (1 - rate) ** (dt / 16.7)));
    else if (sig !== goal) setSig(goal);
    updateBand();
    if (replayProgress !== null) {
      replayProgress = Math.min(1, replayProgress + dt / REPLAY_DURATION);
      if (replayProgress >= 1) { replayProgress = null; paint(); }
    }
    draw(t);
    const k = (t / 120) | 0;
    if (k !== tick) { tick = k; paint(); }
    if (active) raf = requestAnimationFrame(frame);
    else if (band !== 4) idle = setTimeout(() => { idle = 0; raf = requestAnimationFrame(frame); }, 125);
  };
  const stop = () => { cancelAnimationFrame(raf); clearTimeout(idle); raf = idle = 0; };
  const run = () => {
    if (calm.matches) {
      const completedReplay = replayProgress !== null;
      stop();
      if (completedReplay) {
        replayProgress = null;
        activeUntil = 0;
      }
      setSig(goal); updateBand(); draw(0); paint();
      if (completedReplay && band === 4) setStatus('Transmission replay complete.');
      return;
    }
    if (idle) { clearTimeout(idle); idle = 0; }
    if (raf || document.hidden || !onscreen) return;
    last = 0; raf = requestAnimationFrame(frame);
  };
  const wake = (ms = 1500) => { activeUntil = Math.max(activeUntil, performance.now() + ms); run(); };

  // Everything that depends on the band is derived here from the frequency, so states cannot disagree:
  // locked is exactly f === 404.4, and the meter, badge, heading, replay button and status all follow it.
  const cancelReplay = () => {
    if (replayProgress === null) return false;
    // Fall back to live RF strength immediately; do not let a replay keep revealing
    // fragments after the receiver has moved off the exact carrier frequency.
    replayProgress = null;
    activeUntil = 0;
    // Do not force a final paint from the pre-retune signal value. The next
    // animation frame will render against the fading live RF strength instead.
    return true;
  };
  const applyBand = () => {
    const locked = band === 4;
    if (!locked) cancelReplay();
    stage.dataset.stage = band;
    stage.dataset.state = locked ? 'locked' : 'searching';
    badge.textContent = BANDS[band];
    h2.textContent = locked ? 'Transmission recovered' : 'Incoming transmission';
    replay.hidden = !locked;
    slog.hidden = !locked;
    if (!locked) slog.open = false;
    rate = locked ? 0.04 : 0.14;
    if (!started) return;
    setStatus(SAYS[band]);
    if (locked) { slog.hidden = false; audio.beep(660, 160); audio.beep(990, 320, 0.06, 0.14); }
  };
  const updateBand = () => {
    const nextBand = bandOf(f);
    if (nextBand !== band) { band = nextBand; applyBand(); setSig(sig); }
  };
  const syncUI = () => {
    const txt = (f / 10).toFixed(1);
    root.style.setProperty('--f', ((f - MIN) / (MAX - MIN)).toFixed(4));
    freqEl.textContent = lcd.textContent = txt;
    if (dial.value !== txt) dial.value = txt;       // slider and knob always follow f
    dial.setAttribute('aria-valuetext', `${txt} megahertz`);
    goal = strength(f);
    updateBand();
    wake();
  };
  // snap = magnetic detent for pointer drags only; keyboard and +/- steps stay exact.
  const setFreq = (v, snap = false) => {
    let n = Math.min(MAX, Math.max(MIN, Math.round(v)));
    if (snap && Math.abs(n - TARGET) <= SNAP) n = TARGET;
    if (n !== f || dial.value !== (n / 10).toFixed(1)) { f = n; syncUI(); }
  };

  // Antenna ping: tiered hints. 1 echo quality, 2 direction, 3 rough distance, 4 closer distance.
  const hintText = () => {
    const d = TARGET - f, ad = Math.abs(d), mhz = ad / 10, dir = d > 0 ? 'higher' : 'lower';
    if (ad === 0) return 'Ping returns a clean carrier. You are on the station.';
    const echo = ['only static', 'a faint echo', 'a fair echo', 'a strong echo'][ad >= RADIUS ? 0 : ad <= 25 ? 3 : ad <= 55 ? 2 : 1];
    if (hintLevel === 1) return `Ping 1: ${echo}.`;
    if (hintLevel === 2) return `Ping 2: ${echo}. The station lies toward a ${dir} frequency.`;
    if (hintLevel === 3) return `Ping 3: the station is ${mhz < 5 ? 'less than 5' : 'roughly ' + Math.round(mhz / 5) * 5} MHz ${dir}.`;
    return `Ping 4: the station is within ${Math.ceil(mhz)} MHz, ${dir}.`;
  };
  const syncPingCooldown = () => {
    if (pingTimer) { cancelTimer(pingTimer); pingTimer = 0; }
    const remaining = coolUntil - performance.now();
    if (remaining > 0) {
      pingBtn.setAttribute('aria-disabled', 'true');
      pingTimer = later(() => { pingTimer = 0; syncPingCooldown(); }, remaining);
    } else {
      coolUntil = 0;
      pingBtn.removeAttribute('aria-disabled');
    }
  };
  const ping = () => {
    const now = performance.now();
    if (now < coolUntil) { shout('The antenna is still recharging. Try again in a moment.'); return; }
    coolUntil = now + COOL;
    syncPingCooldown();
    stage.classList.remove('pinging'); void stage.offsetWidth; stage.classList.add('pinging');
    later(() => stage.classList.remove('pinging'), 1500);
    audio.beep(880, 120, 0.05);
    hintLevel = Math.min(hintLevel + 1, 4);
    shout(hintText());
  };

  // Full reset: back to the original experience without a refresh.
  const doReset = () => {
    // Stop the previous replay/idle schedule before scheduling only the fresh
    // signal transition back to the path-derived starting frequency.
    stop();
    activeUntil = 0;
    last = lastDraw = 0;
    clearTimers();
    stage.classList.remove('pinging'); pingBtn.removeAttribute('aria-disabled');
    hintLevel = 0; coolUntil = 0; replayProgress = null;
    audio.off();
    slog.open = false; slog.hidden = true;
    heard.replaceChildren(); frags.forEach((fr) => { fr.said = false; });
    f = begin; band = -1; started = false;
    setSig(0); syncUI(); started = true;
    shout(SAYS[0]);
  };

  // Wiring
  let dragging = false;
  dial.addEventListener('pointerdown', () => { dragging = true; });
  addEventListener('pointerup', () => { dragging = false; });
  addEventListener('pointercancel', () => { dragging = false; });
  dial.addEventListener('input', () => setFreq(Number(dial.value) * 10, dragging));
  document.querySelectorAll('.step').forEach((b) =>
    b.addEventListener('click', () => setFreq(f + Math.round(Number(b.dataset.d) * 10))));
  pingBtn.addEventListener('click', ping);
  // The antenna is decorative; the adjacent labelled Ping antenna button is the accessible control.
  soundBtn.addEventListener('click', audio.toggle);
  reset.addEventListener('click', doReset);
  replay.addEventListener('click', () => {
    if (band !== 4 || f !== TARGET) return;
    heard.replaceChildren(); frags.forEach((fr) => { fr.said = false; });
    replayProgress = 0;
    paint();
    wake(REPLAY_DURATION + 350);
    shout('Replaying the final transmission.');
  });
  // The receiver knob is a real control too: drag sideways to tune. Listeners exist only during a drag.
  knob.addEventListener('pointerdown', (e) => {
    knob.setPointerCapture(e.pointerId);
    const x0 = e.clientX, f0 = f;
    const move = (ev) => setFreq(f0 + Math.round((ev.clientX - x0) * 1.2), true);
    const end = () => {
      knob.removeEventListener('pointermove', move);
      knob.removeEventListener('pointerup', end);
      knob.removeEventListener('pointercancel', end);
    };
    knob.addEventListener('pointermove', move);
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
  });
  // Pointer parallax for mouse and pen only, never with reduced motion.
  if (!calm.matches) {
    let pending = 0, px = 0, py = 0;
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      px = (e.clientX / innerWidth) * 2 - 1; py = (e.clientY / innerHeight) * 2 - 1;
      if (!pending) pending = requestAnimationFrame(() => {
        pending = 0; root.style.setProperty('--px', px.toFixed(3)); root.style.setProperty('--py', py.toFixed(3));
      });
    }, { passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    root.classList.toggle('paused', document.hidden);
    if (document.hidden) { stop(); audio.off(); } else run();
  });
  addEventListener('pagehide', () => {
    stop(); clearTimers(); pingTimer = 0; shoutTimer = 0;
    pingBtn.removeAttribute('aria-disabled');
    audio.dispose();
  });
  addEventListener('pageshow', (e) => {
    if (e.persisted) {
      root.classList.remove('paused');
      syncPingCooldown();
      run();
    }
  });
  const onMotionPreferenceChange = (event) => {
    // Turning reduced motion on during the arrival screen completes it immediately.
    // Turning motion back on never restarts an intro the visitor has already passed.
    if (event.matches && finishIntroForMotion) finishIntroForMotion();
    run();
  };
  if (typeof calm.addEventListener === 'function') calm.addEventListener('change', onMotionPreferenceChange);
  else if (typeof calm.addListener === 'function') calm.addListener(onMotionPreferenceChange);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => { onscreen = e.isIntersecting; if (onscreen) run(); else stop(); }).observe(stage);
  }

  // Intro handoff: show a self-contained 404 arrival screen, then open it into
  // the receiver. This stays on the requested URL; it is not an external redirect.
  let finishIntroForMotion = null;
  const startIntro = () => {
    if (!root.classList.contains('intro-enabled') || root.classList.contains('intro-done')) return;
    const gate = $('#introGate'), skip = $('#skipIntro');
    if (!gate || !skip) { root.classList.add('intro-done'); return; }
    root.classList.add('intro-started');
    stage.inert = true;
    stage.setAttribute('aria-hidden', 'true');
    $('#introTx').textContent = txId;
    $('#introCopy').textContent = `The route ${short} has gone silent. Locating its last surviving signal…`;
    let done = false;
    const introTimers = [];
    const finish = (moveFocus = false) => {
      if (done) return;
      // If the intro is about to become visibility:hidden while it owns focus,
      // move focus into the revealed experience so keyboard users are not stranded.
      const focusWasInGate = gate.contains(document.activeElement);
      done = true;
      finishIntroForMotion = null;
      introTimers.forEach(cancelTimer);
      gate.classList.add('is-opening');
      root.classList.add('intro-done');
      gate.setAttribute('aria-hidden', 'true');
      stage.inert = false;
      stage.removeAttribute('aria-hidden');
      if (moveFocus || focusWasInGate) {
        try { stage.focus({ preventScroll: true }); }
        catch (_) { stage.focus(); }
      }
    };
    finishIntroForMotion = () => { finish(false); run(); };
    // Some embedded browsers update matches without reliably dispatching the
    // MediaQueryList event. Check briefly while the intro is active as a fallback.
    const watchMotionPreference = () => {
      if (done) return;
      if (calm.matches) { finish(false); return; }
      introTimers.push(later(watchMotionPreference, 120));
    };
    introTimers.push(later(watchMotionPreference, 120));
    skip.addEventListener('click', () => finish(true), { once: true });
    introTimers.push(later(() => {
      $('#introKicker').textContent = 'CARRIER DETECTED // 404.4 MHz';
      $('#introTitle').textContent = 'SIGNAL ACQUIRED';
      $('#introCopy').textContent = 'A surviving transmission has answered. Opening the station…';
    }, 620));
    introTimers.push(later(() => gate.classList.add('is-opening'), 1120));
    introTimers.push(later(() => finish(false), 1900));
  };

  $('#tx').textContent = txId;
  if (known) { $('#path').textContent = shown; $('#origin').textContent = shown; }
  syncUI();
  setSig(sig); // Initialize the accessible meter text even before the first animation frame.
  started = true;
  startIntro();
})();
