/* ==========================================================================
   Glow Breaker — script.js
   Vanilla JS canvas arcade game · keyboard, mouse & touch, WebAudio, localStorage
   ========================================================================== */

(() => {
  "use strict";

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));
  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const pad2 = (n) => String(n).padStart(2, "0");
  const padScore = (n) => String(Math.max(0, Math.round(n))).padStart(6, "0");
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ------------------------------------------------------------------ *
   * 1. Constants
   * ------------------------------------------------------------------ */
  const W = 800;
  const H = 600;
  const PADDLE_BASE_W = 112;
  const PADDLE_H = 14;
  const PADDLE_Y = 548;
  const PADDLE_KEY_SPEED = 760;
  const BALL_R = 8;
  const MAX_LIVES = 3;
  const BRICK = { w: 62, h: 24, gapX: 6, gapY: 8, startX: 29, startY: 64, rows: 7, cols: 11 };
  const COLORS = ["#ff2e97", "#22e6ff", "#ffe66d", "#b388ff", "#5cffb0", "#ff8a4c"];
  const SCORES_KEY = "glowbreaker-scores-v1";
  const SOUND_KEY = "glowbreaker-sound-v1";

  const WAVE_ROWS = [
    ".XX.XXX.XX.",
    "XXXXXXXXXXX",
    "XX.XXXXX.XX",
    ".X.XXXXX.X.",
    "XX.XXXXX.XX",
    "XXXXXXXXXXX",
  ];

  const patternFns = [
    (r, c) => r < 5 && !(r === 4 && (c === 0 || c === 10)),
    (r, c) => r < 6 && (r + c) % 2 === 0,
    (r, c) => Math.abs(r - 3) + Math.abs(c - 5) <= 5,
    (r, c) => r < 6 && (c <= 3 || c >= 7) && !(r === 5 && (c === 0 || c === 10)),
    null, // wave template (index 4)
  ];

  const shouldPlaceBrick = (patternIndex, r, c) => {
    const p = ((patternIndex % patternFns.length) + patternFns.length) % patternFns.length;
    if (p === 4) return Boolean(WAVE_ROWS[r] && WAVE_ROWS[r][c] === "X");
    return patternFns[p](r, c);
  };

  /* ------------------------------------------------------------------ *
   * 2. DOM references
   * ------------------------------------------------------------------ */
  const canvas = $("#game-canvas");
  const ctx = canvas.getContext("2d");
  const gameFrame = $("#game-frame");
  const overlay = $("#game-overlay");
  const overlayCard = $("#overlay-card");
  const hudScore = $("#hud-score");
  const hudHigh = $("#hud-high");
  const hudLevel = $("#hud-level");
  const hudLives = $("#hud-lives");
  const pauseBtn = $("#pause-btn");
  const restartBtn = $("#restart-btn");
  const touchLeft = $("#touch-left");
  const touchRight = $("#touch-right");
  const soundToggle = $("#sound-toggle");
  const soundLabel = $("#sound-label");
  const scoreList = $("#leaderboard-list");
  const clearScoresBtn = $("#clear-scores");
  const toastEl = $("#toast");

  /* ------------------------------------------------------------------ *
   * 3. Canvas resolution
   * ------------------------------------------------------------------ */
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);

  /* ------------------------------------------------------------------ *
   * 4. Storage: leaderboard + sound preference
   * ------------------------------------------------------------------ */
  const loadLeaderboard = () => {
    try {
      const raw = JSON.parse(window.localStorage.getItem(SCORES_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((entry) => entry && Number.isFinite(Number(entry.score)) && Number(entry.score) > 0)
        .map((entry) => ({
          id: typeof entry.id === "string" ? entry.id : `run-${Math.random().toString(36).slice(2, 8)}`,
          score: Math.max(0, Math.round(Number(entry.score))),
          level: Math.max(1, Math.round(Number(entry.level) || 1)),
          ts: Number.isFinite(Number(entry.ts)) ? Number(entry.ts) : Date.now(),
        }))
        .sort((a, b) => b.score - a.score || a.ts - b.ts)
        .slice(0, 5);
    } catch {
      return [];
    }
  };

  const persistLeaderboard = () => {
    try {
      window.localStorage.setItem(SCORES_KEY, JSON.stringify(leaderboard));
    } catch {
      /* Storage unavailable — the in-memory leaderboard still works. */
    }
  };

  let leaderboard = loadLeaderboard();
  let storedHighScore = leaderboard[0]?.score || 0;

  let soundOn = true;
  try {
    soundOn = window.localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    soundOn = true;
  }

  /* ------------------------------------------------------------------ *
   * 5. Audio (WebAudio synth — no files)
   * ------------------------------------------------------------------ */
  let audioCtx = null;

  const ensureAudio = () => {
    if (!soundOn) return null;
    try {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtor) return null;
        audioCtx = new AudioCtor();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  };

  const playTone = (freq, dur = 0.08, type = "square", vol = 0.04, endFreq = null, delay = 0) => {
    if (!soundOn) return;
    const ac = ensureAudio();
    if (!ac) return;
    try {
      const t0 = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(vol, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch {
      /* Ignore audio scheduling errors. */
    }
  };

  const sfx = {
    wall: () => playTone(560, 0.03, "sine", 0.02),
    paddle: () => playTone(240, 0.06, "triangle", 0.055, 180),
    hit: (row = 0) => {
      const r = 6 - clamp(row, 0, 6);
      playTone(330 + r * 30, 0.055, "square", 0.032, 440 + r * 34);
    },
    strongHit: (row = 0) => {
      const r = 6 - clamp(row, 0, 6);
      playTone(210 + r * 22, 0.06, "sawtooth", 0.028, 300 + r * 24);
    },
    break: (row = 0) => {
      const r = 6 - clamp(row, 0, 6);
      playTone(520 + r * 46, 0.075, "square", 0.036, 880 + r * 40);
      playTone(760 + r * 46, 0.06, "triangle", 0.02, 1100 + r * 40, 0.03);
    },
    lose: () => playTone(320, 0.36, "sawtooth", 0.045, 68),
    levelClear: () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        playTone(freq, 0.16, "triangle", 0.05, null, i * 0.09);
      });
    },
    start: () => {
      [392, 523.25, 659.25].forEach((freq, i) => {
        playTone(freq, 0.1, "square", 0.035, null, i * 0.07);
      });
    },
    gameOver: () => {
      [392, 329.63, 261.63, 196].forEach((freq, i) => {
        playTone(freq, 0.28, "sawtooth", 0.04, freq * 0.8, i * 0.13);
      });
    },
    pause: () => playTone(440, 0.07, "triangle", 0.04, 330),
    resume: () => playTone(330, 0.07, "triangle", 0.04, 440),
  };

  const syncSoundUI = () => {
    soundToggle.classList.toggle("is-off", !soundOn);
    soundToggle.setAttribute("aria-pressed", String(soundOn));
    soundToggle.setAttribute("aria-label", soundOn ? "Mute game sound" : "Turn game sound on");
    soundLabel.textContent = soundOn ? "Sound on" : "Sound off";
  };

  soundToggle.addEventListener("click", () => {
    soundOn = !soundOn;
    try {
      window.localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off");
    } catch {
      /* ignore */
    }
    syncSoundUI();
    if (soundOn) {
      ensureAudio();
      playTone(660, 0.08, "triangle", 0.05, 880);
    }
  });

  /* ------------------------------------------------------------------ *
   * 6. Pre-rendered background
   * ------------------------------------------------------------------ */
  const bgCanvas = document.createElement("canvas");
  bgCanvas.width = Math.round(W * DPR);
  bgCanvas.height = Math.round(H * DPR);
  const bgCtx = bgCanvas.getContext("2d");
  bgCtx.setTransform(DPR, 0, 0, DPR, 0, 0);

  const paintBackground = () => {
    const g = bgCtx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#060316");
    g.addColorStop(0.55, "#110827");
    g.addColorStop(1, "#080417");
    bgCtx.fillStyle = g;
    bgCtx.fillRect(0, 0, W, H);

    const glow = bgCtx.createRadialGradient(400, 680, 30, 400, 680, 460);
    glow.addColorStop(0, "rgba(255,46,151,.3)");
    glow.addColorStop(0.55, "rgba(139,92,246,.1)");
    glow.addColorStop(1, "rgba(255,46,151,0)");
    bgCtx.fillStyle = glow;
    bgCtx.fillRect(0, 180, W, 420);

    // Stars
    let seed = 20261228;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 95; i += 1) {
      const x = rand() * W;
      const y = rand() * H * 0.72;
      const r = 0.6 + rand() * 1.4;
      bgCtx.globalAlpha = 0.18 + rand() * 0.55;
      bgCtx.fillStyle = i % 6 === 0 ? "#22e6ff" : i % 9 === 0 ? "#ff8ac5" : "#ffffff";
      bgCtx.beginPath();
      bgCtx.arc(x, y, r, 0, Math.PI * 2);
      bgCtx.fill();
    }
    bgCtx.globalAlpha = 1;

    // Synthwave sun
    const sunCx = 400;
    const sunCy = 326;
    const sunR = 128;
    const sunG = bgCtx.createLinearGradient(0, sunCy - sunR, 0, sunCy + sunR);
    sunG.addColorStop(0, "#ffe66d");
    sunG.addColorStop(0.5, "#ff8a4c");
    sunG.addColorStop(1, "#ff2e97");

    bgCtx.save();
    bgCtx.globalAlpha = 0.52;
    bgCtx.fillStyle = sunG;
    bgCtx.beginPath();
    bgCtx.arc(sunCx, sunCy, sunR, 0, Math.PI * 2);
    bgCtx.fill();
    bgCtx.restore();

    // Sun slits
    bgCtx.fillStyle = "#0c0622";
    [
      [sunCy + 6, 5],
      [sunCy + 24, 7],
      [sunCy + 44, 9],
      [sunCy + 66, 11],
      [sunCy + 90, 13],
    ].forEach(([sy, sh]) => {
      const mid = sy + sh / 2 - sunCy;
      const half = Math.sqrt(Math.max(0, sunR * sunR - mid * mid));
      bgCtx.fillRect(sunCx - half, sy, half * 2, sh);
    });

    // Horizon + grid
    const horizon = 468;
    const hz = bgCtx.createLinearGradient(0, 0, W, 0);
    hz.addColorStop(0, "rgba(34,230,255,0)");
    hz.addColorStop(0.5, "rgba(34,230,255,.55)");
    hz.addColorStop(1, "rgba(255,46,151,0)");
    bgCtx.fillStyle = hz;
    bgCtx.fillRect(0, horizon, W, 2);

    bgCtx.save();
    bgCtx.lineWidth = 1;
    for (let i = -10; i <= 10; i += 1) {
      bgCtx.strokeStyle = "rgba(34,230,255,.2)";
      bgCtx.beginPath();
      bgCtx.moveTo(400 + i * 20, horizon);
      bgCtx.lineTo(400 + i * 108, H + 24);
      bgCtx.stroke();
    }
    [484, 506, 536, 574, 618].forEach((y, index) => {
      bgCtx.strokeStyle = `rgba(255,46,151,${(0.1 + index * 0.05).toFixed(2)})`;
      bgCtx.beginPath();
      bgCtx.moveTo(0, y);
      bgCtx.lineTo(W, y);
      bgCtx.stroke();
    });
    bgCtx.restore();

    // Vignette
    const vignette = bgCtx.createRadialGradient(400, 300, 170, 400, 300, 540);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,.6)");
    bgCtx.fillStyle = vignette;
    bgCtx.fillRect(0, 0, W, H);
  };

  paintBackground();

  /* ------------------------------------------------------------------ *
   * 7. Game state
   * ------------------------------------------------------------------ */
  let state = "ready"; // ready | playing | paused | levelclear | gameover
  let score = 0;
  let level = 1;
  let lives = MAX_LIVES;
  let bricks = [];
  let particles = [];
  let floaters = [];
  let shake = 0;
  let autoLaunch = 0;
  let gameTime = 0;
  let lastFrame = 0;

  const paddle = {
    x: (W - PADDLE_BASE_W) / 2,
    targetX: (W - PADDLE_BASE_W) / 2,
    w: PADDLE_BASE_W,
    h: PADDLE_H,
    y: PADDLE_Y,
    flash: 0,
  };

  const ball = {
    x: W / 2,
    y: PADDLE_Y - BALL_R - 1,
    vx: 0,
    vy: 0,
    r: BALL_R,
    trail: [],
  };

  const keys = { left: false, right: false };
  const touchDir = { left: false, right: false };
  let dragActive = false;

  /* ------------------------------------------------------------------ *
   * 8. Helpers: drawing primitives, brick sprites, particles
   * ------------------------------------------------------------------ */
  const roundRectPath = (c, x, y, w, h, r) => {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  };

  const BRICK_PAD = 16;
  const brickSprites = new Map();

  const getBrickSprite = (color, strong) => {
    const key = `${color}-${strong ? "strong" : "normal"}`;
    if (brickSprites.has(key)) return brickSprites.get(key);

    const sprite = document.createElement("canvas");
    sprite.width = Math.round((BRICK.w + BRICK_PAD * 2) * DPR);
    sprite.height = Math.round((BRICK.h + BRICK_PAD * 2) * DPR);
    const g = sprite.getContext("2d");
    g.setTransform(DPR, 0, 0, DPR, 0, 0);

    const x = BRICK_PAD;
    const y = BRICK_PAD;
    const w = BRICK.w;
    const h = BRICK.h;

    g.save();
    g.shadowColor = color;
    g.shadowBlur = 14;
    g.fillStyle = color;
    roundRectPath(g, x, y, w, h, 6);
    g.fill();
    g.restore();

    g.save();
    roundRectPath(g, x, y, w, h, 6);
    g.clip();
    g.fillStyle = "rgba(255,255,255,.3)";
    g.fillRect(x, y, w, 8);
    g.fillStyle = "rgba(0,0,0,.16)";
    g.fillRect(x, y + h - 6, w, 6);
    g.restore();

    g.strokeStyle = "rgba(255,255,255,.42)";
    g.lineWidth = 1.2;
    roundRectPath(g, x + 1, y + 1, w - 2, h - 2, 5);
    g.stroke();

    if (strong) {
      g.strokeStyle = "rgba(255,255,255,.88)";
      g.lineWidth = 1.8;
      roundRectPath(g, x + 5, y + 5, w - 10, h - 10, 3);
      g.stroke();
    }

    brickSprites.set(key, sprite);
    return sprite;
  };

  const spawnBrickParticles = (brick, count) => {
    for (let i = 0; i < count; i += 1) {
      particles.push({
        x: brick.x + Math.random() * brick.w,
        y: brick.y + Math.random() * brick.h,
        vx: (Math.random() - 0.5) * 260,
        vy: (Math.random() - 0.5) * 220 - 60,
        life: 0.42 + Math.random() * 0.38,
        maxLife: 0.8,
        size: 3 + Math.random() * 5,
        color: Math.random() < 0.25 ? "#ffffff" : brick.color,
      });
    }
  };

  const spawnParticles = (x, y, color, count = 10, speed = 200) => {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.8);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * sp,
        vy: Math.sin(angle) * sp - 40,
        life: 0.45 + Math.random() * 0.4,
        maxLife: 0.85,
        size: 2.5 + Math.random() * 4,
        color,
      });
    }
  };

  const spawnFloater = (x, y, text, color = "#ffffff") => {
    floaters.push({ x: clamp(x, 56, W - 56), y, text, color, life: 0.8, maxLife: 0.8 });
  };

  const updateEffects = (dt) => {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += 300 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = floaters.length - 1; i >= 0; i -= 1) {
      const f = floaters[i];
      f.life -= dt;
      if (f.life <= 0) {
        floaters.splice(i, 1);
        continue;
      }
      f.y -= 32 * dt;
    }
  };

  /* ------------------------------------------------------------------ *
   * 9. Level building + ball + physics
   * ------------------------------------------------------------------ */
  const buildLevel = (levelNum) => {
    const patternIndex = levelNum - 1;
    bricks = [];

    for (let r = 0; r < BRICK.rows; r += 1) {
      for (let c = 0; c < BRICK.cols; c += 1) {
        if (!shouldPlaceBrick(patternIndex, r, c)) continue;

        const strong = levelNum >= 3 && (r + c + levelNum) % 5 === 0;
        const hp = strong ? 2 : 1;
        bricks.push({
          x: BRICK.startX + c * (BRICK.w + BRICK.gapX),
          y: BRICK.startY + r * (BRICK.h + BRICK.gapY),
          w: BRICK.w,
          h: BRICK.h,
          hp,
          maxHp: hp,
          color: COLORS[(r + levelNum) % COLORS.length],
          alive: true,
          flash: 0,
          row: r,
          col: c,
        });
      }
    }
  };

  const resetBall = (delay = 0.7) => {
    paddle.x = (W - paddle.w) / 2;
    paddle.targetX = paddle.x;
    paddle.flash = 0;

    ball.x = W / 2;
    ball.y = paddle.y - ball.r - 1;
    ball.vx = 0;
    ball.vy = 0;
    ball.trail = [];
    autoLaunch = delay;
  };

  const launchBall = () => {
    if (state !== "playing") return;
    const speed = Math.min(640, 360 + (level - 1) * 26);
    const dir = Math.random() < 0.5 ? -1 : 1;
    const angle = 0.34 + Math.random() * 0.42; // 19°–43° off vertical
    ball.vx = Math.sin(angle) * speed * dir;
    ball.vy = -Math.cos(angle) * speed;
    autoLaunch = 0;
    ball.trail = [];
  };

  const stepBall = (dt) => {
    const b = ball;
    const prevX = b.x;
    const prevY = b.y;

    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // Side + top walls
    if (b.x - b.r < 0) {
      b.x = b.r;
      b.vx = Math.abs(b.vx);
      sfx.wall();
    } else if (b.x + b.r > W) {
      b.x = W - b.r;
      b.vx = -Math.abs(b.vx);
      sfx.wall();
    }
    if (b.y - b.r < 0) {
      b.y = b.r;
      b.vy = Math.abs(b.vy);
      sfx.wall();
    }

    // Paddle
    const p = paddle;
    if (
      b.vy > 0 &&
      b.y + b.r >= p.y &&
      b.y - b.r <= p.y + p.h &&
      b.x + b.r >= p.x &&
      b.x - b.r <= p.x + p.w
    ) {
      const rel = clamp((b.x - (p.x + p.w / 2)) / (p.w / 2), -1, 1);
      const angle = rel * 1.07;
      const speed = Math.min(690, Math.hypot(b.vx, b.vy) * 1.012 + 2);
      b.vx = Math.sin(angle) * speed;
      b.vy = -Math.cos(angle) * speed;
      b.y = p.y - b.r - 0.6;
      p.flash = 1;
      shake = Math.max(shake, 1.6);
      sfx.paddle();

      for (let i = 0; i < 5; i += 1) {
        particles.push({
          x: b.x + (Math.random() - 0.5) * 24,
          y: p.y,
          vx: (Math.random() - 0.5) * 130,
          vy: -Math.random() * 90,
          life: 0.3,
          maxLife: 0.3,
          size: 2.4,
          color: "#8cf6ff",
        });
      }
    }

    // Bricks
    for (let i = 0; i < bricks.length; i += 1) {
      const br = bricks[i];
      if (!br.alive) continue;

      const closestX = clamp(b.x, br.x, br.x + br.w);
      const closestY = clamp(b.y, br.y, br.y + br.h);
      const dx = b.x - closestX;
      const dy = b.y - closestY;

      if (dx * dx + dy * dy > b.r * b.r) continue;

      const fromSide = prevX + b.r <= br.x + 2.5 || prevX - b.r >= br.x + br.w - 2.5;
      const fromTopBottom = prevY + b.r <= br.y + 2.5 || prevY - b.r >= br.y + br.h - 2.5;

      if (fromSide && !fromTopBottom) {
        b.vx *= -1;
      } else if (fromTopBottom && !fromSide) {
        b.vy *= -1;
      } else {
        const overlapX = Math.min(b.x + b.r - br.x, br.x + br.w - (b.x - b.r));
        const overlapY = Math.min(b.y + b.r - br.y, br.y + br.h - (b.y - b.r));
        if (overlapX < overlapY) b.vx *= -1;
        else b.vy *= -1;
      }

      hitBrick(br);
      break;
    }

    if (state !== "playing") return true;

    // Lost ball
    if (b.y - b.r > H + 26) {
      loseLife();
      return true;
    }

    return false;
  };

  /* ------------------------------------------------------------------ *
   * 10. Scoring, levels & game state transitions
   * ------------------------------------------------------------------ */
  const hitBrick = (br) => {
    br.hp -= 1;
    br.flash = 1;

    if (br.hp <= 0) {
      br.alive = false;
      score += 30;
      spawnBrickParticles(br, 12);
      spawnFloater(br.x + br.w / 2, br.y + 4, "+30", br.color);
      shake = Math.max(shake, 3.6);
      sfx.break(br.row);
    } else {
      score += 10;
      spawnBrickParticles(br, 5);
      spawnFloater(br.x + br.w / 2, br.y + 4, "+10", "#ffffff");
      shake = Math.max(shake, 1.8);
      sfx.strongHit(br.row);
    }

    updateHud();

    if (bricks.every((brick) => !brick.alive)) {
      completeLevel();
    }
  };

  const completeLevel = () => {
    if (state !== "playing") return;
    state = "levelclear";

    const bonus = 100 * level;
    score += bonus;
    updateHud();
    updateControls();
    shake = Math.max(shake, 2.5);
    sfx.levelClear();

    for (let i = 0; i < 28; i += 1) {
      particles.push({
        x: Math.random() * W,
        y: 60 + Math.random() * 180,
        vx: (Math.random() - 0.5) * 190,
        vy: (Math.random() - 0.5) * 170,
        life: 0.9 + Math.random() * 0.5,
        maxLife: 1.4,
        size: 3 + Math.random() * 5,
        color: COLORS[i % COLORS.length],
      });
    }

    showOverlay("levelclear", { bonus });
  };

  const loseLife = () => {
    lives -= 1;
    updateHud();
    shake = 8;
    sfx.lose();
    spawnParticles(ball.x, H - 14, "#ff2e97", 18, 230);

    if (lives <= 0) {
      gameOver();
      return;
    }
    resetBall(0.85);
  };

  const gameOver = () => {
    state = "gameover";
    const prevBest = storedHighScore;
    const isNewHigh = score > prevBest && score > 0;
    let newId = null;

    if (score > 0) {
      newId = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      leaderboard.push({ id: newId, score, level, ts: Date.now() });
      leaderboard.sort((a, b) => b.score - a.score || a.ts - b.ts);
      leaderboard = leaderboard.slice(0, 5);
      storedHighScore = leaderboard[0]?.score || 0;
      persistLeaderboard();
    }

    const highlightIndex = newId ? leaderboard.findIndex((entry) => entry.id === newId) : -1;
    renderLeaderboard(highlightIndex);
    updateHud();
    updateControls();
    sfx.gameOver();
    showOverlay("gameover", { isNewHigh, prevBest });
  };

  const startGame = () => {
    ensureAudio();
    score = 0;
    level = 1;
    lives = MAX_LIVES;
    particles = [];
    floaters = [];
    shake = 0;
    autoLaunch = 0;
    gameTime = 0;
    paddle.w = PADDLE_BASE_W;
    paddle.flash = 0;

    buildLevel(level);
    resetBall(0.7);

    state = "playing";
    hideOverlay();
    updateHud();
    updateControls();
    sfx.start();
    focusCanvas();
  };

  const nextLevel = () => {
    if (state !== "levelclear") return;
    ensureAudio();
    level += 1;
    particles = [];
    floaters = [];
    shake = 0;
    paddle.flash = 0;

    buildLevel(level);
    resetBall(0.75);

    state = "playing";
    hideOverlay();
    updateHud();
    updateControls();
    sfx.start();
    focusCanvas();
  };

  const pauseGame = () => {
    if (state !== "playing") return;
    state = "paused";
    keys.left = false;
    keys.right = false;
    touchDir.left = false;
    touchDir.right = false;
    dragActive = false;
    updateControls();
    sfx.pause();
    showOverlay("paused");
  };

  const resumeGame = () => {
    if (state !== "paused") return;
    ensureAudio();
    state = "playing";
    hideOverlay();
    updateControls();
    sfx.resume();
    focusCanvas();
  };

  /* ------------------------------------------------------------------ *
   * 11. HUD + leaderboard + overlay + controls UI
   * ------------------------------------------------------------------ */
  const updateHud = () => {
    hudScore.textContent = padScore(score);
    hudHigh.textContent = padScore(Math.max(storedHighScore, score));
    hudLevel.textContent = pad2(level);

    hudLives.innerHTML = "";
    for (let i = 0; i < MAX_LIVES; i += 1) {
      const life = document.createElement("span");
      life.className = `life${i < lives ? "" : " is-lost"}`;
      hudLives.appendChild(life);
    }
    hudLives.setAttribute("aria-label", `${Math.max(0, lives)} ${lives === 1 ? "life" : "lives"} left`);
  };

  const updateControls = () => {
    const active = state === "playing" || state === "paused";
    pauseBtn.disabled = !active;
    pauseBtn.textContent = state === "paused" ? "Resume" : "Pause";
  };

  const renderLeaderboard = (highlightIndex = -1) => {
    if (!leaderboard.length) {
      scoreList.innerHTML = `<li class="score-empty">No runs yet. Be the first name on the board.</li>`;
      clearScoresBtn.disabled = true;
      return;
    }

    clearScoresBtn.disabled = false;
    scoreList.innerHTML = leaderboard
      .map((entry, index) => {
        const date = new Date(entry.ts);
        const dateLabel = Number.isNaN(date.getTime())
          ? "—"
          : date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return `<li class="score-row${index === 0 ? " is-top" : ""}${index === highlightIndex ? " is-new" : ""}">
          <span class="score-rank">${pad2(index + 1)}</span>
          <span class="score-points">${padScore(entry.score)}</span>
          <span class="score-meta">Lv ${pad2(entry.level)} · ${dateLabel}</span>
        </li>`;
      })
      .join("");
  };

  const overlayMarkup = {
    ready: () => `
      <p class="overlay-kicker">Insert coin · 1 player</p>
      <h2 class="overlay-title" id="overlay-title">Ready to <span>glow?</span></h2>
      <p class="overlay-text">Clear every brick without dropping the ball. Three lives, endless levels and a high score worth chasing.</p>
      <div class="overlay-buttons">
        <button class="btn-arcade btn-pink" type="button" data-action="start">Start game <span aria-hidden="true">▸</span></button>
      </div>
      <p class="overlay-hint">or press <kbd>Space</kbd> · arrow keys to move</p>`,
    paused: () => `
      <p class="overlay-kicker">Take a breather</p>
      <h2 class="overlay-title" id="overlay-title">Game <span>paused</span></h2>
      <p class="overlay-text">Your paddle will wait. The bricks aren't going anywhere.</p>
      <div class="overlay-buttons">
        <button class="btn-arcade btn-pink" type="button" data-action="resume">Resume <span aria-hidden="true">▸</span></button>
        <button class="btn-arcade btn-cyan" type="button" data-action="restart">Restart</button>
      </div>
      <p class="overlay-hint">Press <kbd>P</kbd> or <kbd>Esc</kbd> to jump back in</p>`,
    levelclear: (data) => `
      <p class="overlay-kicker">Level ${pad2(level)} cleared</p>
      <h2 class="overlay-title" id="overlay-title">Beautifully <span>broken.</span></h2>
      <p class="overlay-text"><strong>+${data.bonus}</strong> clear bonus added to your score.</p>
      <div class="overlay-stats">
        <div><span>Score</span><strong>${padScore(score)}</strong></div>
        <div><span>Lives</span><strong>${lives} / ${MAX_LIVES}</strong></div>
        <div><span>Next up</span><strong>LV ${pad2(level + 1)}</strong></div>
      </div>
      <div class="overlay-buttons">
        <button class="btn-arcade btn-pink" type="button" data-action="next">Next level <span aria-hidden="true">▸</span></button>
      </div>
      <p class="overlay-hint">or press <kbd>Space</kbd></p>`,
    gameover: (data) => `
      <p class="overlay-kicker">Game over</p>
      <h2 class="overlay-title" id="overlay-title">Out of <span>glow.</span></h2>
      ${data.isNewHigh ? `<div><span class="new-high">★ New high score! ★</span></div>` : ""}
      <p class="overlay-text">${
        data.isNewHigh
          ? "You just set a new personal best. Think you can beat it?"
          : "So close. Adjust your angle and take another run at it."
      }</p>
      <div class="overlay-stats">
        <div><span>Score</span><strong>${padScore(score)}</strong></div>
        <div><span>Level</span><strong>${pad2(level)}</strong></div>
        <div><span>Best</span><strong>${padScore(storedHighScore)}</strong></div>
      </div>
      <div class="overlay-buttons">
        <button class="btn-arcade btn-pink" type="button" data-action="start">Play again <span aria-hidden="true">▸</span></button>
      </div>
      <p class="overlay-hint">Press <kbd>Space</kbd> or <kbd>R</kbd></p>`,
  };

  const showOverlay = (kind, data = {}, focusPrimary = true) => {
    overlayCard.innerHTML = overlayMarkup[kind](data);
    overlay.hidden = false;

    if (focusPrimary) {
      const primary = $(".btn-pink", overlayCard) || $("button", overlayCard);
      if (primary) {
        window.requestAnimationFrame(() => {
          if (!overlay.hidden) primary.focus({ preventScroll: true });
        });
      }
    }
  };

  const hideOverlay = () => {
    overlay.hidden = true;
    overlayCard.innerHTML = "";
  };

  const handleAction = (action) => {
    ensureAudio();
    if (action === "start" || action === "restart") startGame();
    else if (action === "resume") resumeGame();
    else if (action === "next") nextLevel();
  };

  overlayCard.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    handleAction(button.dataset.action);
  });

  // Keep Tab focus inside the overlay while it is visible
  overlayCard.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || overlay.hidden) return;
    const focusables = $$("button:not([disabled])", overlayCard);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  /* ------------------------------------------------------------------ *
   * 12. Canvas rendering
   * ------------------------------------------------------------------ */
  const drawBricks = () => {
    for (let i = 0; i < bricks.length; i += 1) {
      const b = bricks[i];
      if (!b.alive) continue;

      const sprite = getBrickSprite(b.color, b.maxHp > 1);
      ctx.drawImage(
        sprite,
        b.x - BRICK_PAD,
        b.y - BRICK_PAD,
        BRICK.w + BRICK_PAD * 2,
        BRICK.h + BRICK_PAD * 2
      );

      // Damaged strong brick: crack
      if (b.maxHp > 1 && b.hp === 1) {
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,.65)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(b.x + b.w * 0.34, b.y + 4);
        ctx.lineTo(b.x + b.w * 0.47, b.y + b.h * 0.55);
        ctx.lineTo(b.x + b.w * 0.38, b.y + b.h - 4);
        ctx.moveTo(b.x + b.w * 0.62, b.y + 5);
        ctx.lineTo(b.x + b.w * 0.55, b.y + b.h * 0.45);
        ctx.stroke();
        ctx.restore();
      }

      // Hit flash
      if (b.flash > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.8, b.flash * 2.2);
        ctx.fillStyle = "#ffffff";
        roundRectPath(ctx, b.x, b.y, b.w, b.h, 6);
        ctx.fill();
        ctx.restore();
      }
    }
  };

  const drawPaddle = () => {
    const p = paddle;

    ctx.save();
    ctx.shadowColor = p.flash > 0 ? "#ffffff" : "#22e6ff";
    ctx.shadowBlur = 20 + p.flash * 14;
    const grad = ctx.createLinearGradient(p.x, 0, p.x + p.w, 0);
    grad.addColorStop(0, "#22e6ff");
    grad.addColorStop(0.5, "#8cf6ff");
    grad.addColorStop(1, "#8b5cf6");
    ctx.fillStyle = grad;
    roundRectPath(ctx, p.x, p.y, p.w, p.h, 7);
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, p.x + 4, p.y + 2.5, p.w - 8, 3, 1.5);
    ctx.fillStyle = "rgba(255,255,255,.6)";
    ctx.fill();
    ctx.restore();

    if (p.flash > 0) {
      ctx.save();
      ctx.globalAlpha = p.flash * 0.55;
      ctx.fillStyle = "#ffffff";
      roundRectPath(ctx, p.x, p.y, p.w, p.h, 7);
      ctx.fill();
      ctx.restore();
    }
  };

  const drawBall = () => {
    const b = ball;
    if (state === "ready" || state === "paused" || state === "gameover") {
      // Still draw the ball (it sits on the paddle or floats mid-air when paused)
    }
    if (b.y > H + 40) return;

    for (let i = 0; i < b.trail.length; i += 1) {
      const t = b.trail[i];
      const a = (i + 1) / b.trail.length;
      ctx.save();
      ctx.globalAlpha = a * 0.28;
      ctx.fillStyle = "#22e6ff";
      ctx.beginPath();
      ctx.arc(t.x, t.y, b.r * a * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.shadowColor = "#22e6ff";
    ctx.shadowBlur = 22;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = "#8cf6ff";
    ctx.beginPath();
    ctx.arc(b.x - b.r * 0.25, b.y - b.r * 0.25, b.r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const drawEffects = () => {
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      ctx.restore();
    }

    ctx.save();
    ctx.font = "800 16px Oxanium, 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let i = 0; i < floaters.length; i += 1) {
      const f = floaters[i];
      ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
      ctx.fillStyle = f.color;
      ctx.shadowColor = f.color;
      ctx.shadowBlur = 8;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  };

  const render = () => {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#060412";
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (shake > 0.2) {
      ctx.translate((Math.random() * 2 - 1) * shake, (Math.random() * 2 - 1) * shake);
    }
    ctx.drawImage(bgCanvas, 0, 0, W, H);
    drawBricks();
    drawEffects();
    drawPaddle();
    drawBall();
    ctx.restore();
  };

  /* ------------------------------------------------------------------ *
   * 13. Update loop
   * ------------------------------------------------------------------ */
  const updatePlaying = (dt) => {
    gameTime += dt;

    // Paddle movement (keyboard, touch buttons, pointer)
    const dir = (keys.right || touchDir.right ? 1 : 0) - (keys.left || touchDir.left ? 1 : 0);
    if (dir !== 0) {
      paddle.targetX += dir * PADDLE_KEY_SPEED * dt;
    }
    paddle.targetX = clamp(paddle.targetX, 0, W - paddle.w);
    paddle.x += (paddle.targetX - paddle.x) * Math.min(1, dt * 22);
    paddle.x = clamp(paddle.x, 0, W - paddle.w);
    paddle.flash = Math.max(0, paddle.flash - dt * 5);

    for (let i = 0; i < bricks.length; i += 1) {
      if (bricks[i].flash > 0) bricks[i].flash = Math.max(0, bricks[i].flash - dt * 5);
    }

    updateEffects(dt);
    shake = Math.max(0, shake - dt * 28);

    // Ball waiting to launch
    if (autoLaunch > 0) {
      autoLaunch -= dt;
      ball.x = paddle.x + paddle.w / 2;
      ball.y = paddle.y - ball.r - 1;
      ball.trail = [];
      if (autoLaunch <= 0) launchBall();
      return;
    }

    // Ball trail
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 11) ball.trail.shift();

    // Sub-stepped physics so fast balls never tunnel through bricks
    const steps = Math.max(1, Math.ceil(dt / (1 / 200)));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      if (state !== "playing") break;
      const ended = stepBall(sdt);
      if (ended) break;
    }
  };

  const loop = (now) => {
    if (!lastFrame) lastFrame = now;
    let dt = (now - lastFrame) / 1000;
    lastFrame = now;
    dt = Math.min(Math.max(dt, 0), 0.04);

    if (state === "playing") updatePlaying(dt);
    render();
    window.requestAnimationFrame(loop);
  };

  /* ------------------------------------------------------------------ *
   * 14. Input: keyboard, pointer, touch controls
   * ------------------------------------------------------------------ */
  const focusCanvas = () => {
    try {
      canvas.focus({ preventScroll: true });
    } catch {
      canvas.focus();
    }
  };

  const canvasXFromClient = (clientX) => {
    const rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * W;
  };

  const movePaddleToClientX = (clientX) => {
    if (state !== "playing") return;
    const x = canvasXFromClient(clientX);
    paddle.targetX = clamp(x - paddle.w / 2, 0, W - paddle.w);
  };

  canvas.addEventListener("pointerdown", (event) => {
    if (state !== "playing") return;
    focusCanvas();
    if (event.pointerType !== "mouse") {
      dragActive = true;
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    }
    movePaddleToClientX(event.clientX);
    if (autoLaunch > 0.08) launchBall();
    event.preventDefault();
  });

  canvas.addEventListener("pointermove", (event) => {
    if (state !== "playing") return;
    if (event.pointerType === "mouse" || dragActive) {
      movePaddleToClientX(event.clientX);
      event.preventDefault();
    }
  });

  const endDrag = (event) => {
    if (event.pointerType !== "mouse") dragActive = false;
  };

  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("lostpointercapture", endDrag);

  const bindHoldButton = (button, prop) => {
    const press = (event) => {
      event.preventDefault();
      touchDir[prop] = true;
      button.classList.add("is-pressed");
      ensureAudio();
      if (state === "playing" && autoLaunch > 0.08) launchBall();
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    };
    const release = () => {
      touchDir[prop] = false;
      button.classList.remove("is-pressed");
    };

    button.addEventListener("pointerdown", press);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    button.addEventListener("contextmenu", (event) => event.preventDefault());
  };

  bindHoldButton(touchLeft, "left");
  bindHoldButton(touchRight, "right");

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const tag = (event.target && event.target.tagName ? event.target.tagName : "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;

    const code = event.code;

    if (code === "ArrowLeft" || code === "KeyA") {
      keys.left = true;
      if (state === "playing") event.preventDefault();
      return;
    }
    if (code === "ArrowRight" || code === "KeyD") {
      keys.right = true;
      if (state === "playing") event.preventDefault();
      return;
    }
    if (code === "KeyP" || code === "Escape") {
      if (state === "playing") {
        event.preventDefault();
        pauseGame();
      } else if (state === "paused") {
        event.preventDefault();
        resumeGame();
      }
      return;
    }
    if (code === "KeyR") {
      if (state === "playing" || state === "paused" || state === "gameover" || state === "levelclear") {
        event.preventDefault();
        startGame();
      }
      return;
    }
    if (code === "Space") {
      // Let a focused button/link handle its own native Space activation.
      if (tag === "button" || tag === "a") return;

      if (state === "playing") {
        event.preventDefault();
        if (autoLaunch > 0) launchBall();
      } else if (state === "ready") {
        event.preventDefault();
        startGame();
      } else if (state === "paused") {
        event.preventDefault();
        resumeGame();
      } else if (state === "levelclear") {
        event.preventDefault();
        nextLevel();
      } else if (state === "gameover") {
        event.preventDefault();
        startGame();
      }
    }
  });

  window.addEventListener("keyup", (event) => {
    if (event.code === "ArrowLeft" || event.code === "KeyA") keys.left = false;
    if (event.code === "ArrowRight" || event.code === "KeyD") keys.right = false;
  });

  const releaseAllInputs = () => {
    keys.left = false;
    keys.right = false;
    touchDir.left = false;
    touchDir.right = false;
    dragActive = false;
    touchLeft.classList.remove("is-pressed");
    touchRight.classList.remove("is-pressed");
  };

  window.addEventListener("blur", () => {
    releaseAllInputs();
    if (state === "playing") pauseGame();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state === "playing") pauseGame();
  });

  /* ------------------------------------------------------------------ *
   * 15. Buttons, leaderboard clear, toast, reveal
   * ------------------------------------------------------------------ */
  pauseBtn.addEventListener("click", () => {
    ensureAudio();
    if (state === "playing") pauseGame();
    else if (state === "paused") resumeGame();
  });

  restartBtn.addEventListener("click", () => {
    startGame();
  });

  clearScoresBtn.addEventListener("click", () => {
    leaderboard = [];
    storedHighScore = 0;
    try {
      window.localStorage.removeItem(SCORES_KEY);
    } catch {
      /* ignore */
    }
    renderLeaderboard();
    updateHud();
    showToast("Leaderboard cleared. Fresh board, who's first?");
  });

  let toastTimer = null;
  const showToast = (message) => {
    window.clearTimeout(toastTimer);
    toastEl.textContent = message;
    toastEl.classList.add("show");
    toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 2600);
  };

  // Scroll reveal (hero + cabinet)
  const revealEls = $$(".reveal");
  if ("IntersectionObserver" in window && !prefersReducedMotion) {
    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            obs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -20px 0px" }
    );
    revealEls.forEach((el) => observer.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }

  /* ------------------------------------------------------------------ *
   * 16. Init
   * ------------------------------------------------------------------ */
  syncSoundUI();
  buildLevel(1);
  resetBall(0);
  updateHud();
  updateControls();
  renderLeaderboard();
  render();
  showOverlay("ready", {}, false);
  window.requestAnimationFrame(loop);
})();
