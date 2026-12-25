/* ==========================================================================
   GRANTH GUPTA — "HOLDING THE SUN" + UNPACKED KIT_BAG ENGINE
   - Exact object-cover projection math for Head / Sun / Backpack hotspots
   - Canvas solar flare aura, embers, electric arcs & beam blast + screen-shake
   - Dual-trigger (scroll + click) zoom-into-backpack unzip transition
   - Bag flat-lay interactive guitar strings + 7 bespoke 3D opening/closing items
   - Custom dashed identifier cursor with live coordinates & lock-on states
   ========================================================================== */

(() => {
  'use strict';

  const isTouch = window.matchMedia('(hover: none), (pointer: coarse)').matches;
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Normalized coords measured from assets/hero-pixel-sun.png (1277 x 800)
  const HERO_NAT_W = 1277;
  const HERO_NAT_H = 800;
  const OBJ_POS_X = 0.5;
  const OBJ_POS_Y = 0.5;

  const HOTSPOTS_NORM = {
    sun: { nx: 0.502, ny: 0.326, wFrac: 0.088, hFrac: 0.14 },
    head: { nx: 0.358, ny: 0.278, wFrac: 0.105, hFrac: 0.165 },
    bag: { nx: 0.276, ny: 0.435, wFrac: 0.075, hFrac: 0.20 },
  };

  // DOM References
  const htmlEl = document.documentElement;
  const bodyEl = document.body;

  const heroStage = document.getElementById('hero-stage');
  const heroMediaWrap = document.getElementById('hero-media-wrap');
  const heroSceneBox = document.getElementById('hero-scene-box');
  const heroPhoto = document.getElementById('hero-photo');
  const heroSunBloom = document.getElementById('hero-sun-bloom');
  const heroSkyFlash = document.getElementById('hero-sky-flash');
  const heroVignette = document.getElementById('hero-vignette');
  const bagFocusReticle = document.getElementById('bag-focus-reticle');
  const sunCanvas = document.getElementById('sun-canvas');
  const sCtx = sunCanvas.getContext('2d', { alpha: true });
  const beamFlash = document.getElementById('beam-flash');

  const hsHead = document.getElementById('hs-head');
  const hsSun = document.getElementById('hs-sun');
  const hsBag = document.getElementById('hs-bag');
  const hsBagPulse = document.getElementById('hs-bag-pulse');
  const chargeReadout = document.getElementById('charge-readout');
  const digestBarWrap = document.getElementById('digest-bar-wrap');
  const digestLabel = document.getElementById('digest-label');
  const digestFill = document.getElementById('digest-fill');
  const scrollHintEl = document.getElementById('scroll-hint');

  const zipperVeil = document.getElementById('zipper-veil');
  const zipTop = zipperVeil.querySelector('.zip-top');
  const zipBottom = zipperVeil.querySelector('.zip-bottom');
  const zipTeeth = document.getElementById('zip-teeth');

  const bagStage = document.getElementById('bag-stage');
  const bagCanvas = document.getElementById('bag-canvas');
  const bCtx = bagCanvas.getContext('2d', { alpha: true });

  const openBagBtn = document.getElementById('open-bag-btn');
  const packBagBtn = document.getElementById('pack-bag-btn');
  const soundBtns = [document.getElementById('sound-toggle'), document.getElementById('bag-sound-toggle')];
  const soundStates = [document.getElementById('sound-state'), document.getElementById('bag-sound-state')];
  const invertBtns = [document.getElementById('invert-toggle'), document.getElementById('bag-invert-toggle')];
  const toastEl = document.getElementById('status-toast');

  const cursorEl = document.getElementById('custom-cursor');
  const cursorLabelEl = document.getElementById('cursor-label');
  const cursorCoordsEl = document.getElementById('cursor-coords');

  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let isDark = false;

  try {
    if (localStorage.getItem('gg-theme') === 'dark') {
      isDark = true;
      htmlEl.setAttribute('data-theme', 'dark');
      invertBtns.forEach((b) => b.setAttribute('aria-pressed', 'true'));
    }
  } catch { /* ignore */ }

  // State
  const mouse = { x: vw * 0.5, y: vh * 0.5, prevX: vw * 0.5, prevY: vh * 0.5, vx: 0, vy: 0, active: false, down: false };
  const cursorLerp = { x: vw * 0.5, y: vh * 0.5 };
  let cursorLockLabel = null;

  // Multi-layer Depth Parallax & Atmosphere State
  const parallax = { x: 0, y: 0 };
  let breathScale = 1;
  let sunProximity = 0; // 0..1 cursor closeness to sun
  let pineShudder = 0;  // decays on energy blast
  let mistFlash = 0;    // brightens valley mist on blast shockwave
  let lastWindTime = 0;
  let isTabHidden = false;
  let mainRafId = null;

  const skyStars = [];
  const mistBands = [];
  const windStreaks = [];
  const dustParticles = [];
  const cursorTrail = [];
  const skySonarRings = [];

  // Paced 300vh Scroll Transition State (0..1)
  // 0.00–0.35: Digest & Charge (hero locked at 1x)
  // 0.35–0.75: Zoom to Bag
  // 0.75–1.00: Unzip & Spill into flat-lay
  let bagTarget = 0;
  let bagProgress = 0;
  let digestCharge = 0;
  let bagUnpacked = false;
  let autoScrollRaf = null;
  let activeArtifact = null;
  let isTransitioningArtifact = false;

  // Sun Energy Charge & Beam State
  let sunHover = false;
  let sunCharge = 0; // 0..1
  let shakeAmp = 0;
  const sunEmbers = [];
  const sunBeams = [];
  const sunShockwaves = [];
  let sunPoint = { x: vw * 0.87, y: vh * 0.35 };
  let bagPoint = { x: vw * 0.34, y: vh * 0.44 };

  // Bag Canvas Guitar Strings & Ripples
  const STRING_DEFS = [
    { name: 'E', freq: 82.41, width: 1.1 },
    { name: 'A', freq: 110.0, width: 1.0 },
    { name: 'D', freq: 146.83, width: 0.9 },
    { name: 'G', freq: 196.0, width: 0.8 },
    { name: 'B', freq: 246.94, width: 0.7 },
    { name: 'e', freq: 329.63, width: 0.6 },
  ];
  let strings = [];
  const bagRipples = [];

  // ==========================================================================
  // WEB AUDIO ENGINE (Default MUTED — bass-whoosh beam, plucks, clicks)
  // ==========================================================================
  let soundEnabled = false;
  let audioCtx = null;

  function ensureAudio() {
    if (!soundEnabled) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTick(freq = 640, dur = 0.04, vol = 0.036) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  function playPluck(freq, intensity = 0.6) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const filter = ac.createBiquadFilter();
    const g = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(2800, freq * 7.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, freq * 1.3), now + 1.0);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.12, 0.04 + intensity * 0.07), now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    osc.connect(filter);
    filter.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 1.25);
  }

  function playBeamBlast() {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;

    // Deeper sub-bass thump impact
    const sub = ac.createOscillator();
    const subG = ac.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.linearRampToValueAtTime(0.24, now + 0.014);
    subG.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    sub.connect(subG);
    subG.connect(ac.destination);
    sub.start(now);
    sub.stop(now + 0.65);

    // Sawtooth energy whoosh sweep
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.72);

    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1350, now);
    filter.frequency.exponentialRampToValueAtTime(130, now + 0.74);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.15, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.76);

    osc.connect(filter);
    filter.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.78);
  }

  // Ambient Mountain Wind + Warm Synth Drone (pure Web Audio API)
  let ambientNodes = null;
  function setupAmbientAudio() {
    const ac = ensureAudio();
    if (!ac || ambientNodes) return ambientNodes;

    // 2s looping soft noise buffer for mountain breeze
    const bufLen = ac.sampleRate * 2;
    const buf = ac.createBuffer(1, bufLen, ac.sampleRate);
    const data = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.03 * white) / 1.03; // warm pink-ish breeze
      lastOut = data[i];
      data[i] *= 2.8;
    }
    const windSrc = ac.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;

    const windFilter = ac.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 1.6;

    const windLfo = ac.createOscillator();
    const windLfoGain = ac.createGain();
    windLfo.frequency.value = 0.11;
    windLfoGain.gain.value = 180;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windFilter.frequency);

    const windGain = ac.createGain();
    windGain.gain.value = 0.0001;

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ac.destination);

    // Subtle warm fifth synth drone (A2 + E3)
    const drone1 = ac.createOscillator();
    const drone2 = ac.createOscillator();
    const droneFilter = ac.createBiquadFilter();
    const droneGain = ac.createGain();

    drone1.type = 'sine';
    drone1.frequency.value = 110.0;
    drone2.type = 'triangle';
    drone2.frequency.value = 164.81;

    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 280;
    droneGain.gain.value = 0.0001;

    drone1.connect(droneFilter);
    drone2.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(ac.destination);

    windSrc.start();
    windLfo.start();
    drone1.start();
    drone2.start();

    ambientNodes = { ac, windGain, droneGain };
    return ambientNodes;
  }

  function updateAmbientMix(active) {
    if (!active && !ambientNodes) return;
    const nodes = active ? setupAmbientAudio() : ambientNodes;
    if (!nodes) return;
    const now = nodes.ac.currentTime;
    const shouldPlay = active && !isTabHidden;
    nodes.windGain.gain.cancelScheduledValues(now);
    nodes.droneGain.gain.cancelScheduledValues(now);
    nodes.windGain.gain.linearRampToValueAtTime(shouldPlay ? 0.048 : 0.0001, now + 0.55);
    nodes.droneGain.gain.linearRampToValueAtTime(shouldPlay ? 0.022 : 0.0001, now + 0.65);
  }

  function setSoundState(next) {
    soundEnabled = next;
    soundStates.forEach((s) => { s.textContent = soundEnabled ? 'ON' : 'OFF'; });
    soundBtns.forEach((b) => { b.setAttribute('aria-pressed', String(soundEnabled)); });
    if (soundEnabled) {
      ensureAudio();
      playTick(880, 0.04, 0.04);
      updateAmbientMix(true);
    } else {
      updateAmbientMix(false);
    }
  }

  soundBtns.forEach((b) => {
    b.addEventListener('click', () => {
      setSoundState(!soundEnabled);
      showToast(soundEnabled ? 'SOUND // ENABLED' : 'SOUND // MUTED');
    });
  });

  invertBtns.forEach((b) => {
    b.addEventListener('click', () => {
      isDark = !isDark;
      const theme = isDark ? 'dark' : 'light';
      htmlEl.setAttribute('data-theme', theme);
      invertBtns.forEach((btn) => btn.setAttribute('aria-pressed', String(isDark)));
      try { localStorage.setItem('gg-theme', theme); } catch { /* ignore */ }
      if (soundEnabled) playTick(isDark ? 380 : 620, 0.04, 0.036);
    });
  });

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
  }

  // ==========================================================================
  // RESPONSIVE IMAGE-BOX FRAMING (cover on wide screens, contain on narrow/portrait)
  // Hotspots live inside .hero-scene-box in native % so they NEVER drift!
  // ==========================================================================
  function getSceneMetrics() {
    const aspect = vw / Math.max(1, vh);
    const natAspect = HERO_NAT_W / HERO_NAT_H; // 1.596
    // Use full-bleed cover on desktop/wide (18% 65% keeps entire figure on left, head + sneakers visible!)
    // Switch cleanly to contain on tablets/narrow laptops/mobile so 100% of the pose stays visible!
    const useCover = aspect >= 1.38;
    const scale = useCover
      ? Math.max(vw / HERO_NAT_W, vh / HERO_NAT_H)
      : Math.min(vw / HERO_NAT_W, vh / HERO_NAT_H);

    // Slight gentle overscale in cover mode only for seamless parallax bleed
    const drawW = HERO_NAT_W * scale;
    const drawH = HERO_NAT_H * scale;
    const posX = useCover ? 0.18 : 0.5;
    const posY = useCover ? 0.65 : 0.48;
    const offX = (vw - drawW) * posX;
    const offY = (vh - drawH) * posY;
    return { useCover, scale, drawW, drawH, offX, offY };
  }

  function layoutHotspots() {
    const m = getSceneMetrics();
    heroSceneBox.style.left = `${m.offX.toFixed(1)}px`;
    heroSceneBox.style.top = `${m.offY.toFixed(1)}px`;
    heroSceneBox.style.width = `${m.drawW.toFixed(1)}px`;
    heroSceneBox.style.height = `${m.drawH.toFixed(1)}px`;

    // Track exact resting viewport coords of Sun & Backpack for canvas FX and pan-to-center zoom
    sunPoint = {
      x: m.offX + HOTSPOTS_NORM.sun.nx * m.drawW,
      y: m.offY + HOTSPOTS_NORM.sun.ny * m.drawH,
    };
    bagPoint = {
      x: m.offX + HOTSPOTS_NORM.bag.nx * m.drawW,
      y: m.offY + HOTSPOTS_NORM.bag.ny * m.drawH,
    };
    heroMediaWrap.style.transformOrigin = '0 0';
  }

  function initAtmosphere() {
    // Twinkling pixel stars scattered across upper-right blue sky
    skyStars.length = 0;
    const starCount = vw < 760 ? 18 : 34;
    for (let i = 0; i < starCount; i++) {
      skyStars.push({
        x: vw * (0.42 + Math.random() * 0.56),
        y: vh * (0.04 + Math.random() * 0.34),
        size: Math.random() < 0.3 ? 3 : 2,
        phase: Math.random() * Math.PI * 2,
        speed: 0.9 + Math.random() * 1.9,
      });
    }

    // Layered rolling pixel mist bands nestled between blue mountains and green pines
    mistBands.length = 0;
    const bands = [
      { yFrac: 0.53, h: 36, speed: 0.22, alpha: 0.085, blocks: 9 },
      { yFrac: 0.61, h: 48, speed: 0.36, alpha: 0.11, blocks: 12 },
      { yFrac: 0.69, h: 32, speed: 0.17, alpha: 0.075, blocks: 8 },
    ];
    for (const b of bands) {
      const puffs = [];
      for (let i = 0; i < b.blocks; i++) {
        puffs.push({
          x: (vw / b.blocks) * i + Math.random() * 60,
          w: 95 + Math.random() * 130,
          h: b.h * (0.65 + Math.random() * 0.6),
          dy: (Math.random() - 0.5) * 14,
        });
      }
      mistBands.push({ ...b, puffs });
    }

    // Multi-depth floating dust / pollen specks pushed by cursor velocity
    dustParticles.length = 0;
    const dustCount = vw < 760 ? 22 : 42;
    for (let i = 0; i < dustCount; i++) {
      const depth = 0.35 + Math.random() * 0.95;
      dustParticles.push({
        x: Math.random() * vw,
        y: Math.random() * vh,
        vx: (0.18 + Math.random() * 0.35) * depth,
        vy: (-0.08 + Math.random() * 0.22) * depth,
        size: depth > 0.95 ? 4 : depth > 0.62 ? 3 : 2,
        depth,
        alpha: 0.18 + depth * 0.3,
        warm: Math.random() < 0.42,
      });
    }
  }

  function initCanvases() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    for (const [c, context] of [[sunCanvas, sCtx], [bagCanvas, bCtx]]) {
      c.width = Math.round(vw * dpr);
      c.height = Math.round(vh * dpr);
      c.style.width = `${vw}px`;
      c.style.height = `${vh}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    layoutHotspots();
    initAtmosphere();

    const bandTop = vh * 0.34;
    const bandH = vh * 0.32;
    strings = STRING_DEFS.map((d, i) => ({
      ...d,
      index: i,
      y: bandTop + (bandH / 5) * i,
      amp: 0,
      phase: 0,
      freqVel: 0.38 + i * 0.045,
      pluckX: vw * 0.5,
      flash: 0,
      lastPluck: 0,
    }));
  }

  // ==========================================================================
  // SUN ENERGY FX: AMBIENT GLOW, SPARK ARCS & KAMEHAMEHA BEAM BLAST
  // ==========================================================================
  function spawnEmber(burst = false) {
    const angle = burst ? (Math.random() - 0.5) * Math.PI * 1.4 : Math.random() * Math.PI * 2;
    const spd = burst ? 3.5 + Math.random() * 8.5 : 0.4 + Math.random() * 1.25;
    sunEmbers.push({
      x: sunPoint.x + (Math.random() - 0.5) * 18,
      y: sunPoint.y + (Math.random() - 0.5) * 18,
      vx: burst ? Math.cos(angle) * spd + 2.5 : Math.cos(angle) * spd * 0.6,
      vy: burst ? Math.sin(angle) * spd : -0.55 - Math.random() * 0.85,
      life: 1,
      decay: burst ? 0.022 + Math.random() * 0.018 : 0.012 + Math.random() * 0.012,
      size: burst ? 1.8 + Math.random() * 3 : 1.1 + Math.random() * 1.8,
    });
  }

  function fireSolarBeam() {
    sunBeams.push({ life: 1.0, width: 22 + sunCharge * 34 });
    sunShockwaves.push({ r: 16, alpha: 1, speed: 18, width: 3.5 });
    sunShockwaves.push({ r: 6, alpha: 0.85, speed: 11, width: 2 });
    shakeAmp = prefersReduced ? 0 : 12;
    pineShudder = prefersReduced ? 0 : 1.0;
    mistFlash = 1.0;

    // Scatter embers horizontally across the viewport!
    for (let i = 0; i < 42; i++) spawnEmber(true);

    beamFlash.classList.remove('is-firing');
    void beamFlash.offsetWidth;
    beamFlash.classList.add('is-firing');

    if (heroSkyFlash) {
      heroSkyFlash.classList.remove('is-firing');
      void heroSkyFlash.offsetWidth;
      heroSkyFlash.classList.add('is-firing');
    }

    if (soundEnabled) playBeamBlast();
  }

  function drawSparkArc(x1, y1, x2, y2, jitter = 12, alpha = 0.8) {
    const segs = 7;
    sCtx.save();
    sCtx.beginPath();
    sCtx.moveTo(x1, y1);
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const mx = x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter;
      const my = y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter;
      sCtx.lineTo(mx, my);
    }
    sCtx.lineTo(x2, y2);
    sCtx.strokeStyle = `rgba(255, 224, 150, ${alpha})`;
    sCtx.lineWidth = 1.6;
    sCtx.shadowColor = '#FF3B00';
    sCtx.shadowBlur = 10;
    sCtx.stroke();
    sCtx.restore();
  }

  function renderSunCanvas(now) {
    sCtx.clearRect(0, 0, vw, vh);
    if (bagProgress > 0.62) return;

    const effectiveCharge = Math.min(1, Math.max(sunCharge, digestCharge * 0.65));
    const targetCharge = sunHover ? 1 : digestCharge * 0.62;
    sunCharge += (targetCharge - sunCharge) * (sunHover ? 0.08 : 0.07);
    chargeReadout.textContent = sunCharge > 0.9 ? 'CHARGE 100%' : effectiveCharge > 0.08 ? `CHARGE ${Math.round(effectiveCharge * 100)}%` : 'IDLE';

    const t = now * 0.001;
    const pulse = 0.5 + 0.5 * Math.sin(t * (2.2 + sunCharge * 5.5));
    const sx = sunPoint.x + parallax.x;
    const sy = sunPoint.y + parallax.y;

    // Cursor proximity warmth across the entire sky & mountain horizon
    const curDist = mouse.active ? Math.hypot(mouse.x - sx, mouse.y - sy) : 600;
    const targetProx = Math.max(0, Math.min(1, 1 - curDist / (Math.min(vw, vh) * 0.62)));
    sunProximity += (targetProx - sunProximity) * 0.06;

    if (heroSunBloom) {
      const bloomOp = 0.48 + pulse * 0.14 + sunProximity * 0.28 + sunCharge * 0.26 + mistFlash * 0.3;
      heroSunBloom.style.opacity = Math.min(1, bloomOp).toFixed(3);
    }
    if (heroPhoto) {
      const warmSepia = (sunProximity * 0.12 + sunCharge * 0.08 + mistFlash * 0.12).toFixed(3);
      const zoomDim = Math.max(0, Math.min(1, (bagProgress - 0.35) / 0.35)) * 0.28;
      const bright = Math.max(0.68, 1 + sunProximity * 0.05 + mistFlash * 0.09 - zoomDim).toFixed(3);
      const darkBase = isDark ? 'grayscale(0.85) contrast(1.22) ' : '';
      heroPhoto.style.filter = `${darkBase}sepia(${warmSepia}) saturate(${(1 + sunProximity * 0.16).toFixed(2)}) brightness(${bright})`;
    }

    // 1. Far-sky twinkling pixel stars (slow ~4px parallax plane)
    sCtx.save();
    const farX = parallax.x * 0.38;
    const farY = parallax.y * 0.38;
    for (let i = 0; i < skyStars.length; i++) {
      const st = skyStars[i];
      const tw = 0.22 + 0.78 * (0.5 + 0.5 * Math.sin(t * st.speed + st.phase));
      sCtx.fillStyle = `rgba(255, 250, 232, ${(tw * (0.35 + (1 - sunProximity) * 0.28)).toFixed(3)})`;
      sCtx.fillRect(Math.round(st.x + farX), Math.round(st.y + farY), st.size, st.size);
    }

    // 2. Rolling pixel mist / low clouds between blue ridges and green pine trees
    mistFlash *= 0.94;
    const pineDx = pineShudder > 0.02 ? Math.sin(t * 58) * pineShudder * 5 : 0;
    pineShudder *= 0.9;
    const mistX = parallax.x * 0.72 + pineDx * 0.45;
    for (const band of mistBands) {
      const by = band.yFrac * vh + parallax.y * 0.45;
      const col = mistFlash > 0.08
        ? `rgba(255, 210, 155, ${(band.alpha + mistFlash * 0.16).toFixed(3)})`
        : `rgba(232, 240, 250, ${band.alpha.toFixed(3)})`;
      sCtx.fillStyle = col;
      for (const puff of band.puffs) {
        if (!prefersReduced) {
          puff.x += band.speed;
          if (puff.x - puff.w > vw + 60) puff.x = -puff.w;
        }
        // Crisp stepped pixel-fog block silhouette
        const px = Math.round(puff.x + mistX);
        const py = Math.round(by + puff.dy);
        sCtx.fillRect(px, py, Math.round(puff.w), Math.round(puff.h * 0.45));
        sCtx.fillRect(px + 18, py - 8, Math.round(puff.w * 0.65), 10);
      }
    }

    // 3. Occasional diagonal pixel wind streaks sweeping across grassy slope & treetops
    if (!prefersReduced && now - lastWindTime > 2600 + Math.random() * 2400) {
      lastWindTime = now;
      windStreaks.push({
        x: -120,
        y: vh * (0.48 + Math.random() * 0.36),
        len: 75 + Math.random() * 110,
        vx: 9 + Math.random() * 7,
        vy: 1.8 + Math.random() * 1.4,
        alpha: 0.22 + Math.random() * 0.16,
      });
    }
    for (let i = windStreaks.length - 1; i >= 0; i--) {
      const w = windStreaks[i];
      w.x += w.vx;
      w.y += w.vy;
      w.alpha *= 0.986;
      if (w.x > vw + 160 || w.alpha < 0.02) { windStreaks.splice(i, 1); continue; }
      sCtx.strokeStyle = `rgba(243, 246, 255, ${w.alpha.toFixed(3)})`;
      sCtx.lineWidth = 1.5;
      sCtx.beginPath();
      sCtx.moveTo(Math.round(w.x), Math.round(w.y));
      sCtx.lineTo(Math.round(w.x + w.len), Math.round(w.y + w.len * 0.16));
      sCtx.stroke();
    }

    // 4. Floating foreground dust / pollen specks pushed gently by cursor velocity
    for (let i = 0; i < dustParticles.length; i++) {
      const p = dustParticles[i];
      if (!prefersReduced) {
        p.x += p.vx + (pineDx * 0.18 * p.depth);
        p.y += p.vy;
        if (mouse.active && !isTouch) {
          const dx = p.x - mouse.x;
          const dy = p.y - mouse.y;
          const d = Math.hypot(dx, dy);
          if (d < 95 && d > 1) {
            const push = (1 - d / 95) * p.depth * 1.6;
            p.x += (dx / d) * push + mouse.vx * 0.06 * p.depth;
            p.y += (dy / d) * push + mouse.vy * 0.06 * p.depth;
          }
        }
        if (p.x > vw + 12) p.x = -12;
        if (p.x < -12) p.x = vw + 12;
        if (p.y > vh + 12) p.y = -12;
        if (p.y < -12) p.y = vh + 12;
      }
      sCtx.fillStyle = p.warm
        ? `rgba(255, 198, 128, ${p.alpha.toFixed(3)})`
        : `rgba(240, 246, 255, ${(p.alpha * 0.85).toFixed(3)})`;
      sCtx.fillRect(Math.round(p.x + parallax.x * (p.depth * 0.65)), Math.round(p.y + parallax.y * (p.depth * 0.65)), p.size, p.size);
    }

    // 5. Fast cursor pixel-dither trail fading softly against sky
    for (let i = cursorTrail.length - 1; i >= 0; i--) {
      const tr = cursorTrail[i];
      tr.life -= 0.048;
      if (tr.life <= 0) { cursorTrail.splice(i, 1); continue; }
      const s = tr.size;
      sCtx.fillStyle = tr.warm
        ? `rgba(255, 120, 42, ${(tr.life * 0.55).toFixed(3)})`
        : `rgba(243, 242, 238, ${(tr.life * 0.45).toFixed(3)})`;
      sCtx.fillRect(Math.round(tr.x), Math.round(tr.y), s, s);
    }

    // 6. Clickable sky sonar/pixel rings with live altitude/wind readout
    for (let i = skySonarRings.length - 1; i >= 0; i--) {
      const sr = skySonarRings[i];
      sr.r += 2.8;
      sr.life -= 0.016;
      if (sr.life <= 0) { skySonarRings.splice(i, 1); continue; }
      sCtx.strokeStyle = `rgba(243, 242, 238, ${(sr.life * 0.72).toFixed(3)})`;
      sCtx.lineWidth = 1.2;
      sCtx.setLineDash([4, 5]);
      sCtx.beginPath();
      sCtx.arc(sr.x, sr.y, sr.r, 0, Math.PI * 2);
      sCtx.stroke();
      sCtx.setLineDash([]);
      sCtx.fillStyle = `rgba(255, 212, 160, ${(sr.life * 0.92).toFixed(3)})`;
      sCtx.font = '600 8.5px "JetBrains Mono", monospace';
      sCtx.fillText(sr.label, Math.round(sr.x + 12), Math.round(sr.y - 8));
    }

    // Subtle heat-haze scanline shimmer tight around the glowing sun
    if (!prefersReduced) {
      for (let h = -22; h <= 22; h += 6) {
        const waveX = Math.sin(t * 7 + h * 0.35) * (4 + sunCharge * 5);
        sCtx.fillStyle = `rgba(255, 210, 140, ${(0.08 + sunCharge * 0.1).toFixed(3)})`;
        sCtx.fillRect(Math.round(sx - 34 + waveX), Math.round(sy + h), 68, 1.5);
      }
    }
    sCtx.restore();

    // Soft radial lens-flare glow + heat ripple
    const baseR = 46 + pulse * 14 + sunCharge * 38;
    const grad = sCtx.createRadialGradient(sx, sy, 2, sx, sy, baseR * 1.9);
    grad.addColorStop(0, `rgba(255, 240, 200, ${0.42 + sunCharge * 0.42})`);
    grad.addColorStop(0.28, `rgba(255, 110, 20, ${0.3 + sunCharge * 0.34})`);
    grad.addColorStop(0.62, `rgba(255, 59, 0, ${0.12 + sunCharge * 0.16})`);
    grad.addColorStop(1, 'rgba(255, 59, 0, 0)');

    sCtx.save();
    sCtx.globalCompositeOperation = 'screen';
    sCtx.fillStyle = grad;
    sCtx.beginPath();
    sCtx.arc(sx, sy, baseR * 1.9, 0, Math.PI * 2);
    sCtx.fill();

    // Subtle concentric flare & targeting lock rings
    sCtx.strokeStyle = `rgba(255, 190, 120, ${0.24 + pulse * 0.18 + sunCharge * 0.36})`;
    sCtx.lineWidth = 1;
    sCtx.beginPath();
    sCtx.arc(sx, sy, 28 + pulse * 12 + sunCharge * 12, 0, Math.PI * 2);
    sCtx.stroke();

    if (sunCharge > 0.06) {
      // Concentric pixel/crosshair targeting rings lock onto the sun
      sCtx.setLineDash([5, 7]);
      sCtx.strokeStyle = `rgba(255, 59, 0, ${sunCharge * 0.88})`;
      sCtx.lineWidth = 1.5;
      sCtx.beginPath();
      sCtx.arc(sx, sy, 48 + (1 - sunCharge) * 28, t * 1.8, t * 1.8 + Math.PI * 2);
      sCtx.stroke();
      sCtx.setLineDash([]);

      // Square crosshair lock brackets framing the solar core
      const br = 24 + (1 - sunCharge) * 14;
      const tick = 8;
      sCtx.strokeStyle = `rgba(255, 232, 160, ${sunCharge * 0.92})`;
      sCtx.lineWidth = 1.4;
      sCtx.beginPath();
      sCtx.moveTo(sx - br, sy - br + tick); sCtx.lineTo(sx - br, sy - br); sCtx.lineTo(sx - br + tick, sy - br);
      sCtx.moveTo(sx + br - tick, sy - br); sCtx.lineTo(sx + br, sy - br); sCtx.lineTo(sx + br, sy - br + tick);
      sCtx.moveTo(sx - br, sy + br - tick); sCtx.lineTo(sx - br, sy + br); sCtx.lineTo(sx - br + tick, sy + br);
      sCtx.moveTo(sx + br - tick, sy + br); sCtx.lineTo(sx + br, sy + br); sCtx.lineTo(sx + br, sy + br - tick);
      sCtx.stroke();

      // Pixel crosshair arms
      const arm = 16 + sunCharge * 10;
      sCtx.strokeStyle = `rgba(255, 59, 0, ${sunCharge * 0.72})`;
      sCtx.beginPath();
      sCtx.moveTo(sx - arm - 10, sy); sCtx.lineTo(sx - 10, sy);
      sCtx.moveTo(sx + 10, sy); sCtx.lineTo(sx + arm + 10, sy);
      sCtx.moveTo(sx, sy - arm - 10); sCtx.lineTo(sx, sy - 10);
      sCtx.moveTo(sx, sy + 10); sCtx.lineTo(sx, sy + arm + 10);
      sCtx.stroke();

      // Crackling electric/anime spark arcs jumping between cupped hands
      if (Math.random() < 0.45 + sunCharge * 0.4) {
        const ang1 = -0.7 + Math.random() * 0.7;
        const ang2 = 0.7 + Math.random() * 0.7;
        const rHand = 34 + sunCharge * 14;
        drawSparkArc(
          sx - Math.cos(ang1) * rHand, sy - Math.sin(ang1) * rHand,
          sx - Math.cos(ang2) * rHand * 0.75, sy + Math.sin(ang2) * rHand,
          14, 0.5 + sunCharge * 0.45
        );
      }
      if (Math.random() < 0.3 + sunCharge * 0.35) {
        const a = Math.random() * Math.PI * 2;
        drawSparkArc(sx, sy, sx + Math.cos(a) * (40 + sunCharge * 22), sy + Math.sin(a) * (40 + sunCharge * 22), 10, 0.65);
      }
    }

    // Active Kamehameha energy beams shooting outward to the right edge!
    for (let i = sunBeams.length - 1; i >= 0; i--) {
      const b = sunBeams[i];
      b.life -= 0.03;
      if (b.life <= 0) { sunBeams.splice(i, 1); continue; }
      const bw = b.width * (0.45 + b.life * 0.9);
      const beamGrad = sCtx.createLinearGradient(sx, sy - bw, sx, sy + bw);
      beamGrad.addColorStop(0, 'rgba(255, 59, 0, 0)');
      beamGrad.addColorStop(0.28, `rgba(255, 59, 0, ${b.life * 0.85})`);
      beamGrad.addColorStop(0.5, `rgba(255, 248, 210, ${b.life})`);
      beamGrad.addColorStop(0.72, `rgba(255, 59, 0, ${b.life * 0.85})`);
      beamGrad.addColorStop(1, 'rgba(255, 59, 0, 0)');

      sCtx.fillStyle = beamGrad;
      sCtx.fillRect(sx - 12, sy - bw, vw - sx + 40, bw * 2);

      // Core hot white lance
      sCtx.fillStyle = `rgba(255, 255, 240, ${b.life * 0.95})`;
      sCtx.fillRect(sx, sy - bw * 0.22, vw - sx + 40, bw * 0.44);

      // Originating blast flare sphere
      sCtx.fillStyle = `rgba(255, 235, 190, ${b.life * 0.9})`;
      sCtx.beginPath();
      sCtx.arc(sx, sy, bw * 0.95, 0, Math.PI * 2);
      sCtx.fill();
    }

    // Expanding shockwave rings
    for (let i = sunShockwaves.length - 1; i >= 0; i--) {
      const sw = sunShockwaves[i];
      sw.r += sw.speed;
      sw.alpha *= 0.935;
      if (sw.alpha < 0.02) { sunShockwaves.splice(i, 1); continue; }
      sCtx.strokeStyle = `rgba(255, 160, 75, ${sw.alpha})`;
      sCtx.lineWidth = sw.width * sw.alpha;
      sCtx.beginPath();
      sCtx.arc(sx, sy, sw.r, 0, Math.PI * 2);
      sCtx.stroke();
    }

    // Ambient rising pixel-square embers (matches pixel-art mountains!)
    if (!prefersReduced && Math.random() < (sunHover ? 0.48 : 0.18)) spawnEmber(false);
    for (let i = sunEmbers.length - 1; i >= 0; i--) {
      const e = sunEmbers[i];
      e.x += e.vx;
      e.y += e.vy;
      e.life -= e.decay;
      if (e.life <= 0) { sunEmbers.splice(i, 1); continue; }
      const pxSize = Math.max(2, Math.round(e.size * 2.1 * (0.5 + e.life * 0.7)));
      // Alternate hot cream, amber, and international orange squares
      if (e.life > 0.72) sCtx.fillStyle = `rgba(255, 240, 185, ${e.life * 0.92})`;
      else if (e.life > 0.38) sCtx.fillStyle = `rgba(255, 140, 32, ${e.life * 0.88})`;
      else sCtx.fillStyle = `rgba(255, 59, 0, ${e.life * 0.82})`;
      sCtx.fillRect(Math.round(e.x - pxSize * 0.5), Math.round(e.y - pxSize * 0.5), pxSize, pxSize);
    }

    sCtx.restore();
  }

  // ==========================================================================
  // UNPACKED BAG BACKGROUND CANVAS (Faint Dot Grid + 6 Guitar Strings + Squash T)
  // ==========================================================================
  function renderBagCanvas() {
    if (bagProgress < 0.15) return;
    bCtx.clearRect(0, 0, vw, vh);
    const inkRGB = isDark ? '243, 242, 238' : '17, 17, 17';

    // Subtle matte halftone dot grid
    bCtx.fillStyle = `rgba(${inkRGB}, ${isDark ? 0.14 : 0.12})`;
    const step = vw < 760 ? 32 : 36;
    for (let y = step * 0.5; y < vh; y += step) {
      for (let x = step * 0.5; x < vw; x += step) {
        bCtx.beginPath();
        bCtx.arc(x, y, 0.9, 0, Math.PI * 2);
        bCtx.fill();
      }
    }

    // Subtle architectural squash "T" court markings
    bCtx.save();
    bCtx.strokeStyle = `rgba(${inkRGB}, 0.08)`;
    bCtx.lineWidth = 1;
    const shortY = vh * 0.72;
    bCtx.strokeRect(24.5, 24.5, vw - 49, vh - 49);
    bCtx.beginPath();
    bCtx.moveTo(24, Math.round(shortY) + 0.5);
    bCtx.lineTo(vw - 24, Math.round(shortY) + 0.5);
    bCtx.moveTo(Math.round(vw * 0.5) + 0.5, Math.round(shortY) + 0.5);
    bCtx.lineTo(Math.round(vw * 0.5) + 0.5, vh - 24);
    bCtx.stroke();
    bCtx.strokeStyle = 'rgba(255, 59, 0, 0.28)';
    bCtx.beginPath();
    bCtx.moveTo(vw * 0.5 - 16, Math.round(shortY) + 0.5);
    bCtx.lineTo(vw * 0.5 + 16, Math.round(shortY) + 0.5);
    bCtx.stroke();
    bCtx.restore();

    // 6 interactive pluckable guitar strings
    for (const s of strings) {
      if (s.amp > 0.04) { s.phase += s.freqVel; s.amp *= 0.962; }
      else s.amp = 0;
      if (s.flash > 0.01) s.flash *= 0.93;
      else s.flash = 0;

      bCtx.save();
      bCtx.lineWidth = s.width;
      bCtx.strokeStyle = s.flash > 0.05 ? `rgba(255, 59, 0, ${0.14 + s.flash * 0.55})` : `rgba(${inkRGB}, 0.075)`;
      bCtx.beginPath();
      if (s.amp === 0) {
        bCtx.moveTo(0, Math.round(s.y) + 0.5);
        bCtx.lineTo(vw, Math.round(s.y) + 0.5);
      } else {
        for (let x = 0; x <= vw; x += 20) {
          const d = Math.abs(x - s.pluckX) / Math.max(vw * 0.6, 300);
          const py = s.y + Math.sin(s.phase + x * 0.009) * s.amp * Math.exp(-d * d * 2.2) * Math.sin((x / vw) * Math.PI);
          if (x === 0) bCtx.moveTo(x, py);
          else bCtx.lineTo(x, py);
        }
      }
      bCtx.stroke();
      bCtx.restore();
    }

    // Expanding orange ripples on bag flat-lay
    for (let i = bagRipples.length - 1; i >= 0; i--) {
      const rp = bagRipples[i];
      rp.r += rp.speed;
      rp.alpha *= 0.955;
      if (rp.alpha < 0.02) { bagRipples.splice(i, 1); continue; }
      bCtx.save();
      bCtx.strokeStyle = `rgba(255, 59, 0, ${rp.alpha})`;
      bCtx.lineWidth = 1.6;
      bCtx.beginPath();
      bCtx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      bCtx.stroke();
      bCtx.restore();
    }
  }

  function pluckString(s, x, intensity = 0.7, allowSound = true) {
    const now = performance.now();
    if (now - s.lastPluck < 90) return;
    s.lastPluck = now;
    s.pluckX = x;
    s.amp = Math.max(s.amp, 5 + intensity * 12);
    s.flash = Math.min(1, s.flash + 0.7);
    if (allowSound && soundEnabled) playPluck(s.freq, intensity);
  }

  // ==========================================================================
  // PACED 3-PHASE SCROLL TRANSITION (300vh TRACK)
  //   0%  – 35%: Digest & Charge (hero locked in place)
  //   35% – 75%: Zoom straight toward grey backpack
  //   75% – 100%: Unzip seam & spill contents onto matte paper flat-lay
  // ==========================================================================
  function getMaxScroll() {
    return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }

  function readNativeScrollProgress() {
    if (activeArtifact) return bagTarget;
    return Math.max(0, Math.min(1, window.scrollY / getMaxScroll()));
  }

  function applyBagProgressVisuals() {
    const p = bagProgress;
    // Screen-shake during sun beam blast decays smoothly
    const sx = shakeAmp > 0.2 ? (Math.random() - 0.5) * shakeAmp : 0;
    const sy = shakeAmp > 0.2 ? (Math.random() - 0.5) * shakeAmp : 0;
    shakeAmp *= 0.85;

    // PHASE 1: 0% – 35% ("Digest")
    digestCharge = Math.max(0, Math.min(1, p / 0.35));
    const digestPct = Math.round(digestCharge * 100);
    digestFill.style.width = `${digestPct}%`;
    digestLabel.textContent = p < 0.35
      ? `DIGESTING... ${String(digestPct).padStart(2, '0')}%`
      : p < 0.7
        ? 'FOCUSING // KIT_BAG'
        : p < 0.84
          ? 'KIT_BAG // LOCKED'
          : 'UNZIPPING...';
    digestBarWrap.style.opacity = p < 0.86 ? '1' : Math.max(0, (1 - p) / 0.14).toFixed(2);
    if (scrollHintEl) {
      scrollHintEl.textContent = p < 0.32 ? 'SCROLL ↓ TO DIGEST' : p < 0.68 ? 'FOCUSING ON BAG...' : p < 0.84 ? 'SCROLL ↓ TO UNPACK' : 'UNPACKING...';
    }

    // Intensify backpack dotted reticle pulse as viewer digests
    hsBagPulse.style.borderColor = digestCharge > 0.25
      ? `rgba(255, 59, 0, ${(0.45 + digestCharge * 0.55).toFixed(2)})`
      : '';
    hsBagPulse.style.animationDuration = `${(2.3 - digestCharge * 1.1).toFixed(2)}s`;

    // Idle ultra-slow Ken Burns breathing zoom (12s cycle) + smooth mouse parallax
    const normX = vw > 0 && mouse.active ? (mouse.x / vw - 0.5) * 2 : 0;
    const normY = vh > 0 && mouse.active ? (mouse.y / vh - 0.5) * 2 : 0;
    const targetPx = prefersReduced ? 0 : -normX * 10;
    const targetPy = prefersReduced ? 0 : -normY * 6;
    parallax.x += (targetPx - parallax.x) * 0.06;
    parallax.y += (targetPy - parallax.y) * 0.06;

    const breathTarget = prefersReduced ? 1 : 1 + 0.012 * (1 - Math.cos(performance.now() * 0.00052));
    breathScale += (breathTarget - breathScale) * 0.08;

    // PHASE 2: 35% – 70% ("Zoom & Focus on Bag") — PAN + ZOOM so the grey backpack lands DEAD CENTER!
    const zoomRaw = Math.max(0, Math.min(1, (p - 0.35) / 0.35));
    const zoomEase = zoomRaw < 0.5
      ? 2 * zoomRaw * zoomRaw
      : 1 - Math.pow(-2 * zoomRaw + 2, 2) / 2;

    const targetBagScale = vw < 760 ? 3.2 : 2.65;
    const zoom = (1 - zoomEase) * breathScale + zoomEase * targetBagScale;
    const pScaleFade = Math.max(0, 1 - zoomEase);

    // Transform-origin is (0,0): exact formula puts bagPoint*(zoom) + translate == viewport center!
    const focusTx = (vw * 0.5 - bagPoint.x * zoom) * zoomEase;
    const focusTy = (vh * 0.5 - bagPoint.y * zoom) * zoomEase;
    const breathTx = vw * 0.5 * (1 - breathScale) * (1 - zoomEase);
    const breathTy = vh * 0.5 * (1 - breathScale) * (1 - zoomEase);
    const tx = focusTx + breathTx + sx + parallax.x * pScaleFade;
    const ty = focusTy + breathTy + sy + parallax.y * pScaleFade;

    heroMediaWrap.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${zoom.toFixed(4)})`;
    // Keep the centered bag crisp and sharp (no blur!)
    heroMediaWrap.style.filter = '';

    // Dim outer pixel mountains smoothly while spotlighting the centered bag
    const edgeDark = zoomEase * 0.44;
    heroVignette.style.background =
      `radial-gradient(circle at ${(bagPoint.x).toFixed(0)}px ${(bagPoint.y).toFixed(0)}px, transparent ${Math.max(14, 48 - zoomEase * 24)}%, rgba(8, 9, 12, ${(0.38 + edgeDark).toFixed(2)}) 100%)`;

    // Fade regular corner chrome/hotspots during zoom, then lock crisp centered Bag Focus Reticle (70–84%)!
    const chromeFade = p < 0.4 ? 1 : Math.max(0, 1 - (p - 0.4) / 0.22);
    document.querySelectorAll('.hero-chrome:not(.digest-bar-wrap), .hotspot-layer').forEach((el) => {
      el.style.opacity = chromeFade.toFixed(3);
    });
    const showBagSpotlight = p >= 0.68 && p <= 0.86;
    if (bagFocusReticle) {
      bagFocusReticle.classList.toggle('is-shown', showBagSpotlight);
    }

    // PHASE 3: 80% – 100% ("Clearly Visible Bag -> Unzip & Spill")
    if (p > 0.78 && p < 0.97) {
      zipperVeil.style.opacity = '1';
      if (p < 0.87) {
        const t = (p - 0.78) / 0.09;
        zipTop.style.transform = `translateY(${(-100 + t * 100).toFixed(2)}%)`;
        zipBottom.style.transform = `translateY(${(100 - t * 100).toFixed(2)}%)`;
        zipTeeth.style.opacity = Math.min(1, t * 1.4).toFixed(2);
      } else {
        const t = (p - 0.87) / 0.1;
        zipTop.style.transform = `translateY(${(-t * 100).toFixed(2)}%)`;
        zipBottom.style.transform = `translateY(${(t * 100).toFixed(2)}%)`;
        zipTeeth.style.opacity = Math.max(0, 1 - t * 1.6).toFixed(2);
      }
    } else {
      zipperVeil.style.opacity = '0';
    }

    // Cross-fade into clean matte paper flat-lay & spill items outward
    const bagAlpha = Math.max(0, Math.min(1, (p - 0.82) / 0.14));
    bagStage.style.opacity = bagAlpha.toFixed(3);
    const showBag = p > 0.8;
    bagStage.classList.toggle('is-visible', showBag);
    bagStage.setAttribute('aria-hidden', String(!showBag));
    heroStage.classList.toggle('is-hidden', p > 0.84);
    bodyEl.classList.toggle('in-bag', p > 0.84);

    const shouldUnpack = p > 0.88;
    if (shouldUnpack !== bagUnpacked) {
      bagUnpacked = shouldUnpack;
      bagStage.classList.toggle('is-unpacked', shouldUnpack);
      if (shouldUnpack && soundEnabled) playTick(740, 0.04, 0.032);
    }
  }

  function animateScrollTo(targetY, duration = 950) {
    if (autoScrollRaf) cancelAnimationFrame(autoScrollRaf);
    if (prefersReduced) {
      window.scrollTo(0, targetY);
      return;
    }
    const startY = window.scrollY;
    const delta = targetY - startY;
    const t0 = performance.now();

    function step(now) {
      const raw = Math.min(1, (now - t0) / duration);
      // Smooth easeInOutCubic through digest -> zoom -> unzip
      const ease = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
      window.scrollTo(0, startY + delta * ease);
      if (raw < 1) autoScrollRaf = requestAnimationFrame(step);
      else autoScrollRaf = null;
    }
    autoScrollRaf = requestAnimationFrame(step);
  }

  function openBag() {
    if (soundEnabled) playTick(620, 0.045, 0.036);
    animateScrollTo(getMaxScroll(), 1150);
  }

  function packBag() {
    if (activeArtifact) {
      closeActiveArtifact(() => animateScrollTo(0, 950));
      return;
    }
    if (soundEnabled) playTick(380, 0.045, 0.036);
    animateScrollTo(0, 950);
  }

  openBagBtn.addEventListener('click', openBag);
  hsBag.addEventListener('click', openBag);
  if (bagFocusReticle) bagFocusReticle.addEventListener('click', openBag);
  packBagBtn.addEventListener('click', packBag);

  // Manual scroll cancels any in-progress auto-scroll cleanly
  window.addEventListener('wheel', () => {
    if (autoScrollRaf && !activeArtifact) {
      cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = null;
    }
  }, { passive: true });
  window.addEventListener('touchstart', () => {
    if (autoScrollRaf && !activeArtifact) {
      cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = null;
    }
  }, { passive: true });
  window.addEventListener('scroll', () => {
    if (!activeArtifact) bagTarget = readNativeScrollProgress();
  }, { passive: true });

  // ==========================================================================
  // HOTSPOT INTERACTIONS (Sun, Head, Backpack)
  // ==========================================================================
  hsSun.addEventListener('pointerenter', () => {
    sunHover = true;
    cursorLockLabel = 'SOLAR_CORE // CLICK TO FIRE';
    if (soundEnabled) playTick(920, 0.035, 0.026);
  });
  hsSun.addEventListener('pointerleave', () => {
    sunHover = false;
    cursorLockLabel = null;
  });
  hsSun.addEventListener('click', () => {
    sunCharge = 1;
    fireSolarBeam();
  });

  hsHead.addEventListener('pointerenter', () => {
    cursorLockLabel = 'ID_VERIFIED // OWNER';
    if (soundEnabled) playTick(760, 0.03, 0.024);
  });
  hsHead.addEventListener('pointerleave', () => { cursorLockLabel = null; });
  hsHead.addEventListener('click', () => {
    hsHead.classList.toggle('is-tap-active');
  });

  hsBag.addEventListener('pointerenter', () => {
    cursorLockLabel = 'KIT_BAG // OPEN';
    if (soundEnabled) playTick(680, 0.03, 0.026);
  });
  hsBag.addEventListener('pointerleave', () => { cursorLockLabel = null; });

  document.querySelectorAll('.interactive-target').forEach((el) => {
    el.addEventListener('pointerenter', () => { cursorLockLabel = el.dataset.cursor || 'LOCK'; });
    el.addEventListener('pointerleave', () => { cursorLockLabel = null; });
  });

  // ==========================================================================
  // PART 4: BESPOKE 3D OPENING / REVERSE-CLOSING BAG OBJECTS
  // ==========================================================================
  const overlayEl = document.getElementById('artifact-overlay');
  const backdropEl = document.getElementById('artifact-backdrop');
  const closeBtn = document.getElementById('artifact-close');
  const units = {
    mac: document.getElementById('unit-mac'),
    ipod: document.getElementById('unit-ipod'),
    medal: document.getElementById('unit-medal'),
    paper: document.getElementById('unit-paper'),
    lanyard: document.getElementById('unit-lanyard'),
  };
  let artifactTimers = [];

  function scheduleTimer(fn, ms) {
    const id = setTimeout(fn, prefersReduced ? Math.min(ms, 70) : ms);
    artifactTimers.push(id);
  }
  function clearArtifactTimers() {
    while (artifactTimers.length) clearTimeout(artifactTimers.pop());
  }
  function setPulled(name, pulled) {
    const el = document.querySelector(`.desk-obj[data-artifact="${name}"]`);
    if (el) el.classList.toggle('is-pulled', pulled);
  }

  // MacBook projects linking to github.com/Granth2
  const MAC_PROJECTS = {
    civicsync: {
      title: 'CivicSync_AP_2026',
      stack: 'PYTHON // FASTAPI // POSTGRESQL // JS',
      desc: 'Civic issue reporting and triage pipeline built for public infrastructure workflows.',
      meta: 'REPO // github.com/Granth2',
      url: 'https://github.com/Granth2',
    },
    de: {
      title: 'DE_Project_2026',
      stack: 'PYTHON 3 // SQL // POSTGRESQL // ETL',
      desc: 'Data engineering pipeline with automated validation checks and normalized analytics warehousing.',
      meta: 'REPO // github.com/Granth2',
      url: 'https://github.com/Granth2',
    },
    harness: {
      title: 'ai_harness',
      stack: 'PYTHON 3 // TOOL EVALS // STRUCTURED IO',
      desc: 'Evaluation harness for testing LLM agent tool calls, retries, and regression diffs.',
      meta: 'REPO // github.com/Granth2',
      url: 'https://github.com/Granth2',
    },
    nsdark: {
      title: 'Newton School Dark Mode',
      stack: 'CHROME EXT // MANIFEST V3 // CSS',
      desc: 'Custom high-contrast dark theme extension crafted for cleaner late-night study sessions.',
      meta: 'EXT // github.com/Granth2',
      url: 'https://github.com/Granth2',
    },
    retrocrt: {
      title: 'Retro CRT Extension',
      stack: 'CHROME EXT // JS // SCANLINES',
      desc: 'Playful browser overlay adding tactile vintage CRT scanlines and phosphor warmth to pages.',
      meta: 'EXT // github.com/Granth2',
      url: 'https://github.com/Granth2',
    },
  };

  const miTitle = document.getElementById('mi-title');
  const miStack = document.getElementById('mi-stack');
  const miDesc = document.getElementById('mi-desc');
  const miMeta = document.getElementById('mi-meta');
  const miLink = document.getElementById('mi-link');

  document.querySelectorAll('.mac-file').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mac-file').forEach((b) => b.classList.remove('is-selected'));
      btn.classList.add('is-selected');
      const d = MAC_PROJECTS[btn.dataset.proj];
      if (d) {
        miTitle.textContent = d.title;
        miStack.textContent = d.stack;
        miDesc.textContent = d.desc;
        miMeta.textContent = d.meta;
        miLink.href = d.url;
      }
      if (soundEnabled) playTick(760, 0.025, 0.028);
    });
  });

  // iPod Classic interactive click-wheel
  const IPOD_TRACKS = [
    { title: 'Drop-D Riff Sketch', dur: '00:42', tag: 'GUITAR CLIP', notes: [146.83, 196.0, 220.0, 293.66] },
    { title: 'Midnight Blues Lick', dur: '01:08', tag: 'CLEAN TONE', notes: [164.81, 196.0, 246.94, 329.63] },
    { title: 'Garage Loop #04', dur: '01:24', tag: 'OVERDRIVE', notes: [110.0, 146.83, 164.81, 220.0] },
    { title: 'Open-E Warmup', dur: '00:55', tag: 'ACOUSTIC', notes: [82.41, 123.47, 164.81, 246.94] },
    { title: 'Round-01 Walkout', dur: '02:04', tag: 'PLAYLIST', notes: [110.0, 130.81, 164.81, 220.0] },
  ];
  let ipodIdx = 0;
  let ipodPlaying = false;
  let ipodTimer = null;
  let ipodPct = 34;

  const ipodTracksEl = document.getElementById('ipod-tracks');
  const ipodNpTitle = document.getElementById('ipod-np-title');
  const ipodNpMeta = document.getElementById('ipod-np-meta');
  const ipodPlayInd = document.getElementById('ipod-play-indicator');
  const ipodProgressEl = document.getElementById('ipod-progress');

  function renderIpod() {
    ipodTracksEl.innerHTML = '';
    IPOD_TRACKS.forEach((t, i) => {
      const li = document.createElement('li');
      li.className = `ipod-track-row${i === ipodIdx ? ' is-current' : ''}`;
      li.innerHTML = `<span>${String(i + 1).padStart(2, '0')} ${t.title}</span><span>${i === ipodIdx ? '▸' : t.dur}</span>`;
      li.addEventListener('click', () => { ipodIdx = i; ipodPct = 8; renderIpod(); });
      ipodTracksEl.appendChild(li);
    });
    const cur = IPOD_TRACKS[ipodIdx];
    ipodNpTitle.textContent = cur.title;
    ipodNpMeta.textContent = `${cur.dur} // ${cur.tag}`;
    ipodPlayInd.textContent = ipodPlaying ? '▸' : '▮▮';
    ipodProgressEl.style.width = `${ipodPct}%`;
  }
  function stepIpod(delta) {
    ipodIdx = (ipodIdx + delta + IPOD_TRACKS.length) % IPOD_TRACKS.length;
    ipodPct = 8;
    renderIpod();
    if (soundEnabled) playTick(delta > 0 ? 1050 : 880, 0.02, 0.024);
  }
  function stopIpod() {
    ipodPlaying = false;
    clearInterval(ipodTimer);
    ipodTimer = null;
    renderIpod();
  }
  function toggleIpodPlay() {
    ipodPlaying = !ipodPlaying;
    if (ipodPlaying) {
      let step = 0;
      clearInterval(ipodTimer);
      ipodTimer = setInterval(() => {
        const cur = IPOD_TRACKS[ipodIdx];
        ipodPct = (ipodPct + 3) % 100;
        ipodProgressEl.style.width = `${ipodPct}%`;
        if (soundEnabled) playPluck(cur.notes[step % cur.notes.length], 0.42);
        const s = strings[step % strings.length];
        if (s) pluckString(s, vw * 0.45 + step * 30, 0.28, false);
        step++;
      }, 420);
    } else stopIpod();
    renderIpod();
  }
  document.getElementById('wheel-prev').addEventListener('click', () => stepIpod(-1));
  document.getElementById('wheel-prev-top').addEventListener('click', () => stepIpod(-1));
  document.getElementById('wheel-next').addEventListener('click', () => stepIpod(1));
  document.getElementById('wheel-play').addEventListener('click', toggleIpodPlay);
  document.getElementById('wheel-center').addEventListener('click', toggleIpodPlay);
  document.getElementById('ipod-wheel').addEventListener('wheel', (e) => {
    e.preventDefault();
    e.stopPropagation();
    stepIpod(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  renderIpod();

  // Medal & Lanyard Flip Controls + Copy Email
  const medalCoin = document.getElementById('medal-coin');
  document.getElementById('medal-flip-btn').addEventListener('click', () => {
    medalCoin.classList.toggle('is-flipped');
    if (soundEnabled) playTick(660, 0.04, 0.032);
  });

  const badgeFlipper = document.getElementById('badge-flipper');
  document.getElementById('lanyard-flip-btn').addEventListener('click', () => {
    badgeFlipper.classList.toggle('is-flipped');
    if (soundEnabled) playTick(720, 0.035, 0.03);
  });

  const copyBtn = document.getElementById('copy-email-btn');
  const copyStatus = document.getElementById('copy-email-status');
  copyBtn.addEventListener('click', () => {
    const email = copyBtn.dataset.email;
    const done = () => {
      copyStatus.textContent = '[COPIED ✓]';
      showToast(`COPIED // ${email}`);
      if (soundEnabled) playTick(980, 0.04, 0.032);
      setTimeout(() => { copyStatus.textContent = '[COPY]'; }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(email).then(done).catch(done);
    } else done();
  });

  function openArtifact(name) {
    if (!units[name] || isTransitioningArtifact) return;
    clearArtifactTimers();
    isTransitioningArtifact = true;
    activeArtifact = name;
    const unit = units[name];

    setPulled(name, true);
    bodyEl.classList.add('is-modal-open');
    overlayEl.dataset.open = name;
    overlayEl.setAttribute('aria-hidden', 'false');
    overlayEl.classList.remove('is-closing');
    overlayEl.classList.add('is-active');

    Object.values(units).forEach((u) => u.classList.remove('is-mounted', 'is-open', 'is-closing', 'is-booting', 'is-ready', 'is-lit', 'is-unfolded'));
    medalCoin.classList.remove('is-flipped');
    badgeFlipper.classList.remove('is-flipped');

    unit.classList.add('is-mounted');
    void unit.offsetWidth;
    unit.classList.add('is-open');
    if (soundEnabled) playTick(520, 0.04, 0.034);

    if (name === 'mac') {
      scheduleTimer(() => unit.classList.add('is-booting'), 540);
      scheduleTimer(() => { unit.classList.add('is-ready'); isTransitioningArtifact = false; }, 1320);
    } else if (name === 'ipod') {
      scheduleTimer(() => { unit.classList.add('is-lit'); isTransitioningArtifact = false; }, 340);
    } else if (name === 'medal') {
      scheduleTimer(() => { medalCoin.classList.add('is-flipped'); isTransitioningArtifact = false; }, 760);
    } else if (name === 'paper') {
      scheduleTimer(() => { unit.classList.add('is-unfolded'); isTransitioningArtifact = false; }, 210);
    } else if (name === 'lanyard') {
      scheduleTimer(() => { badgeFlipper.classList.add('is-flipped'); isTransitioningArtifact = false; }, 480);
    }
  }

  function closeActiveArtifact(onDone) {
    if (!activeArtifact) { if (onDone) onDone(); return; }
    clearArtifactTimers();
    const name = activeArtifact;
    const unit = units[name];
    isTransitioningArtifact = true;

    if (name === 'ipod') stopIpod();
    medalCoin.classList.remove('is-flipped');
    badgeFlipper.classList.remove('is-flipped');
    unit.classList.remove('is-ready', 'is-booting', 'is-unfolded', 'is-open');
    overlayEl.classList.add('is-closing');
    unit.classList.add('is-closing');
    if (soundEnabled) playTick(360, 0.04, 0.03);

    const dur = name === 'paper' ? 660 : name === 'mac' ? 520 : 460;
    scheduleTimer(() => {
      overlayEl.classList.remove('is-active', 'is-closing');
      overlayEl.removeAttribute('data-open');
      overlayEl.setAttribute('aria-hidden', 'true');
      unit.classList.remove('is-mounted', 'is-closing');
      setPulled(name, false);
      bodyEl.classList.remove('is-modal-open');
      activeArtifact = null;
      isTransitioningArtifact = false;
      if (onDone) onDone();
    }, dur);
  }

  document.querySelectorAll('.desk-obj[data-artifact]').forEach((btn) => {
    btn.addEventListener('click', () => openArtifact(btn.dataset.artifact));
  });
  closeBtn.addEventListener('click', () => closeActiveArtifact());
  backdropEl.addEventListener('click', () => closeActiveArtifact());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (activeArtifact) closeActiveArtifact();
      else if (bagProgress > 0.6) packBag();
    }
  });

  // 5. Orange Guitar Pick — Spin 360°, Strum Chord, Toggle SOUND
  const pickBtn = document.getElementById('guitar-pick');
  pickBtn.addEventListener('click', () => {
    const r = pickBtn.getBoundingClientRect();
    const px = r.left + r.width * 0.5;
    const py = r.top + r.height * 0.5;

    pickBtn.classList.remove('is-twirling');
    void pickBtn.offsetWidth;
    pickBtn.classList.add('is-twirling');
    setTimeout(() => pickBtn.classList.remove('is-twirling'), 580);

    setSoundState(!soundEnabled);
    bagRipples.push({ x: px, y: py, r: 10, alpha: 0.9, speed: 10 });

    const chord = [110.0, 146.83, 196.0, 246.94, 329.63, 392.0];
    strings.forEach((s, i) => {
      setTimeout(() => {
        pluckString(s, px + i * 24, 0.72, false);
        if (soundEnabled) playPluck(chord[i], 0.58);
      }, i * 38);
    });
    showToast(soundEnabled ? 'SOUND [ON] // STRUMMED' : 'SOUND [OFF] // MUTED');
  });

  // 6. Squash Ball — Wall Bounce Rally
  const squashBtn = document.getElementById('squash-ball');
  const squashSphere = document.getElementById('squash-sphere');
  let rallyActive = false;

  function launchRally() {
    if (rallyActive || prefersReduced) return;
    rallyActive = true;
    const o = squashSphere.getBoundingClientRect();
    const ox = o.left + o.width * 0.5;
    const oy = o.top + o.height * 0.5;
    const topWall = { x: Math.min(vw - 80, ox + vw * 0.24), y: 28 };
    const rightWall = { x: vw - 28, y: Math.max(120, oy - vh * 0.36) };
    const zero = { x: 0, y: 0 };

    const segs = [
      { from: zero, to: { x: topWall.x - ox, y: topWall.y - oy }, dur: 280, hit: 'h' },
      { from: { x: topWall.x - ox, y: topWall.y - oy }, to: { x: rightWall.x - ox, y: rightWall.y - oy }, dur: 270, hit: 'v' },
      { from: { x: rightWall.x - ox, y: rightWall.y - oy }, to: zero, dur: 410, hit: 'h' },
    ];
    let idx = 0;
    let t0 = performance.now();

    function step(now) {
      const seg = segs[idx];
      const raw = Math.min(1, (now - t0) / seg.dur);
      const t = idx === 2 ? raw * raw * (3 - 2 * raw) : raw;
      const x = seg.from.x + (seg.to.x - seg.from.x) * t;
      const y = seg.from.y + (seg.to.y - seg.from.y) * t - (idx === 2 ? Math.sin(raw * Math.PI) * 32 : 0);
      const sx = raw > 0.9 ? (seg.hit === 'h' ? 1.38 : 0.68) : 1.1;
      const sy = raw > 0.9 ? (seg.hit === 'h' ? 0.68 : 1.38) : 0.92;
      squashSphere.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${sx}, ${sy})`;

      if (raw >= 1) {
        bagRipples.push({ x: ox + seg.to.x, y: oy + seg.to.y, r: 6, alpha: 0.78, speed: 6 });
        if (soundEnabled) playTick(idx === 2 ? 280 : 480, 0.03, 0.034);
        idx++;
        if (idx < segs.length) { t0 = now; requestAnimationFrame(step); }
        else {
          squashSphere.style.transition = 'transform 0.24s cubic-bezier(0.22, 1.35, 0.36, 1)';
          squashSphere.style.transform = 'translate3d(0, 0, 0) scale(1, 1)';
          setTimeout(() => { squashSphere.style.transition = ''; rallyActive = false; }, 260);
        }
      } else requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  squashBtn.addEventListener('click', launchRally);

  // ==========================================================================
  // POINTER & MAIN ANIMATION LOOP
  // ==========================================================================
  window.addEventListener('resize', initCanvases);

  window.addEventListener('pointermove', (e) => {
    mouse.vx = e.clientX - mouse.prevX;
    mouse.vy = e.clientY - mouse.prevY;
    mouse.prevX = e.clientX;
    mouse.prevY = e.clientY;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.active = true;

    // Leave subtle pixel-dither trail when moving swiftly over the hero sky
    const moveSpd = Math.hypot(mouse.vx, mouse.vy);
    if (!bagUnpacked && !activeArtifact && !isTouch && !prefersReduced && moveSpd > 9) {
      cursorTrail.push({
        x: mouse.x + (Math.random() - 0.5) * 14,
        y: mouse.y + (Math.random() - 0.5) * 14,
        size: moveSpd > 24 ? 4 : 3,
        life: 1.0,
        warm: sunProximity > 0.38,
      });
      if (cursorTrail.length > 32) cursorTrail.shift();
    }

    // Pluck background guitar strings when inside unpacked flat-lay
    if (bagUnpacked && !activeArtifact && !isTouch && Math.abs(mouse.vy) > 0.5) {
      const spd = Math.min(1, Math.abs(mouse.vy) / 36);
      for (const s of strings) {
        if ((mouse.y - mouse.vy < s.y && mouse.y >= s.y) || (mouse.y - mouse.vy > s.y && mouse.y <= s.y)) {
          pluckString(s, mouse.x, 0.35 + spd * 0.65, true);
        }
      }
    }
  });
  document.addEventListener('pointerleave', () => { mouse.active = false; });
  window.addEventListener('pointerdown', (e) => {
    mouse.down = true;
    // Clicking anywhere on the open mountain sky spawns a sonar/pixel ring + altitude readout
    if (bagProgress < 0.38 && !activeArtifact && !e.target.closest('button, a, .hotspot')) {
      const alt = Math.round(1680 - (e.clientY / Math.max(1, vh)) * 720);
      const dirs = ['NW', 'NNW', 'N', 'W', 'WNW'];
      const dir = dirs[Math.floor((e.clientX / Math.max(1, vw)) * dirs.length) % dirs.length];
      skySonarRings.push({
        x: e.clientX,
        y: e.clientY,
        r: 6,
        life: 1.0,
        label: `ALT: ${alt}M // WIND: ${dir}`,
      });
      if (soundEnabled) playTick(740, 0.032, 0.025);
    }
  });
  window.addEventListener('pointerup', () => { mouse.down = false; });

  function updateCursor() {
    if (isTouch || !cursorEl) return;
    cursorLerp.x += (mouse.x - cursorLerp.x) * 0.22;
    cursorLerp.y += (mouse.y - cursorLerp.y) * 0.22;
    cursorEl.style.transform = `translate3d(${cursorLerp.x.toFixed(1)}px, ${cursorLerp.y.toFixed(1)}px, 0)`;

    const cx = String(Math.max(0, Math.round(mouse.x))).padStart(4, '0');
    const cy = String(Math.max(0, Math.round(mouse.y))).padStart(4, '0');
    cursorCoordsEl.textContent = `X:${cx} Y:${cy}`;

    cursorEl.classList.toggle('is-visible', mouse.active);
    cursorEl.classList.toggle('is-down', mouse.down);
    cursorEl.classList.toggle('is-lock', Boolean(cursorLockLabel));
    cursorLabelEl.textContent = cursorLockLabel || (bagUnpacked ? 'BAG_SCAN' : 'ID_SCAN');
  }

  function tick(now) {
    if (isTabHidden) {
      mainRafId = null;
      return;
    }
    if (!activeArtifact) {
      bagTarget = readNativeScrollProgress();
    }
    bagProgress += (bagTarget - bagProgress) * (prefersReduced ? 0.35 : 0.11);
    if (Math.abs(bagTarget - bagProgress) < 0.001) bagProgress = bagTarget;

    // Gentle decay of cursor velocity between frames
    mouse.vx *= 0.82;
    mouse.vy *= 0.82;

    applyBagProgressVisuals();
    renderSunCanvas(now);
    renderBagCanvas();
    updateCursor();
    mainRafId = requestAnimationFrame(tick);
  }

  // Pause RAF & duck ambient audio cleanly when tab is hidden
  document.addEventListener('visibilitychange', () => {
    isTabHidden = document.hidden;
    updateAmbientMix(soundEnabled);
    if (!isTabHidden && !mainRafId) {
      mainRafId = requestAnimationFrame(tick);
    }
  });

  window.scrollTo(0, 0);
  initCanvases();
  mainRafId = requestAnimationFrame(tick);
})();
