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

    mac.w = Math.min(64, Math.max(48, vw * 0.06));
    mac.h = mac.w * 0.7;
    mac.x = vw * 0.5;
    mac.y = vh * 0.74;
    ball.r = vw < 600 ? 18 : 16;
  }

  function resetRun() {
    isOver = false;
    score = 0;
    level = 1;
    scrollDist = 0;
    baseSpeed = 128;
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
    mac.y = vh * 0.74;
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

    overPanel.classList.remove('is-shown');
    overBestBadge.classList.remove('is-shown');
    updateHud();

    // Immediately drop an approachable first wave so action starts right away!
    spawnWave(0, -140);
    nextWaveY = 390;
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
      // 1. VENETIAN BLINDS — tight stack of horizontal chalk-white bars
      currentWaveName = 'VENETIAN BLINDS';
      const rows = level >= 4 ? 6 : 5;
      const barW = playW * 0.86;
      for (let i = 0; i < rows; i++) {
        addBody({
          x: cx + (i % 2 === 0 ? -10 : 10),
          y: yTop - i * 38,
          w: barW,
          h: 16,
          mass: 0.72 * diff,
          shape: 'rect',
        });
      }
    } else if (pattern === 1) {
      // 2. FUNNEL / CHEVRON WEDGE — V-bars cradling a tumbling diamond/square block
      currentWaveName = 'CHEVRON WEDGE';
      const armW = Math.min(playW * 0.48, 210);
      addBody({
        x: cx - armW * 0.46,
        y: yTop,
        w: armW,
        h: 16,
        angle: 0.42,
        mass: 1.05 * diff,
        shape: 'rect',
      });
      addBody({
        x: cx + armW * 0.46,
        y: yTop,
        w: armW,
        h: 16,
        angle: -0.42,
        mass: 1.05 * diff,
        shape: 'rect',
      });
      // Center tumbling diamond block
      addBody({
        x: cx,
        y: yTop - 64,
        w: 44,
        h: 44,
        angle: Math.PI / 4,
        mass: 1.15 * diff,
        accent: true,
        shape: 'rect',
      });
      // Smaller side flankers
      addBody({ x: cx - 54, y: yTop - 108, r: 16, mass: 0.85, shape: 'circle' });
      addBody({ x: cx + 54, y: yTop - 108, r: 16, mass: 0.85, shape: 'circle' });
    } else if (pattern === 2) {
      // 3. SIDE SPIKES / CORRIDOR SQUEEZE — narrow walls with orange spikes + loose blocker
      currentWaveName = 'SPIKE CORRIDOR';
      const gapHalf = Math.max(92, Math.min(138, playW * 0.34 - (level - 1) * 3));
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
      // Free obstacles drifting down inside the corridor
      for (let i = 0; i < 3; i++) {
        addBody({
          x: cx + (i - 1) * 44,
          y: yTop - 50 - i * 52,
          r: 17,
          mass: 0.78,
          shape: 'circle',
          accent: i === 1,
        });
      }
    } else if (pattern === 3) {
      // 4. HEAVY DEBRIS / PINBALL DROP — cluster falling from open hopper
      currentWaveName = 'PINBALL DROP';
      const hopperW = Math.min(playW * 0.72, 320);
      addBody({ x: cx - hopperW * 0.44, y: yTop - 36, w: 120, h: 14, angle: 0.92, mass: 1.4, shape: 'rect' });
      addBody({ x: cx + hopperW * 0.44, y: yTop - 36, w: 120, h: 14, angle: -0.92, mass: 1.4, shape: 'rect' });
      const count = level >= 3 ? 11 : 8;
      for (let i = 0; i < count; i++) {
        const isCircle = i % 2 === 0;
        const spread = (i % 4 - 1.5) * 34 + (Math.random() - 0.5) * 14;
        const rowY = yTop - 32 - Math.floor(i / 4) * 38;
        addBody({
          x: cx + spread,
          y: rowY,
          r: 14 + (i % 3) * 3,
          w: 26,
          h: 26,
          angle: Math.random() * Math.PI,
          mass: 0.65 * diff,
          shape: isCircle ? 'circle' : 'rect',
          accent: i % 5 === 0,
        });
      }
    } else if (pattern === 4) {
      // 5. ROTATING CROSSBARS — counter-spinning windmills
      currentWaveName = 'CROSSBAR SPIN';
      const offset = Math.min(130, playW * 0.28);
      addBody({
        x: cx - offset,
        y: yTop - 30,
        armLen: Math.min(115, playW * 0.26),
        armThick: 14,
        va: 1.35 + level * 0.12,
        mass: 1.35 * diff,
        shape: 'cross',
      });
      addBody({
        x: cx + offset,
        y: yTop - 110,
        armLen: Math.min(115, playW * 0.26),
        armThick: 14,
        va: -(1.45 + level * 0.12),
        mass: 1.35 * diff,
        shape: 'cross',
      });
      addBody({ x: cx, y: yTop - 72, w: 34, h: 34, angle: 0.78, mass: 0.9, accent: true, shape: 'rect' });
    } else {
      // 6. HYBRID CHAOS (escalates brutally at Lv 5+)
      currentWaveName = 'HYBRID CHAOS';
      addBody({
        x: cx,
        y: yTop - 20,
        armLen: Math.min(130, playW * 0.3),
        armThick: 15,
        va: (Math.random() < 0.5 ? 1 : -1) * (1.7 + level * 0.15),
        mass: 1.25 * diff,
        shape: 'cross',
        accent: true,
      });
      for (let i = 0; i < 4; i++) {
        addBody({
          x: cx + (i - 1.5) * 72,
          y: yTop - 110 - (i % 2) * 32,
          w: 76,
          h: 15,
          angle: (i % 2 === 0 ? 1 : -1) * 0.18,
          mass: 0.8 * diff,
          shape: 'rect',
        });
      }
      for (let i = 0; i < 5; i++) {
        addBody({
          x: cx + (i - 2) * 44,
          y: yTop - 178,
          r: 15,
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
      if (speed > 8) {
        spawnSparks(hitX, hitY, speed > 22 ? 10 : 5, ob.accent);
        shakeAmp = Math.min(9, shakeAmp + speed * 0.14);
        if (speed > 26 && hitStopFrames === 0) hitStopFrames = 2;
        playThwack(Math.min(1, speed / 34));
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
      updateSparks();
      return;
    }

    if (hitStopFrames > 0) {
      hitStopFrames--;
      return;
    }

    // Escalate infinite difficulty smoothly
    const scrollStep = baseSpeed * dt;
    scrollDist += scrollStep;
    score += scrollStep * 0.08;
    const nextLevel = 1 + Math.floor(score / 120);
    if (nextLevel > level) {
      level = nextLevel;
      baseSpeed = Math.min(340, 128 + (level - 1) * 18);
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
    mac.y = vh * 0.74 + Math.sin(mac.bobPhase) * 4.5;

    // Instant crisp squash-ball follow with sub-stepped swept collision checks (no tunneling!)
    ball.px = ball.x;
    ball.py = ball.y;
    const moveDx = ball.tx - ball.x;
    const moveDy = ball.ty - ball.y;
    const moveDist = Math.hypot(moveDx, moveDy);
    ball.vx = moveDx / dt;
    ball.vy = moveDy / dt;

    const subSteps = Math.max(1, Math.min(10, Math.ceil(moveDist / 10)));
    const svx = moveDx / subSteps;
    const svy = moveDy / subSteps;

    for (let s = 1; s <= subSteps; s++) {
      const bx = ball.px + svx * s;
      const by = ball.py + svy * s;

      for (let i = 0; i < obstacles.length; i++) {
        const ob = obstacles[i];
        if (ob.shape === 'rect' || ob.shape === 'spikewall') {
          resolveBallVsOBB(ob, ob.x, ob.y, ob.w, ob.h, ob.angle, bx, by, moveDx, moveDy, false);
        } else if (ob.shape === 'cross') {
          resolveBallVsOBB(ob, ob.x, ob.y, ob.armLen * 2, ob.armThick, ob.angle, bx, by, moveDx, moveDy, true);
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
            const push = (5.4 + Math.min(26, spd * 0.8)) / ob.mass;
            ob.vx += -nx * push + moveDx * 0.48 / ob.mass;
            ob.vy += -ny * push + moveDy * 0.48 / ob.mass;
            ob.x -= nx * overlap;
            ob.y -= ny * overlap;
            ob.flash = 1.0;
            if (spd > 6) {
              spawnSparks(ob.x + nx * ob.r, ob.y + ny * ob.r, 5, ob.accent);
              playThwack(Math.min(1, spd / 32));
            }
          }
        }
      }
    }

    ball.x = ball.tx;
    ball.y = ball.ty;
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

    // Light obstacle-to-obstacle nudge so sweeping one bar scatters nearby blocks
    for (let i = 0; i < obstacles.length; i++) {
      const a = obstacles[i];
      if (a.static || a.shape === 'cross') continue;
      for (let j = i + 1; j < obstacles.length; j++) {
        const b = obstacles[j];
        if (b.static || b.shape === 'cross') continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minR = (a.shape === 'circle' ? a.r : Math.min(a.w, a.h) * 0.55) +
                     (b.shape === 'circle' ? b.r : Math.min(b.w, b.h) * 0.55);
        if (dist < minR && dist > 0.01) {
          const nx = dx / dist;
          const ny = dy / dist;
          const push = (minR - dist) * 0.25;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          a.vx -= nx * 0.25; b.vx += nx * 0.25;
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

      if (ob.shape === 'rect') {
        ctx.fillStyle = fill;
        ctx.fillRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        ctx.strokeStyle = '#0D0D0D';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
      } else if (ob.shape === 'circle') {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(0, 0, ob.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0D0D0D';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (ob.shape === 'cross') {
        ctx.fillStyle = fill;
        ctx.fillRect(-ob.armLen, -ob.armThick * 0.5, ob.armLen * 2, ob.armThick);
        ctx.fillRect(-ob.armThick * 0.5, -ob.armLen, ob.armThick, ob.armLen * 2);
        ctx.fillStyle = '#0D0D0D';
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (ob.shape === 'spikewall') {
        ctx.fillStyle = '#F3F2EE';
        ctx.fillRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        // Inward-pointing triangular spikes with #FF3B00 tips
        const spikeCount = 7;
        const step = ob.h / spikeCount;
        const dir = ob.side === 'left' ? 1 : -1;
        const edgeX = ob.side === 'left' ? ob.w * 0.5 : -ob.w * 0.5;
        for (let i = 0; i < spikeCount; i++) {
          const sy = -ob.h * 0.5 + i * step;
          ctx.fillStyle = '#FF3B00';
          ctx.beginPath();
          ctx.moveTo(edgeX, sy + 2);
          ctx.lineTo(edgeX + dir * 18, sy + step * 0.5);
          ctx.lineTo(edgeX, sy + step - 2);
          ctx.closePath();
          ctx.fill();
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
    const yOff = touchMode ? -64 : 0;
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
    overlay.classList.remove('is-open');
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
