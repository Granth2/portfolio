/* ==========================================================================
   PROTECT THE MAC — Infinite Rise-Up Arcade Mini-Game
   Launched by clicking the Squash Ball inside the unpacked KIT_BAG.
   - Custom fixed-timestep physics with sub-stepped swept ball impulses
   - 6 escalating wave patterns (Venetian Blinds, Funnel Wedge, Side Spikes,
     Pinball Drop, Rotating Crossbars, Hybrid Chaos Lv 5+)
   - Crisp Web Audio rubbery thwacks + game-over shatter (syncs SOUND toggle)
   - Persistent HIGH SCORE via localStorage ('gg-protect-mac-best')
   ========================================================================== */

(() => {
  'use strict';

  const BEST_KEY = 'gg-protect-mac-best';
  const isTouch = window.matchMedia('(hover: none), (pointer: coarse)').matches;

  const overlay = document.getElementById('game-overlay');
  const canvas = document.getElementById('game-canvas');
  if (!overlay || !canvas) return;
  const ctx = canvas.getContext('2d');

  const scoreEl = document.getElementById('game-score');
  const levelEl = document.getElementById('game-level');
  const bestEl = document.getElementById('game-best');
  const waveTagEl = document.getElementById('game-wave-tag');
  const exitBtn = document.getElementById('game-exit-btn');
  const soundBtn = document.getElementById('game-sound-btn');
  const soundStateEl = document.getElementById('game-sound-state');

  const overPanel = document.getElementById('game-over-panel');
  const overTitle = document.getElementById('go-title');
  const overStats = document.getElementById('go-stats');
  const overBestBadge = document.getElementById('go-best-badge');
  const retryBtn = document.getElementById('game-retry-btn');
  const backBtn = document.getElementById('game-back-btn');

  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let isOpen = false;
  let isOver = false;
  let rafId = null;
  let lastTime = 0;
  let accTime = 0;
  const FIXED_DT = 1 / 60;

  let score = 0;
  let level = 1;
  let bestScore = 0;
  let scrollDist = 0;
  let baseSpeed = 128;
  let nextWaveY = 0;
  let waveCount = 0;
  let currentWaveName = 'READY';
  let hitStopFrames = 0;
  let shakeAmp = 0;
  let glitchFlash = 0;
  let warningAlpha = 0;
  let newBestFlag = false;

  try {
    bestScore = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0;
  } catch { bestScore = 0; }

  // Entities
  const mac = { x: 0, y: 0, w: 60, h: 42, bobPhase: 0 };
  const ball = { x: 0, y: 0, px: 0, py: 0, tx: 0, ty: 0, vx: 0, vy: 0, r: 17, active: false, trail: [] };
  let obstacles = [];
  let sparks = [];

  // Shared audio hook synced with main portfolio sound toggle
  let audioCtx = null;
  function isSoundOn() {
    if (window.__ggPortfolio && typeof window.__ggPortfolio.isSoundEnabled === 'function') {
      return window.__ggPortfolio.isSoundEnabled();
    }
    return false;
  }
  function syncSoundUi() {
    const on = isSoundOn();
    if (soundStateEl) soundStateEl.textContent = on ? 'ON' : 'OFF';
    if (soundBtn) soundBtn.setAttribute('aria-pressed', String(on));
  }
  function getAudio() {
    if (!isSoundOn()) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function playThwack(speedNorm = 0.5) {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'triangle';
    const f0 = 165 + speedNorm * 140;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.16, 0.05 + speedNorm * 0.1), now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }
  function playLevelUp() {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now + i * 0.055);
      g.gain.setValueAtTime(0.0001, now + i * 0.055);
      g.gain.linearRampToValueAtTime(0.04, now + i * 0.055 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.14);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.15);
    });
  }
  function playCrash() {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.2, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  // ==========================================================================
  // RESIZE & RESET
  // ==========================================================================
  function resize() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = `${vw}px`;
    canvas.style.height = `${vh}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    mac.w = Math.min(64, Math.max(44, vw * 0.068));
    mac.h = mac.w * 0.7;
    mac.x = vw * 0.5;
    mac.y = vh * (vh < 640 ? 0.78 : 0.74);
    ball.r = vw < 520 ? 16 : vw < 900 ? 17 : 16;
    ball.tx = Math.max(ball.r, Math.min(vw - ball.r, ball.tx || vw * 0.5));
    ball.ty = Math.max(ball.r, Math.min(vh - ball.r, ball.ty || vh * 0.56));
    ball.x = Math.max(ball.r, Math.min(vw - ball.r, ball.x || vw * 0.5));
    ball.y = Math.max(ball.r, Math.min(vh - ball.r, ball.y || vh * 0.56));
  }

  function resetRun() {
    isOver = false;
    score = 0;
    level = 1;
    scrollDist = 0;
    baseSpeed = vw < 520 ? 116 : 128;
    waveCount = 0;
    hitStopFrames = 0;
    shakeAmp = 0;
    glitchFlash = 0;
    warningAlpha = 0;
    newBestFlag = false;
    obstacles = [];
    sparks = [];
    currentWaveName = 'WAVE 01';

    mac.x = vw * 0.5;
    mac.y = vh * (vh < 640 ? 0.78 : 0.74);
    mac.bobPhase = 0;

    ball.x = vw * 0.5;
    ball.y = vh * 0.56;
    ball.px = ball.x;
    ball.py = ball.y;
    ball.tx = ball.x;
    ball.ty = ball.y;
    ball.vx = 0;
    ball.vy = 0;
    ball.trail = [];

    overlay.classList.remove('is-game-over');
    overPanel.classList.remove('is-shown');
    overBestBadge.classList.remove('is-shown');
    updateHud();

    // Immediately drop an approachable first wave so action starts right away!
    spawnWave(0, -140);
    nextWaveY = Math.max(320, Math.min(440, vh * 0.5));
  }

  function updateHud() {
    scoreEl.textContent = String(Math.floor(score)).padStart(4, '0');
    levelEl.textContent = String(level).padStart(2, '0');
    bestEl.textContent = String(bestScore).padStart(4, '0');
    waveTagEl.textContent = currentWaveName;
  }

  // ==========================================================================
  // 6 CYCLING OBSTACLE WAVE PATTERNS (Rise Up Inspired)
  // ==========================================================================
  function addBody(cfg) {
    obstacles.push({
      x: cfg.x,
      y: cfg.y,
      vx: cfg.vx || 0,
      vy: cfg.vy || 0,
      angle: cfg.angle || 0,
      va: cfg.va || 0,
      w: cfg.w || 40,
      h: cfg.h || 18,
      r: cfg.r || 16,
      shape: cfg.shape || 'rect', // 'rect' | 'circle' | 'cross' | 'spikewall'
      mass: cfg.mass || 1,
      static: Boolean(cfg.static),
      accent: Boolean(cfg.accent),
      flash: 0,
      armLen: cfg.armLen || 90,
      armThick: cfg.armThick || 14,
      side: cfg.side || 'left',
      gravity: cfg.gravity !== undefined ? cfg.gravity : 0,
    });
  }

  function spawnWave(waveIdx, yTop) {
    const cx = vw * 0.5;
    const playW = Math.min(vw * 0.88, 520);
    const diff = Math.min(1.6, 1 + (level - 1) * 0.08);
    const pattern = waveIdx % 6;

    if (pattern === 0) {
      // 1. VENETIAN BLINDS — tight stack with crisp 10px separation gap between every bar
      currentWaveName = 'VENETIAN BLINDS';
      const rows = level >= 4 ? 6 : 5;
      const barW = playW * 0.86;
      const barH = 16;
      const gapY = 10; // clean daylight gap so bars never merge at spawn
      for (let i = 0; i < rows; i++) {
        addBody({
          x: cx + (i % 2 === 0 ? -8 : 8),
          y: yTop - i * (barH + gapY),
          w: barW,
          h: barH,
          mass: 0.72 * diff,
          shape: 'rect',
        });
      }
    } else if (pattern === 1) {
      // 2. FUNNEL / CHEVRON WEDGE — V-bars separated with crisp center gap cradling tumbling diamond
      currentWaveName = 'CHEVRON WEDGE';
      const armW = Math.min(playW * 0.44, 196);
      addBody({
        x: cx - armW * 0.52,
        y: yTop,
        w: armW,
        h: 16,
        angle: 0.42,
        mass: 1.05 * diff,
        shape: 'rect',
      });
      addBody({
        x: cx + armW * 0.52,
        y: yTop,
        w: armW,
        h: 16,
        angle: -0.42,
        mass: 1.05 * diff,
        shape: 'rect',
      });
      // Center tumbling diamond block (clean clearance above funnel bars)
      addBody({
        x: cx,
        y: yTop - 74,
        w: 40,
        h: 40,
        angle: Math.PI / 4,
        mass: 1.15 * diff,
        accent: true,
        shape: 'rect',
      });
      // Side flankers with crisp spawn padding
      addBody({ x: cx - 64, y: yTop - 118, r: 15, mass: 0.85, shape: 'circle' });
      addBody({ x: cx + 64, y: yTop - 118, r: 15, mass: 0.85, shape: 'circle' });
    } else if (pattern === 2) {
      // 3. SIDE SPIKES / CORRIDOR SQUEEZE — narrow walls with bordered orange spikes + loose blocker
      currentWaveName = 'SPIKE CORRIDOR';
      const gapHalf = Math.max(98, Math.min(144, playW * 0.35 - (level - 1) * 3));
      const wallH = 260;
      const wallW = Math.max(60, (vw * 0.5 - gapHalf));
      addBody({
        x: wallW * 0.5,
        y: yTop - wallH * 0.5 + 40,
        w: wallW,
        h: wallH,
        static: true,
        shape: 'spikewall',
        side: 'left',
      });
      addBody({
        x: vw - wallW * 0.5,
        y: yTop - wallH * 0.5 + 40,
        w: wallW,
        h: wallH,
        static: true,
        shape: 'spikewall',
        side: 'right',
      });
      // Free obstacles cleanly separated inside the corridor
      for (let i = 0; i < 3; i++) {
        addBody({
          x: cx + (i - 1) * 46,
          y: yTop - 48 - i * 58,
          r: 15,
          mass: 0.78,
          shape: 'circle',
          accent: i === 1,
        });
      }
    } else if (pattern === 3) {
      // 4. HEAVY DEBRIS / PINBALL DROP — non-overlapping cluster falling from open hopper
      currentWaveName = 'PINBALL DROP';
      const hopperW = Math.min(playW * 0.74, 340);
      addBody({ x: cx - hopperW * 0.46, y: yTop - 28, w: 112, h: 14, angle: 0.85, mass: 1.4, shape: 'rect' });
      addBody({ x: cx + hopperW * 0.46, y: yTop - 28, w: 112, h: 14, angle: -0.85, mass: 1.4, shape: 'rect' });
      const count = level >= 3 ? 10 : 8;
      for (let i = 0; i < count; i++) {
        const isCircle = i % 2 === 0;
        const col = i % 4;
        const row = Math.floor(i / 4);
        const spread = (col - 1.5) * 42;
        const rowY = yTop - 52 - row * 44;
        addBody({
          x: cx + spread,
          y: rowY,
          r: 14,
          w: 24,
          h: 24,
          angle: isCircle ? 0 : (row % 2 === 0 ? 0.3 : -0.3),
          mass: 0.65 * diff,
          shape: isCircle ? 'circle' : 'rect',
          accent: i % 5 === 0,
        });
      }
    } else if (pattern === 4) {
      // 5. ROTATING CROSSBARS — counter-spinning windmills spaced so blades never intersect
      currentWaveName = 'CROSSBAR SPIN';
      const armLen = Math.min(102, playW * 0.24);
      const offset = armLen + 26;
      addBody({
        x: cx - offset * 0.72,
        y: yTop - 16,
        armLen,
        armThick: 14,
        va: 1.35 + level * 0.12,
        mass: 1.35 * diff,
        shape: 'cross',
      });
      addBody({
        x: cx + offset * 0.72,
        y: yTop - 156,
        armLen,
        armThick: 14,
        va: -(1.45 + level * 0.12),
        mass: 1.35 * diff,
        shape: 'cross',
      });
      addBody({ x: cx, y: yTop - 86, w: 30, h: 30, angle: 0.78, mass: 0.9, accent: true, shape: 'rect' });
    } else {
      // 6. HYBRID CHAOS (cleanly tiered spawn spacing, escalates brutally at Lv 5+)
      currentWaveName = 'HYBRID CHAOS';
      addBody({
        x: cx,
        y: yTop - 20,
        armLen: Math.min(118, playW * 0.27),
        armThick: 15,
        va: (Math.random() < 0.5 ? 1 : -1) * (1.7 + level * 0.15),
        mass: 1.25 * diff,
        shape: 'cross',
        accent: true,
      });
      for (let i = 0; i < 4; i++) {
        addBody({
          x: cx + (i - 1.5) * 86,
          y: yTop - 148 - (i % 2) * 38,
          w: 72,
          h: 15,
          angle: (i % 2 === 0 ? 1 : -1) * 0.16,
          mass: 0.8 * diff,
          shape: 'rect',
        });
      }
      for (let i = 0; i < 5; i++) {
        addBody({
          x: cx + (i - 2) * 48,
          y: yTop - 226,
          r: 14,
          mass: 0.7 * diff,
          shape: 'circle',
          accent: i === 2,
        });
      }
    }
  }

  // ==========================================================================
  // SPARKS & EFFECTS
  // ==========================================================================
  function spawnSparks(x, y, count = 8, accent = false) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.8 + Math.random() * 6.5;
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 1,
        size: 2 + Math.random() * 3,
        accent: accent || Math.random() < 0.25,
      });
    }
  }

  // ==========================================================================
  // COLLISION HELPERS (Circle vs Rotated OBB, Circle vs Circle)
  // ==========================================================================
  function resolveBallVsOBB(ob, cx, cy, w, h, angle, ballX, ballY, subVx, subVy, isCrossArm = false) {
    const dx = ballX - cx;
    const dy = ballY - cy;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;

    const hw = w * 0.5;
    const hh = h * 0.5;
    const clx = Math.max(-hw, Math.min(hw, lx));
    const cly = Math.max(-hh, Math.min(hh, ly));

    const ndx = lx - clx;
    const ndy = ly - cly;
    const dist2 = ndx * ndx + ndy * ndy;
    const rr = ball.r;

    if (dist2 >= rr * rr) return false;

    let nxLocal = 0;
    let nyLocal = -1;
    let overlap = rr;
    if (dist2 > 0.0001) {
      const dist = Math.sqrt(dist2);
      nxLocal = ndx / dist;
      nyLocal = ndy / dist;
      overlap = rr - dist;
    } else {
      const px = hw - Math.abs(lx);
      const py = hh - Math.abs(ly);
      if (px < py) { nxLocal = lx >= 0 ? 1 : -1; nyLocal = 0; overlap = px + rr; }
      else { nxLocal = 0; nyLocal = ly >= 0 ? 1 : -1; overlap = py + rr; }
    }

    // Rotate normal back into world space (points from obstacle -> ball)
    const cosW = Math.cos(angle);
    const sinW = Math.sin(angle);
    const nx = nxLocal * cosW - nyLocal * sinW;
    const ny = nxLocal * sinW + nyLocal * cosW;

    if (!ob.static) {
      // Strong snappy knockback impulse opposite normal + cursor velocity carry!
      const speed = Math.hypot(subVx, subVy);
      const push = (5.2 + Math.min(24, speed * 0.78)) / ob.mass;
      ob.vx += (-nx * push + subVx * 0.42 / ob.mass);
      ob.vy += (-ny * push + subVy * 0.42 / ob.mass);
      // Spin torque based on lever arm
      const wx = clx * cosW - cly * sinW;
      const wy = clx * sinW + cly * cosW;
      const torque = (wx * (-ny) - wy * (-nx)) * 0.00095 * push;
      ob.va += isCrossArm ? torque * 1.45 : torque;

      // Separate overlap so ball never tunnels through thin bars!
      ob.x -= nx * (overlap * 0.92);
      ob.y -= ny * (overlap * 0.92);
      ob.flash = 1.0;

      const hitX = cx + wx;
      const hitY = cy + wy;
      if (speed > 10) {
        spawnSparks(hitX, hitY, speed > 28 ? 8 : 4, ob.accent);
        shakeAmp = Math.min(6, shakeAmp + speed * 0.075);
        playThwack(Math.min(1, speed / 36));
      }
    } else {
      // Static spike wall: push sparks back softly
      spawnSparks(ballX - nx * rr, ballY - ny * rr, 3, true);
    }
    return true;
  }

  function obbHitsMac(cx, cy, w, h, angle) {
    // Check Mac center rounded box approximated by 3 tight circles across its frame
    const r = mac.h * 0.42;
    const pts = [
      [mac.x - mac.w * 0.28, mac.y],
      [mac.x, mac.y],
      [mac.x + mac.w * 0.28, mac.y],
    ];
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const hw = w * 0.5;
    const hh = h * 0.5;

    let minDist = Infinity;
    for (const [px, py] of pts) {
      const dx = px - cx;
      const dy = py - cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const clx = Math.max(-hw, Math.min(hw, lx));
      const cly = Math.max(-hh, Math.min(hh, ly));
      const d = Math.hypot(lx - clx, ly - cly) - r;
      if (d < minDist) minDist = d;
    }
    return minDist;
  }

  // ==========================================================================
  // FIXED-TIMESTEP PHYSICS UPDATE
  // ==========================================================================
  function stepPhysics(dt) {
    if (isOver) {
      glitchFlash *= 0.9;
      shakeAmp *= 0.85;
      // Gently clear trail so the frozen screen stays clean under the Game Over card
      if (ball.trail.length > 0 && Math.random() < 0.35) ball.trail.pop();
      updateSparks();
      return;
    }

    // Escalate infinite difficulty smoothly
    const scrollStep = baseSpeed * dt;
    scrollDist += scrollStep;
    score += scrollStep * 0.08;
    const nextLevel = 1 + Math.floor(score / 120);
    if (nextLevel > level) {
      level = nextLevel;
      baseSpeed = Math.min(vw < 520 ? 290 : 340, (vw < 520 ? 116 : 128) + (level - 1) * 18);
      playLevelUp();
    }
    if (Math.floor(score) > bestScore) {
      bestScore = Math.floor(score);
      newBestFlag = true;
      try { localStorage.setItem(BEST_KEY, String(bestScore)); } catch { /* ignore */ }
    }

    nextWaveY -= scrollStep;
    if (nextWaveY <= 0) {
      waveCount++;
      spawnWave(waveCount, -110);
      nextWaveY = Math.max(330, 500 - level * 14);
    }

    mac.bobPhase += dt * 3.1;
    mac.y = vh * (vh < 640 ? 0.78 : 0.74) + Math.sin(mac.bobPhase) * 4.5;

    // Silky butter-smooth squash ball follow (eliminates pointer jitter & teleport spikes!)
    ball.px = ball.x;
    ball.py = ball.y;
    const follow = 0.48;
    const rawDx = (ball.tx - ball.x) * follow;
    const rawDy = (ball.ty - ball.y) * follow;
    // Clamp max single-tick travel so wild trackpad flicks stay controllable & smooth
    const rawDist = Math.hypot(rawDx, rawDy);
    const maxStep = 64;
    const stepScale = rawDist > maxStep ? maxStep / rawDist : 1;
    const moveDx = rawDx * stepScale;
    const moveDy = rawDy * stepScale;
    const moveDist = Math.hypot(moveDx, moveDy);
    ball.vx = moveDx / dt;
    ball.vy = moveDy / dt;

    const subSteps = Math.max(1, Math.min(8, Math.ceil(moveDist / 10)));
    const svx = moveDx / subSteps;
    const svy = moveDy / subSteps;
    // Track obstacles already impulse-struck this tick so fast sweeps never stack 8x knockback!
    const struckThisTick = new Set();

    for (let s = 1; s <= subSteps; s++) {
      const bx = ball.px + svx * s;
      const by = ball.py + svy * s;

      for (let i = 0; i < obstacles.length; i++) {
        const ob = obstacles[i];
        if (struckThisTick.has(ob)) continue;

        let hit = false;
        if (ob.shape === 'rect' || ob.shape === 'spikewall') {
          hit = resolveBallVsOBB(ob, ob.x, ob.y, ob.w, ob.h, ob.angle, bx, by, moveDx, moveDy, false);
        } else if (ob.shape === 'cross') {
          hit =
            resolveBallVsOBB(ob, ob.x, ob.y, ob.armLen * 2, ob.armThick, ob.angle, bx, by, moveDx, moveDy, true) ||
            resolveBallVsOBB(ob, ob.x, ob.y, ob.armThick, ob.armLen * 2, ob.angle, bx, by, moveDx, moveDy, true);
        } else if (ob.shape === 'circle') {
          const dx = bx - ob.x;
          const dy = by - ob.y;
          const dist = Math.hypot(dx, dy);
          const minD = ball.r + ob.r;
          if (dist < minD && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = minD - dist;
            const spd = Math.hypot(moveDx, moveDy);
            const push = (5.0 + Math.min(20, spd * 0.62)) / ob.mass;
            ob.vx += -nx * push + moveDx * 0.34 / ob.mass;
            ob.vy += -ny * push + moveDy * 0.34 / ob.mass;
            ob.x -= nx * overlap;
            ob.y -= ny * overlap;
            ob.flash = 1.0;
            if (spd > 8) {
              spawnSparks(ob.x + nx * ob.r, ob.y + ny * ob.r, 5, ob.accent);
              playThwack(Math.min(1, spd / 34));
            }
            hit = true;
          }
        }
        if (hit) struckThisTick.add(ob);
      }
    }

    ball.x = ball.px + moveDx;
    ball.y = ball.py + moveDy;
    ball.trail.unshift({ x: ball.x, y: ball.y });
    if (ball.trail.length > 10) ball.trail.pop();

    // Integrate obstacles & check danger / MacBook collision
    let nearestDist = Infinity;
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const ob = obstacles[i];
      ob.y += scrollStep;
      if (!ob.static) {
        ob.x += ob.vx * dt * 60 * 0.48;
        ob.y += ob.vy * dt * 60 * 0.48;
        ob.angle += ob.va * dt;
        ob.vx *= 0.965;
        ob.vy *= 0.965;
        if (ob.shape !== 'cross') ob.va *= 0.975;
      }
      if (ob.flash > 0.01) ob.flash *= 0.84;

      // Check collision vs MacBook
      let distToMac = Infinity;
      if (ob.shape === 'rect' || ob.shape === 'spikewall') {
        distToMac = obbHitsMac(ob.x, ob.y, ob.w, ob.h, ob.angle);
      } else if (ob.shape === 'cross') {
        distToMac = Math.min(
          obbHitsMac(ob.x, ob.y, ob.armLen * 2, ob.armThick, ob.angle),
          obbHitsMac(ob.x, ob.y, ob.armThick, ob.armLen * 2, ob.angle)
        );
      } else if (ob.shape === 'circle') {
        distToMac = Math.hypot(mac.x - ob.x, mac.y - ob.y) - (ob.r + mac.h * 0.42);
      }

      if (distToMac < nearestDist) nearestDist = distToMac;
      if (distToMac <= 0) {
        triggerGameOver();
        return;
      }

      if (ob.y > vh + 260 || ob.x < -380 || ob.x > vw + 380) {
        obstacles.splice(i, 1);
      }
    }

    // Multi-iteration SAT Rigid-Body Obstacle-vs-Obstacle Solver (7 passes, low restitution)
    // Prevents ANY bars, diamonds, circles, or spikes from sinking into or fusing with each other!
    const RESTITUTION = 0.36;
    const MIN_SEP = 2.0; // crisp visible separation seam even on resting contacts
    const SOLVER_ITERS = 7;

    function getOBBCorners(ob) {
      const cos = Math.cos(ob.angle);
      const sin = Math.sin(ob.angle);
      const hw = ob.w * 0.5 + MIN_SEP * 0.5;
      const hh = ob.h * 0.5 + MIN_SEP * 0.5;
      const ux = cos * hw; const uy = sin * hw;
      const vx = -sin * hh; const vy = cos * hh;
      return {
        axes: [[cos, sin], [-sin, cos]],
        pts: [
          [ob.x - ux - vx, ob.y - uy - vy],
          [ob.x + ux - vx, ob.y + uy - vy],
          [ob.x + ux + vx, ob.y + uy + vy],
          [ob.x - ux + vx, ob.y - uy + vy],
        ],
      };
    }

    function applyPairResponse(a, b, nx, ny, overlap) {
      const invA = a.static ? 0 : 1 / a.mass;
      const invB = b.static ? 0 : 1 / b.mass;
      const invSum = invA + invB;
      if (invSum <= 0) return;

      // Positional separation correction (prevents sinking/overlap)
      const corr = overlap * 0.82 / invSum;
      a.x -= nx * corr * invA;
      a.y -= ny * corr * invA;
      b.x += nx * corr * invB;
      b.y += ny * corr * invB;

      // Relative velocity along contact normal (b - a)
      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const velAlong = rvx * nx + rvy * ny;
      if (velAlong >= 0) return;

      const j = -(1 + RESTITUTION) * velAlong / invSum;
      a.vx -= nx * j * invA;
      a.vy -= ny * j * invA;
      b.vx += nx * j * invB;
      b.vy += ny * j * invB;

      // Gentle tangential friction keeps stacks resting firmly instead of jittering
      const tx = -ny;
      const ty = nx;
      const vt = rvx * tx + rvy * ty;
      const jt = -vt * 0.14 / invSum;
      a.vx -= tx * jt * invA;
      a.vy -= ty * jt * invA;
      b.vx += tx * jt * invB;
      b.vy += ty * jt * invB;
    }

    function solveCircleVsOBB(circle, rect, flip) {
      const cos = Math.cos(-rect.angle);
      const sin = Math.sin(-rect.angle);
      const dx = circle.x - rect.x;
      const dy = circle.y - rect.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const hw = rect.w * 0.5;
      const hh = rect.h * 0.5;
      const clx = Math.max(-hw, Math.min(hw, lx));
      const cly = Math.max(-hh, Math.min(hh, ly));
      const ndx = lx - clx;
      const ndy = ly - cly;
      const minD = circle.r + MIN_SEP;
      const dist2 = ndx * ndx + ndy * ndy;
      if (dist2 >= minD * minD) return;

      let nlx = 0; let nly = -1; let overlap = minD;
      if (dist2 > 0.0001) {
        const d = Math.sqrt(dist2);
        nlx = ndx / d; nly = ndy / d;
        overlap = minD - d;
      } else {
        const px = hw - Math.abs(lx);
        const py = hh - Math.abs(ly);
        if (px < py) { nlx = lx >= 0 ? 1 : -1; nly = 0; overlap = px + minD; }
        else { nlx = 0; nly = ly >= 0 ? 1 : -1; overlap = py + minD; }
      }
      const cosW = Math.cos(rect.angle);
      const sinW = Math.sin(rect.angle);
      const nx = nlx * cosW - nly * sinW; // rect -> circle
      const ny = nlx * sinW + nly * cosW;
      if (flip) applyPairResponse(circle, rect, -nx, -ny, overlap);
      else applyPairResponse(rect, circle, nx, ny, overlap);
    }

    function solveOBBVsOBB(a, b) {
      const boxA = getOBBCorners(a);
      const boxB = getOBBCorners(b);
      const axes = [boxA.axes[0], boxA.axes[1], boxB.axes[0], boxB.axes[1]];
      let minOverlap = Infinity;
      let bestNx = 0;
      let bestNy = 1;

      for (let k = 0; k < 4; k++) {
        const ax = axes[k][0];
        const ay = axes[k][1];
        let minA = Infinity; let maxA = -Infinity;
        let minB = Infinity; let maxB = -Infinity;
        for (let p = 0; p < 4; p++) {
          const pa = boxA.pts[p][0] * ax + boxA.pts[p][1] * ay;
          const pb = boxB.pts[p][0] * ax + boxB.pts[p][1] * ay;
          if (pa < minA) minA = pa;
          if (pa > maxA) maxA = pa;
          if (pb < minB) minB = pb;
          if (pb > maxB) maxB = pb;
        }
        const ov = Math.min(maxA, maxB) - Math.max(minA, minB);
        if (ov <= 0) return;
        if (ov < minOverlap) {
          minOverlap = ov;
          bestNx = ax;
          bestNy = ay;
        }
      }
      // Ensure normal points from a -> b
      const cdx = b.x - a.x;
      const cdy = b.y - a.y;
      if (cdx * bestNx + cdy * bestNy < 0) {
        bestNx = -bestNx;
        bestNy = -bestNy;
      }
      applyPairResponse(a, b, bestNx, bestNy, minOverlap);
    }

    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      for (let i = 0; i < obstacles.length; i++) {
        const a = obstacles[i];
        if (a.shape === 'cross') continue;
        for (let j = i + 1; j < obstacles.length; j++) {
          const b = obstacles[j];
          if (b.shape === 'cross' || (a.static && b.static)) continue;

          // Broadphase bounding-radius quick reject
          const radA = a.shape === 'circle' ? a.r : Math.hypot(a.w, a.h) * 0.5;
          const radB = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) * 0.5;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (dx * dx + dy * dy > (radA + radB + MIN_SEP) * (radA + radB + MIN_SEP)) continue;

          if (a.shape === 'circle' && b.shape === 'circle') {
            const dist = Math.hypot(dx, dy);
            const minD = a.r + b.r + MIN_SEP;
            if (dist < minD && dist > 0.0001) {
              applyPairResponse(a, b, dx / dist, dy / dist, minD - dist);
            }
          } else if (a.shape === 'circle') {
            solveCircleVsOBB(a, b, true);
          } else if (b.shape === 'circle') {
            solveCircleVsOBB(b, a, false);
          } else {
            solveOBBVsOBB(a, b);
          }
        }
      }
    }

    // Pulsing #FF3B00 danger warning ring when obstacle approaches Mac
    const targetWarn = nearestDist < 105 ? Math.max(0, 1 - nearestDist / 105) : 0;
    warningAlpha += (targetWarn - warningAlpha) * 0.22;

    shakeAmp *= 0.84;
    updateSparks();
    updateHud();
  }

  function updateSparks() {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= 0.04;
      if (p.life <= 0) sparks.splice(i, 1);
    }
  }

  function triggerGameOver() {
    isOver = true;
    glitchFlash = 1.0;
    shakeAmp = 18;
    spawnSparks(mac.x, mac.y, 34, true);
    playCrash();

    // Immediately restore crisp usable cursor so player can click Retry / Back effortlessly!
    overlay.classList.add('is-game-over');
    overTitle.textContent = `MAC DAMAGED // LEVEL ${String(level).padStart(2, '0')}`;
    overStats.textContent = `SCORE: ${String(Math.floor(score)).padStart(4, '0')} | BEST: ${String(bestScore).padStart(4, '0')}`;
    overBestBadge.classList.toggle('is-shown', newBestFlag);
    overPanel.classList.add('is-shown');
    updateHud();
  }

  // ==========================================================================
  // RENDERING (Matte #0D0D0D Arcade Court + Scrolling Squash Lines)
  // ==========================================================================
  function drawCourtBackground() {
    ctx.fillStyle = '#0D0D0D';
    ctx.fillRect(0, 0, vw, vh);

    // Faint scrolling squash-court "T" & service-box hairlines for speed feel
    const cellH = 260;
    const offset = scrollDist % cellH;
    const cx = vw * 0.5;
    const courtW = Math.min(vw * 0.92, 680);
    const left = cx - courtW * 0.5;
    const right = cx + courtW * 0.5;

    ctx.save();
    ctx.strokeStyle = 'rgba(243, 242, 238, 0.07)';
    ctx.lineWidth = 1;
    // Vertical sidewalls & center half-court line
    ctx.beginPath();
    ctx.moveTo(Math.round(left) + 0.5, 0); ctx.lineTo(Math.round(left) + 0.5, vh);
    ctx.moveTo(Math.round(right) + 0.5, 0); ctx.lineTo(Math.round(right) + 0.5, vh);
    ctx.moveTo(Math.round(cx) + 0.5, 0); ctx.lineTo(Math.round(cx) + 0.5, vh);
    ctx.stroke();

    for (let y = offset - cellH; y < vh + cellH; y += cellH) {
      const sy = Math.round(y) + 0.5;
      ctx.strokeStyle = 'rgba(243, 242, 238, 0.075)';
      ctx.beginPath();
      ctx.moveTo(left, sy); ctx.lineTo(right, sy);
      ctx.stroke();
      // Service box squares
      ctx.strokeRect(Math.round(left) + 0.5, sy, 96, 96);
      ctx.strokeRect(Math.round(right - 96) + 0.5, sy, 96, 96);
      // Orange "T" tick notch
      ctx.strokeStyle = 'rgba(255, 59, 0, 0.24)';
      ctx.beginPath();
      ctx.moveTo(cx - 12, sy); ctx.lineTo(cx + 12, sy);
      ctx.moveTo(Math.round(cx) + 0.5, sy); ctx.lineTo(Math.round(cx) + 0.5, sy + 14);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMacBook() {
    ctx.save();
    ctx.translate(mac.x, mac.y);

    // Pulsing #FF3B00 proximity danger ring
    if (warningAlpha > 0.04) {
      const pulse = 0.7 + 0.3 * Math.sin(performance.now() * 0.02);
      ctx.strokeStyle = `rgba(255, 59, 0, ${(warningAlpha * pulse).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, mac.w * 0.74 + warningAlpha * 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const hw = mac.w * 0.5;
    const hh = mac.h * 0.5;

    // Open lid wireframe screen
    ctx.fillStyle = isOver ? 'rgba(255, 59, 0, 0.28)' : 'rgba(243, 242, 238, 0.08)';
    ctx.strokeStyle = isOver ? '#FF3B00' : '#F3F2EE';
    ctx.lineWidth = 2;
    ctx.fillRect(-hw * 0.84, -hh, hw * 1.68, hh * 1.48);
    ctx.strokeRect(-hw * 0.84, -hh, hw * 1.68, hh * 1.48);

    // Tiny subtle inner terminal bar
    ctx.fillStyle = isOver ? '#FF3B00' : 'rgba(243, 242, 238, 0.55)';
    ctx.fillRect(-hw * 0.62, -hh + 6, hw * 0.65, 2.5);
    ctx.fillRect(-hw * 0.62, -hh + 11, hw * 0.42, 2);

    // Keyboard deck base
    ctx.fillStyle = isOver ? '#FF3B00' : '#F3F2EE';
    ctx.beginPath();
    ctx.moveTo(-hw, hh * 0.56);
    ctx.lineTo(hw, hh * 0.56);
    ctx.lineTo(hw * 0.9, hh * 0.94);
    ctx.lineTo(-hw * 0.9, hh * 0.94);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawObstacles() {
    for (const ob of obstacles) {
      ctx.save();
      ctx.translate(ob.x, ob.y);
      ctx.rotate(ob.angle);
      const fill = ob.flash > 0.25 ? '#FF3B00' : ob.accent ? '#FF3B00' : '#F3F2EE';
      ctx.strokeStyle = '#0D0D0D';
      ctx.lineJoin = 'miter';

      if (ob.shape === 'rect') {
        ctx.fillStyle = fill;
        ctx.fillRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        // Crisp outer seam border so touching bars never merge visually
        ctx.lineWidth = 2.4;
        ctx.strokeRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        // Subtle inner edge hairline for architectural depth
        if (ob.w > 22 && ob.h > 12) {
          ctx.strokeStyle = 'rgba(34, 34, 34, 0.28)';
          ctx.lineWidth = 1;
          ctx.strokeRect(-ob.w * 0.5 + 3, -ob.h * 0.5 + 3, ob.w - 6, ob.h - 6);
        }
      } else if (ob.shape === 'circle') {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(0, 0, ob.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.stroke();
      } else if (ob.shape === 'cross') {
        // Draw each orthogonal bar separately with crisp #0D0D0D borders + center pin
        ctx.fillStyle = fill;
        ctx.lineWidth = 2.4;
        ctx.fillRect(-ob.armLen, -ob.armThick * 0.5, ob.armLen * 2, ob.armThick);
        ctx.strokeRect(-ob.armLen, -ob.armThick * 0.5, ob.armLen * 2, ob.armThick);
        ctx.fillRect(-ob.armThick * 0.5, -ob.armLen, ob.armThick, ob.armLen * 2);
        ctx.strokeRect(-ob.armThick * 0.5, -ob.armLen, ob.armThick, ob.armLen * 2);
        ctx.fillStyle = '#0D0D0D';
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = fill;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (ob.shape === 'spikewall') {
        ctx.fillStyle = '#F3F2EE';
        ctx.fillRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#0D0D0D';
        ctx.strokeRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        // Individual bordered #FF3B00 danger spikes
        const spikeCount = 7;
        const step = ob.h / spikeCount;
        const dir = ob.side === 'left' ? 1 : -1;
        const edgeX = ob.side === 'left' ? ob.w * 0.5 : -ob.w * 0.5;
        ctx.lineWidth = 2;
        for (let i = 0; i < spikeCount; i++) {
          const sy = -ob.h * 0.5 + i * step;
          ctx.fillStyle = '#FF3B00';
          ctx.beginPath();
          ctx.moveTo(edgeX, sy + 2);
          ctx.lineTo(edgeX + dir * 18, sy + step * 0.5);
          ctx.lineTo(edgeX, sy + step - 2);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#0D0D0D';
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  function drawSquashBall() {
    // Crisp white/orange motion trail
    for (let i = ball.trail.length - 1; i >= 1; i--) {
      const pt = ball.trail[i];
      const t = 1 - i / ball.trail.length;
      ctx.fillStyle = i < 4
        ? `rgba(255, 59, 0, ${(t * 0.36).toFixed(3)})`
        : `rgba(243, 242, 238, ${(t * 0.2).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, ball.r * (0.45 + t * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(ball.x, ball.y);
    // Matte black sphere + chalk outline
    ctx.fillStyle = '#141414';
    ctx.strokeStyle = '#F3F2EE';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, ball.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Two bright yellow squash-ball dots
    ctx.fillStyle = '#FFCC00';
    ctx.beginPath();
    ctx.arc(-4, -4, 2.7, 0, Math.PI * 2);
    ctx.arc(3.5, -4, 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawSparks() {
    for (const p of sparks) {
      ctx.fillStyle = p.accent
        ? `rgba(255, 59, 0, ${p.life.toFixed(2)})`
        : `rgba(243, 242, 238, ${p.life.toFixed(2)})`;
      ctx.fillRect(Math.round(p.x - p.size * 0.5), Math.round(p.y - p.size * 0.5), p.size, p.size);
    }
  }

  function render() {
    ctx.save();
    if (shakeAmp > 0.2) {
      ctx.translate((Math.random() - 0.5) * shakeAmp, (Math.random() - 0.5) * shakeAmp);
    }

    drawCourtBackground();
    drawObstacles();
    drawMacBook();
    drawSquashBall();
    drawSparks();

    if (glitchFlash > 0.04) {
      ctx.fillStyle = `rgba(255, 59, 0, ${(glitchFlash * 0.42).toFixed(2)})`;
      ctx.fillRect(0, 0, vw, vh);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = `rgba(243, 242, 238, ${(glitchFlash * 0.6).toFixed(2)})`;
        ctx.fillRect(0, Math.random() * vh, vw, 2 + Math.random() * 6);
      }
    }
    ctx.restore();
  }

  // ==========================================================================
  // LOOP, CONTROLS & PUBLIC LAUNCH API
  // ==========================================================================
  function loop(now) {
    if (!isOpen) return;
    if (!lastTime) lastTime = now;
    const rawDt = Math.min(0.05, (now - lastTime) * 0.001);
    lastTime = now;
    accTime += rawDt;

    while (accTime >= FIXED_DT) {
      stepPhysics(FIXED_DT);
      accTime -= FIXED_DT;
    }

    render();
    rafId = requestAnimationFrame(loop);
  }

  function setTargetFromPointer(clientX, clientY, touchMode = false) {
    ball.tx = Math.max(ball.r, Math.min(vw - ball.r, clientX));
    // Offset above thumb on mobile touch so finger never blocks incoming bars or MacBook
    const yOff = touchMode ? -72 : 0;
    ball.ty = Math.max(ball.r, Math.min(vh - ball.r, clientY + yOff));
  }

  function onPointerMove(e) {
    if (!isOpen || isOver) return;
    setTargetFromPointer(e.clientX, e.clientY, e.pointerType === 'touch' || isTouch);
  }
  function onTouchMove(e) {
    if (!isOpen || isOver || e.touches.length !== 1) return;
    e.preventDefault();
    setTargetFromPointer(e.touches[0].clientX, e.touches[0].clientY, true);
  }
  function onKeyDown(e) {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeGame();
    } else if (isOver && (e.key === ' ' || e.key === 'r' || e.key === 'R')) {
      e.preventDefault();
      resetRun();
    }
  }

  function openGame() {
    if (isOpen) return;
    isOpen = true;
    resize();
    resetRun();
    syncSoundUi();
    document.body.classList.add('is-modal-open', 'in-game');
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    lastTime = 0;
    accTime = 0;
    rafId = requestAnimationFrame(loop);
  }

  function closeGame() {
    if (!isOpen) return;
    isOpen = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    overlay.classList.remove('is-open', 'is-game-over');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('in-game');
    document.body.classList.remove('is-modal-open');
  }

  window.addEventListener('resize', () => { if (isOpen) resize(); });
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerMove);
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchstart', onTouchMove, { passive: false });
  window.addEventListener('keydown', onKeyDown, true);

  exitBtn.addEventListener('click', closeGame);
  backBtn.addEventListener('click', closeGame);
  retryBtn.addEventListener('click', resetRun);
  if (soundBtn) {
    soundBtn.addEventListener('click', () => {
      if (window.__ggPortfolio && typeof window.__ggPortfolio.toggleSound === 'function') {
        window.__ggPortfolio.toggleSound();
      }
      syncSoundUi();
    });
  }

  window.ProtectTheMac = { open: openGame, close: closeGame };
})();
