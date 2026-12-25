/* ==========================================================================
   PROTECT THE MAC — Responsive 400×700 Logical Coordinate Arcade Engine
   Launched from the Squash Ball inside the unpacked KIT_BAG.
   - Normalized 400×700 virtual grid scaled cleanly to DPR-sharp canvas
   - Identical physics, gaps, bar widths & difficulty on mobile → ultrawide
   - Unified Pointer Events with smart touch offset (-50 logical units)
   - 7-pass SAT rigid-body obstacle separation + crisp #0D0D0D borders
   - Visible cursor restored immediately on Game Over
   ========================================================================== */

(() => {
  'use strict';

  const LW = 400; // Logical court width
  const LH = 700; // Logical court height
  const BEST_KEY = 'gg-protect-mac-best';
  const FIXED_DT = 1 / 60;
  const RESTITUTION = 0.36;
  const MIN_SEP = 2.0;
  const SOLVER_ITERS = 7;

  const overlay = document.getElementById('game-overlay');
  const shell = document.getElementById('game-court-shell');
  const canvas = document.getElementById('game-canvas');
  if (!overlay || !shell || !canvas) return;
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

  let isOpen = false;
  let isOver = false;
  let rafId = null;
  let lastTime = 0;
  let accTime = 0;

  let score = 0;
  let level = 1;
  let bestScore = 0;
  let scrollDist = 0;
  let baseSpeed = 112; // logical units / sec
  let nextWaveY = 0;
  let waveCount = 0;
  let currentWaveName = 'READY';
  let shakeAmp = 0;
  let glitchFlash = 0;
  let warningAlpha = 0;
  let newBestFlag = false;

  try { bestScore = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch { bestScore = 0; }

  // Entities (100% logical coordinates 0..400 × 0..700)
  const mac = { x: LW * 0.5, y: 526, w: 50, h: 34, bobPhase: 0 };
  const ball = { x: LW * 0.5, y: 400, px: LW * 0.5, py: 400, tx: LW * 0.5, ty: 400, r: 15, trail: [] };
  let obstacles = [];
  let sparks = [];

  // Shared audio hook synced with portfolio SOUND toggle
  let audioCtx = null;
  function isSoundOn() {
    return Boolean(window.__ggPortfolio && window.__ggPortfolio.isSoundEnabled && window.__ggPortfolio.isSoundEnabled());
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
  function playThwack(n = 0.5) {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160 + n * 130, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.14, 0.045 + n * 0.085), now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(g); g.connect(ac.destination);
    osc.start(now); osc.stop(now + 0.1);
  }
  function playLevelUp() {
    const ac = getAudio();
    if (!ac) return;
    const now = ac.currentTime;
    [523.25, 659.25, 783.99].forEach((f, i) => {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now + i * 0.055);
      g.gain.setValueAtTime(0.0001, now + i * 0.055);
      g.gain.linearRampToValueAtTime(0.036, now + i * 0.055 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.055 + 0.14);
      osc.connect(g); g.connect(ac.destination);
      osc.start(now + i * 0.055); osc.stop(now + i * 0.055 + 0.15);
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
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.4);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
    osc.connect(g); g.connect(ac.destination);
    osc.start(now); osc.stop(now + 0.46);
  }

  // ==========================================================================
  // DPR-SHARP SCALING TO 400×700 LOGICAL SPACE
  // ==========================================================================
  function resize() {
    const rect = shell.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform((dpr * cssW) / LW, 0, 0, (dpr * cssH) / LH, 0, 0);
  }

  function resetRun() {
    isOver = false;
    score = 0;
    level = 1;
    scrollDist = 0;
    baseSpeed = 112;
    waveCount = 0;
    shakeAmp = 0;
    glitchFlash = 0;
    warningAlpha = 0;
    newBestFlag = false;
    obstacles = [];
    sparks = [];
    currentWaveName = 'WAVE 01';

    mac.x = LW * 0.5;
    mac.y = 526;
    mac.bobPhase = 0;

    ball.x = LW * 0.5;
    ball.y = 408;
    ball.px = ball.x;
    ball.py = ball.y;
    ball.tx = ball.x;
    ball.ty = ball.y;
    ball.trail = [];

    overlay.classList.remove('is-game-over');
    overPanel.classList.remove('is-shown');
    overBestBadge.classList.remove('is-shown');
    updateHud();

    spawnWave(0, -110);
    nextWaveY = 340;
  }

  function updateHud() {
    scoreEl.textContent = String(Math.floor(score)).padStart(4, '0');
    levelEl.textContent = String(level).padStart(2, '0');
    bestEl.textContent = String(bestScore).padStart(4, '0');
    if (waveTagEl) waveTagEl.textContent = currentWaveName;
  }

  // ==========================================================================
  // 6 CYCLING LOGICAL OBSTACLE WAVES (Uniform on all screen sizes!)
  // ==========================================================================
  function addBody(cfg) {
    obstacles.push({
      x: cfg.x,
      y: cfg.y,
      vx: cfg.vx || 0,
      vy: cfg.vy || 0,
      angle: cfg.angle || 0,
      va: cfg.va || 0,
      w: cfg.w || 36,
      h: cfg.h || 15,
      r: cfg.r || 14,
      shape: cfg.shape || 'rect',
      mass: cfg.mass || 1,
      static: Boolean(cfg.static),
      accent: Boolean(cfg.accent),
      flash: 0,
      armLen: cfg.armLen || 74,
      armThick: cfg.armThick || 13,
      side: cfg.side || 'left',
    });
  }

  function spawnWave(waveIdx, yTop) {
    const cx = LW * 0.5;
    const diff = Math.min(1.55, 1 + (level - 1) * 0.08);
    const pattern = waveIdx % 6;

    if (pattern === 0) {
      // 1. VENETIAN BLINDS — crisp 10u daylight gaps
      currentWaveName = 'VENETIAN BLINDS';
      const rows = level >= 4 ? 6 : 5;
      for (let i = 0; i < rows; i++) {
        addBody({ x: cx + (i % 2 === 0 ? -6 : 6), y: yTop - i * 26, w: 306, h: 15, mass: 0.72 * diff, shape: 'rect' });
      }
    } else if (pattern === 1) {
      // 2. CHEVRON WEDGE — V-bars separated at apex + tumbling diamond
      currentWaveName = 'CHEVRON WEDGE';
      addBody({ x: cx - 84, y: yTop, w: 154, h: 15, angle: 0.44, mass: 1.0 * diff, shape: 'rect' });
      addBody({ x: cx + 84, y: yTop, w: 154, h: 15, angle: -0.44, mass: 1.0 * diff, shape: 'rect' });
      addBody({ x: cx, y: yTop - 64, w: 36, h: 36, angle: Math.PI / 4, mass: 1.1 * diff, accent: true, shape: 'rect' });
      addBody({ x: cx - 54, y: yTop - 108, r: 14, mass: 0.8, shape: 'circle' });
      addBody({ x: cx + 54, y: yTop - 108, r: 14, mass: 0.8, shape: 'circle' });
    } else if (pattern === 2) {
      // 3. SPIKE CORRIDOR — narrow walls lined with bordered orange spikes
      currentWaveName = 'SPIKE CORRIDOR';
      const gapHalf = Math.max(76, 108 - (level - 1) * 2.5);
      const wallW = cx - gapHalf;
      const wallH = 230;
      addBody({ x: wallW * 0.5, y: yTop - wallH * 0.5 + 36, w: wallW, h: wallH, static: true, shape: 'spikewall', side: 'left' });
      addBody({ x: LW - wallW * 0.5, y: yTop - wallH * 0.5 + 36, w: wallW, h: wallH, static: true, shape: 'spikewall', side: 'right' });
      for (let i = 0; i < 3; i++) {
        addBody({ x: cx + (i - 1) * 34, y: yTop - 36 - i * 52, r: 14, mass: 0.76, shape: 'circle', accent: i === 1 });
      }
    } else if (pattern === 3) {
      // 4. PINBALL DROP — non-overlapping cluster from open hopper
      currentWaveName = 'PINBALL DROP';
      addBody({ x: cx - 102, y: yTop - 22, w: 100, h: 13, angle: 0.85, mass: 1.35, shape: 'rect' });
      addBody({ x: cx + 102, y: yTop - 22, w: 100, h: 13, angle: -0.85, mass: 1.35, shape: 'rect' });
      const count = level >= 3 ? 10 : 8;
      for (let i = 0; i < count; i++) {
        const isCircle = i % 2 === 0;
        const col = i % 4;
        const row = Math.floor(i / 4);
        addBody({
          x: cx + (col - 1.5) * 38,
          y: yTop - 44 - row * 40,
          r: 13,
          w: 22,
          h: 22,
          angle: isCircle ? 0 : (row % 2 === 0 ? 0.25 : -0.25),
          mass: 0.65 * diff,
          shape: isCircle ? 'circle' : 'rect',
          accent: i % 5 === 0,
        });
      }
    } else if (pattern === 4) {
      // 5. ROTATING CROSSBARS — spaced cleanly so blades never intersect
      currentWaveName = 'CROSSBAR SPIN';
      addBody({ x: cx - 64, y: yTop - 10, armLen: 74, armThick: 12, va: 1.3 + level * 0.11, mass: 1.3 * diff, shape: 'cross' });
      addBody({ x: cx + 64, y: yTop - 144, armLen: 74, armThick: 12, va: -(1.4 + level * 0.11), mass: 1.3 * diff, shape: 'cross' });
      addBody({ x: cx, y: yTop - 78, w: 28, h: 28, angle: Math.PI / 4, mass: 0.85, accent: true, shape: 'rect' });
    } else {
      // 6. HYBRID CHAOS (Lv 5+)
      currentWaveName = 'HYBRID CHAOS';
      addBody({ x: cx, y: yTop - 12, armLen: 88, armThick: 13, va: (Math.random() < 0.5 ? 1 : -1) * (1.65 + level * 0.12), mass: 1.2 * diff, shape: 'cross', accent: true });
      for (let i = 0; i < 4; i++) {
        addBody({ x: cx + (i - 1.5) * 78, y: yTop - 134 - (i % 2) * 32, w: 62, h: 14, angle: (i % 2 === 0 ? 1 : -1) * 0.18, mass: 0.78 * diff, shape: 'rect' });
      }
      for (let i = 0; i < 5; i++) {
        addBody({ x: cx + (i - 2) * 44, y: yTop - 208, r: 13, mass: 0.68 * diff, shape: 'circle', accent: i === 2 });
      }
    }
  }

  function spawnSparks(x, y, count = 6, accent = false) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 5.2;
      sparks.push({ x, y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, life: 1, size: 2 + Math.random() * 2.5, accent: accent || Math.random() < 0.25 });
    }
  }

  // ==========================================================================
  // COLLISION & 7-PASS SAT SOLVER
  // ==========================================================================
  function resolveBallVsOBB(ob, cx, cy, w, h, angle, bx, by, moveDx, moveDy, isCrossArm = false) {
    const dx = bx - cx;
    const dy = by - cy;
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

    let nlx = 0; let nly = -1; let overlap = rr;
    if (dist2 > 0.0001) {
      const d = Math.sqrt(dist2);
      nlx = ndx / d; nly = ndy / d;
      overlap = rr - d;
    } else {
      const px = hw - Math.abs(lx);
      const py = hh - Math.abs(ly);
      if (px < py) { nlx = lx >= 0 ? 1 : -1; nly = 0; overlap = px + rr; }
      else { nlx = 0; nly = ly >= 0 ? 1 : -1; overlap = py + rr; }
    }

    const cosW = Math.cos(angle);
    const sinW = Math.sin(angle);
    const nx = nlx * cosW - nly * sinW;
    const ny = nlx * sinW + nly * cosW;

    if (!ob.static) {
      const spd = Math.hypot(moveDx, moveDy);
      const push = (4.6 + Math.min(18, spd * 0.65)) / ob.mass;
      ob.vx += (-nx * push + (moveDx * 0.36) / ob.mass);
      ob.vy += (-ny * push + (moveDy * 0.36) / ob.mass);
      const wx = clx * cosW - cly * sinW;
      const wy = clx * sinW + cly * cosW;
      const torque = (wx * -ny - wy * -nx) * 0.0012 * push;
      ob.va += isCrossArm ? torque * 1.45 : torque;
      ob.x -= nx * (overlap * 0.9);
      ob.y -= ny * (overlap * 0.9);
      ob.flash = 1.0;

      if (spd > 7) {
        spawnSparks(cx + wx, cy + wy, spd > 22 ? 7 : 4, ob.accent);
        shakeAmp = Math.min(5, shakeAmp + spd * 0.07);
        playThwack(Math.min(1, spd / 30));
      }
    } else {
      spawnSparks(bx - nx * rr, by - ny * rr, 3, true);
    }
    return true;
  }

  function obbHitsMac(cx, cy, w, h, angle) {
    const r = mac.h * 0.42;
    const pts = [[mac.x - mac.w * 0.28, mac.y], [mac.x, mac.y], [mac.x + mac.w * 0.28, mac.y]];
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const hw = w * 0.5;
    const hh = h * 0.5;
    let minD = Infinity;
    for (const [px, py] of pts) {
      const dx = px - cx;
      const dy = py - cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const clx = Math.max(-hw, Math.min(hw, lx));
      const cly = Math.max(-hh, Math.min(hh, ly));
      const d = Math.hypot(lx - clx, ly - cly) - r;
      if (d < minD) minD = d;
    }
    return minD;
  }

  function getOBBCorners(ob) {
    const cos = Math.cos(ob.angle);
    const sin = Math.sin(ob.angle);
    const hw = ob.w * 0.5 + MIN_SEP * 0.5;
    const hh = ob.h * 0.5 + MIN_SEP * 0.5;
    const ux = cos * hw; const uy = sin * hw;
    const vx = -sin * hh; const vy = cos * hh;
    return {
      axes: [[cos, sin], [-sin, cos]],
      pts: [[ob.x - ux - vx, ob.y - uy - vy], [ob.x + ux - vx, ob.y + uy - vy], [ob.x + ux + vx, ob.y + uy + vy], [ob.x - ux + vx, ob.y - uy + vy]],
    };
  }

  function applyPairResponse(a, b, nx, ny, overlap) {
    const invA = a.static ? 0 : 1 / a.mass;
    const invB = b.static ? 0 : 1 / b.mass;
    const invSum = invA + invB;
    if (invSum <= 0) return;

    const corr = (overlap * 0.82) / invSum;
    a.x -= nx * corr * invA; a.y -= ny * corr * invA;
    b.x += nx * corr * invB; b.y += ny * corr * invB;

    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const velAlong = rvx * nx + rvy * ny;
    if (velAlong >= 0) return;

    const j = (-(1 + RESTITUTION) * velAlong) / invSum;
    a.vx -= nx * j * invA; a.vy -= ny * j * invA;
    b.vx += nx * j * invB; b.vy += ny * j * invB;

    const tx = -ny; const ty = nx;
    const jt = (-(rvx * tx + rvy * ty) * 0.14) / invSum;
    a.vx -= tx * jt * invA; a.vy -= ty * jt * invA;
    b.vx += tx * jt * invB; b.vy += ty * jt * invB;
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
    const nx = nlx * cosW - nly * sinW;
    const ny = nlx * sinW + nly * cosW;
    if (flip) applyPairResponse(circle, rect, -nx, -ny, overlap);
    else applyPairResponse(rect, circle, nx, ny, overlap);
  }

  function solveOBBVsOBB(a, b) {
    const boxA = getOBBCorners(a);
    const boxB = getOBBCorners(b);
    const axes = [boxA.axes[0], boxA.axes[1], boxB.axes[0], boxB.axes[1]];
    let minOv = Infinity; let bestNx = 0; let bestNy = 1;
    for (let k = 0; k < 4; k++) {
      const ax = axes[k][0]; const ay = axes[k][1];
      let minA = Infinity; let maxA = -Infinity;
      let minB = Infinity; let maxB = -Infinity;
      for (let p = 0; p < 4; p++) {
        const pa = boxA.pts[p][0] * ax + boxA.pts[p][1] * ay;
        const pb = boxB.pts[p][0] * ax + boxB.pts[p][1] * ay;
        if (pa < minA) minA = pa; if (pa > maxA) maxA = pa;
        if (pb < minB) minB = pb; if (pb > maxB) maxB = pb;
      }
      const ov = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (ov <= 0) return;
      if (ov < minOv) { minOv = ov; bestNx = ax; bestNy = ay; }
    }
    if ((b.x - a.x) * bestNx + (b.y - a.y) * bestNy < 0) { bestNx = -bestNx; bestNy = -bestNy; }
    applyPairResponse(a, b, bestNx, bestNy, minOv);
  }

  // ==========================================================================
  // FIXED-TIMESTEP PHYSICS UPDATE
  // ==========================================================================
  function stepPhysics(dt) {
    if (isOver) {
      glitchFlash *= 0.9;
      shakeAmp *= 0.85;
      if (ball.trail.length && Math.random() < 0.35) ball.trail.pop();
      updateSparks();
      return;
    }

    const scrollStep = baseSpeed * dt;
    scrollDist += scrollStep;
    score += scrollStep * 0.085;
    const nextLv = 1 + Math.floor(score / 110);
    if (nextLv > level) {
      level = nextLv;
      baseSpeed = Math.min(285, 112 + (level - 1) * 16);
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
      spawnWave(waveCount, -96);
      nextWaveY = Math.max(280, 420 - level * 12);
    }

    mac.bobPhase += dt * 3.1;
    mac.y = 526 + Math.sin(mac.bobPhase) * 4;

    // Smooth responsive squash ball follow in logical units
    ball.px = ball.x;
    ball.py = ball.y;
    const follow = 0.52;
    const rawDx = (ball.tx - ball.x) * follow;
    const rawDy = (ball.ty - ball.y) * follow;
    const rawDist = Math.hypot(rawDx, rawDy);
    const maxStep = 52;
    const kScale = rawDist > maxStep ? maxStep / rawDist : 1;
    const moveDx = rawDx * kScale;
    const moveDy = rawDy * kScale;
    const moveDist = Math.hypot(moveDx, moveDy);

    const subSteps = Math.max(1, Math.min(8, Math.ceil(moveDist / 9)));
    const svx = moveDx / subSteps;
    const svy = moveDy / subSteps;
    const struck = new Set();

    for (let s = 1; s <= subSteps; s++) {
      const bx = ball.px + svx * s;
      const by = ball.py + svy * s;
      for (const ob of obstacles) {
        if (struck.has(ob)) continue;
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
          const d = Math.hypot(dx, dy);
          const minD = ball.r + ob.r;
          if (d < minD && d > 0.001) {
            const nx = dx / d; const ny = dy / d;
            const spd = Math.hypot(moveDx, moveDy);
            const push = (4.6 + Math.min(18, spd * 0.62)) / ob.mass;
            ob.vx += -nx * push + (moveDx * 0.34) / ob.mass;
            ob.vy += -ny * push + (moveDy * 0.34) / ob.mass;
            ob.x -= nx * (minD - d); ob.y -= ny * (minD - d);
            ob.flash = 1.0;
            if (spd > 7) { spawnSparks(ob.x + nx * ob.r, ob.y + ny * ob.r, 5, ob.accent); playThwack(Math.min(1, spd / 28)); }
            hit = true;
          }
        }
        if (hit) struck.add(ob);
      }
    }

    ball.x = Math.max(ball.r, Math.min(LW - ball.r, ball.px + moveDx));
    ball.y = Math.max(ball.r, Math.min(LH - ball.r, ball.py + moveDy));
    ball.trail.unshift({ x: ball.x, y: ball.y });
    if (ball.trail.length > 9) ball.trail.pop();

    // Integrate obstacles & check Mac collision
    let nearest = Infinity;
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const ob = obstacles[i];
      ob.y += scrollStep;
      if (!ob.static) {
        ob.x += ob.vx * dt * 28;
        ob.y += ob.vy * dt * 28;
        ob.angle += ob.va * dt;
        ob.vx *= 0.962;
        ob.vy *= 0.962;
        if (ob.shape !== 'cross') ob.va *= 0.975;
      }
      if (ob.flash > 0.01) ob.flash *= 0.84;

      let d = Infinity;
      if (ob.shape === 'rect' || ob.shape === 'spikewall') d = obbHitsMac(ob.x, ob.y, ob.w, ob.h, ob.angle);
      else if (ob.shape === 'cross') d = Math.min(obbHitsMac(ob.x, ob.y, ob.armLen * 2, ob.armThick, ob.angle), obbHitsMac(ob.x, ob.y, ob.armThick, ob.armLen * 2, ob.angle));
      else if (ob.shape === 'circle') d = Math.hypot(mac.x - ob.x, mac.y - ob.y) - (ob.r + mac.h * 0.42);

      if (d < nearest) nearest = d;
      if (d <= 0) { triggerGameOver(); return; }
      if (ob.y > LH + 220 || ob.x < -280 || ob.x > LW + 280) obstacles.splice(i, 1);
    }

    // 7-pass SAT rigid-body separation solver
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      for (let i = 0; i < obstacles.length; i++) {
        const a = obstacles[i];
        if (a.shape === 'cross') continue;
        for (let j = i + 1; j < obstacles.length; j++) {
          const b = obstacles[j];
          if (b.shape === 'cross' || (a.static && b.static)) continue;
          const rA = a.shape === 'circle' ? a.r : Math.hypot(a.w, a.h) * 0.5;
          const rB = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) * 0.5;
          const dx = b.x - a.x; const dy = b.y - a.y;
          if (dx * dx + dy * dy > (rA + rB + MIN_SEP) ** 2) continue;

          if (a.shape === 'circle' && b.shape === 'circle') {
            const dist = Math.hypot(dx, dy);
            const minD = a.r + b.r + MIN_SEP;
            if (dist < minD && dist > 0.0001) applyPairResponse(a, b, dx / dist, dy / dist, minD - dist);
          } else if (a.shape === 'circle') solveCircleVsOBB(a, b, true);
          else if (b.shape === 'circle') solveCircleVsOBB(b, a, false);
          else solveOBBVsOBB(a, b);
        }
      }
    }

    const targetWarn = nearest < 84 ? Math.max(0, 1 - nearest / 84) : 0;
    warningAlpha += (targetWarn - warningAlpha) * 0.22;
    shakeAmp *= 0.84;
    updateSparks();
    updateHud();
  }

  function updateSparks() {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.x += p.vx; p.y += p.vy;
      p.vx *= 0.94; p.vy *= 0.94;
      p.life -= 0.042;
      if (p.life <= 0) sparks.splice(i, 1);
    }
  }

  function triggerGameOver() {
    isOver = true;
    glitchFlash = 1.0;
    shakeAmp = 14;
    spawnSparks(mac.x, mac.y, 30, true);
    playCrash();

    overlay.classList.add('is-game-over');
    overTitle.textContent = `MAC DAMAGED // LV ${String(level).padStart(2, '0')}`;
    overStats.textContent = `SCORE: ${String(Math.floor(score)).padStart(4, '0')} | BEST: ${String(bestScore).padStart(4, '0')}`;
    overBestBadge.classList.toggle('is-shown', newBestFlag);
    overPanel.classList.add('is-shown');
    updateHud();
  }

  // ==========================================================================
  // RENDER (Pure 400×700 logical coordinates)
  // ==========================================================================
  function drawCourtBackground() {
    ctx.fillStyle = '#0D0D0D';
    ctx.fillRect(0, 0, LW, LH);

    const cellH = 220;
    const off = scrollDist % cellH;
    const cx = LW * 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(243, 242, 238, 0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, 0); ctx.lineTo(16, LH);
    ctx.moveTo(LW - 16, 0); ctx.lineTo(LW - 16, LH);
    ctx.moveTo(cx, 0); ctx.lineTo(cx, LH);
    ctx.stroke();

    for (let y = off - cellH; y < LH + cellH; y += cellH) {
      ctx.strokeStyle = 'rgba(243, 242, 238, 0.075)';
      ctx.beginPath(); ctx.moveTo(16, y); ctx.lineTo(LW - 16, y); ctx.stroke();
      ctx.strokeRect(16, y, 76, 76);
      ctx.strokeRect(LW - 92, y, 76, 76);
      ctx.strokeStyle = 'rgba(255, 59, 0, 0.28)';
      ctx.beginPath();
      ctx.moveTo(cx - 10, y); ctx.lineTo(cx + 10, y);
      ctx.moveTo(cx, y); ctx.lineTo(cx, y + 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMacBook() {
    ctx.save();
    ctx.translate(mac.x, mac.y);
    if (warningAlpha > 0.04) {
      const pulse = 0.7 + 0.3 * Math.sin(performance.now() * 0.02);
      ctx.strokeStyle = `rgba(255, 59, 0, ${(warningAlpha * pulse).toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, mac.w * 0.76 + warningAlpha * 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const hw = mac.w * 0.5;
    const hh = mac.h * 0.5;
    ctx.fillStyle = isOver ? 'rgba(255, 59, 0, 0.28)' : 'rgba(243, 242, 238, 0.08)';
    ctx.strokeStyle = isOver ? '#FF3B00' : '#F3F2EE';
    ctx.lineWidth = 1.8;
    ctx.fillRect(-hw * 0.84, -hh, hw * 1.68, hh * 1.48);
    ctx.strokeRect(-hw * 0.84, -hh, hw * 1.68, hh * 1.48);

    ctx.fillStyle = isOver ? '#FF3B00' : 'rgba(243, 242, 238, 0.58)';
    ctx.fillRect(-hw * 0.62, -hh + 5, hw * 0.64, 2);
    ctx.fillRect(-hw * 0.62, -hh + 9, hw * 0.4, 1.8);

    ctx.fillStyle = isOver ? '#FF3B00' : '#F3F2EE';
    ctx.beginPath();
    ctx.moveTo(-hw, hh * 0.56);
    ctx.lineTo(hw, hh * 0.56);
    ctx.lineTo(hw * 0.9, hh * 0.96);
    ctx.lineTo(-hw * 0.9, hh * 0.96);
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
        ctx.lineWidth = 2.2;
        ctx.strokeRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
      } else if (ob.shape === 'circle') {
        ctx.fillStyle = fill;
        ctx.beginPath(); ctx.arc(0, 0, ob.r, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = 2.2; ctx.stroke();
      } else if (ob.shape === 'cross') {
        ctx.fillStyle = fill;
        ctx.lineWidth = 2.2;
        ctx.fillRect(-ob.armLen, -ob.armThick * 0.5, ob.armLen * 2, ob.armThick);
        ctx.strokeRect(-ob.armLen, -ob.armThick * 0.5, ob.armLen * 2, ob.armThick);
        ctx.fillRect(-ob.armThick * 0.5, -ob.armLen, ob.armThick, ob.armLen * 2);
        ctx.strokeRect(-ob.armThick * 0.5, -ob.armLen, ob.armThick, ob.armLen * 2);
        ctx.fillStyle = '#0D0D0D';
        ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
      } else if (ob.shape === 'spikewall') {
        ctx.fillStyle = '#F3F2EE';
        ctx.fillRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        ctx.lineWidth = 2.2; ctx.strokeRect(-ob.w * 0.5, -ob.h * 0.5, ob.w, ob.h);
        const spikes = 7;
        const step = ob.h / spikes;
        const dir = ob.side === 'left' ? 1 : -1;
        const edgeX = ob.side === 'left' ? ob.w * 0.5 : -ob.w * 0.5;
        ctx.lineWidth = 1.8;
        for (let i = 0; i < spikes; i++) {
          const sy = -ob.h * 0.5 + i * step;
          ctx.fillStyle = '#FF3B00';
          ctx.beginPath();
          ctx.moveTo(edgeX, sy + 2);
          ctx.lineTo(edgeX + dir * 15, sy + step * 0.5);
          ctx.lineTo(edgeX, sy + step - 2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  function drawSquashBall() {
    for (let i = ball.trail.length - 1; i >= 1; i--) {
      const pt = ball.trail[i];
      const t = 1 - i / ball.trail.length;
      ctx.fillStyle = i < 4 ? `rgba(255, 59, 0, ${(t * 0.36).toFixed(3)})` : `rgba(243, 242, 238, ${(t * 0.2).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, ball.r * (0.42 + t * 0.48), 0, Math.PI * 2); ctx.fill();
    }
    ctx.save();
    ctx.translate(ball.x, ball.y);
    ctx.fillStyle = '#141414';
    ctx.strokeStyle = '#F3F2EE';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, ball.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#FFCC00';
    ctx.beginPath(); ctx.arc(-3.5, -3.5, 2.3, 0, Math.PI * 2); ctx.arc(3.2, -3.5, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawSparks() {
    for (const p of sparks) {
      ctx.fillStyle = p.accent ? `rgba(255, 59, 0, ${p.life.toFixed(2)})` : `rgba(243, 242, 238, ${p.life.toFixed(2)})`;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
    }
  }

  function render() {
    ctx.save();
    if (shakeAmp > 0.2) ctx.translate((Math.random() - 0.5) * shakeAmp, (Math.random() - 0.5) * shakeAmp);
    drawCourtBackground();
    drawObstacles();
    drawMacBook();
    drawSquashBall();
    drawSparks();
    if (glitchFlash > 0.04) {
      ctx.fillStyle = `rgba(255, 59, 0, ${(glitchFlash * 0.42).toFixed(2)})`;
      ctx.fillRect(0, 0, LW, LH);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = `rgba(243, 242, 238, ${(glitchFlash * 0.6).toFixed(2)})`;
        ctx.fillRect(0, Math.random() * LH, LW, 2 + Math.random() * 5);
      }
    }
    ctx.restore();
  }

  // ==========================================================================
  // UNIFIED POINTER EVENTS (1:1 Mouse / -50 logical unit Touch Offset)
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

  function updateBallTarget(e) {
    if (!isOpen || isOver) return;
    const rect = canvas.getBoundingClientRect();
    const lx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * LW;
    const ly = ((e.clientY - rect.top) / Math.max(1, rect.height)) * LH;
    const touchOffset = e.pointerType === 'touch' ? -50 : 0;
    ball.tx = Math.max(ball.r, Math.min(LW - ball.r, lx));
    ball.ty = Math.max(ball.r, Math.min(LH - ball.r, ly + touchOffset));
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
    document.body.classList.add('is-modal-open', 'in-game');
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
    // Wait one frame so shell layout rect is final before sizing DPR canvas
    requestAnimationFrame(() => {
      resize();
      resetRun();
      syncSoundUi();
      lastTime = 0;
      accTime = 0;
      rafId = requestAnimationFrame(loop);
    });
  }

  function closeGame() {
    if (!isOpen) return;
    isOpen = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    overlay.classList.remove('is-open', 'is-game-over');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('in-game', 'is-modal-open');
  }

  window.addEventListener('resize', () => { if (isOpen) resize(); });
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    updateBallTarget(e);
  });
  canvas.addEventListener('pointermove', updateBallTarget);
  canvas.addEventListener('pointerup', () => {});
  window.addEventListener('keydown', onKeyDown, true);

  exitBtn.addEventListener('click', closeGame);
  backBtn.addEventListener('click', closeGame);
  retryBtn.addEventListener('click', resetRun);
  if (soundBtn) {
    soundBtn.addEventListener('click', () => {
      if (window.__ggPortfolio && window.__ggPortfolio.toggleSound) window.__ggPortfolio.toggleSound();
      syncSoundUi();
    });
  }

  window.ProtectTheMac = { open: openGame, close: closeGame };
})();
