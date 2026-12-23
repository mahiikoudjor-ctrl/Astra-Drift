'use strict';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const W = 480;
const H = 720;

const ui = {
  menu: document.getElementById('menuPanel'),
  pause: document.getElementById('pausePanel'),
  gameOver: document.getElementById('gameOverPanel'),
  hud: document.getElementById('hud'),
  score: document.getElementById('scoreText'),
  level: document.getElementById('levelText'),
  lives: document.getElementById('livesText'),
  menuBest: document.getElementById('menuBest'),
  finalScore: document.getElementById('finalScore'),
  finalBest: document.getElementById('finalBest'),
  mobileHint: document.getElementById('mobileHint'),
  soundButton: document.getElementById('soundButton'),
  soundIcon: document.getElementById('soundIcon'),
};

function readStorage(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Le jeu reste jouable sans stockage local.
  }
}

const state = {
  mode: 'menu',
  score: 0,
  lives: 3,
  level: 1,
  best: Number(readStorage('astra-drift-best', '0')),
  muted: readStorage('astra-drift-muted', 'false') === 'true',
  elapsed: 0,
  spawnTimer: 0,
  starTimer: 0,
  shake: 0,
  flash: 0,
  pointerActive: false,
  keys: new Set(),
};

const player = {
  x: W / 2,
  y: H - 92,
  targetX: W / 2,
  radius: 19,
  tilt: 0,
  invincible: 0,
};

let objects = [];
let particles = [];
let stars = [];
let lastTime = performance.now();
let audioContext = null;

function makeStars() {
  stars = Array.from({ length: 85 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    size: Math.random() * 1.7 + 0.2,
    speed: Math.random() * 20 + 7,
    alpha: Math.random() * 0.55 + 0.15,
  }));
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setPanel(panel, visible) {
  panel.classList.toggle('hidden', !visible);
}

function updateHud() {
  ui.score.textContent = Math.floor(state.score).toString();
  ui.level.textContent = state.level.toString();
  ui.lives.textContent = '♥'.repeat(state.lives) + '♡'.repeat(3 - state.lives);
  ui.lives.setAttribute('aria-label', `${state.lives} vies`);
}

function startGame() {
  state.mode = 'playing';
  state.score = 0;
  state.lives = 3;
  state.level = 1;
  state.elapsed = 0;
  state.spawnTimer = 0;
  state.starTimer = 0.7;
  state.shake = 0;
  state.flash = 0;
  objects = [];
  particles = [];
  player.x = W / 2;
  player.targetX = W / 2;
  player.invincible = 1.2;
  setPanel(ui.menu, false);
  setPanel(ui.pause, false);
  setPanel(ui.gameOver, false);
  setPanel(ui.hud, true);
  ui.mobileHint.classList.toggle('hidden', !matchMedia('(pointer: coarse)').matches);
  updateHud();
  playTone(420, 0.08, 'sine', 0.05);
  window.setTimeout(() => ui.mobileHint.classList.add('hidden'), 2600);
}

function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  setPanel(ui.pause, true);
}

function resumeGame() {
  if (state.mode !== 'paused') return;
  state.mode = 'playing';
  setPanel(ui.pause, false);
  lastTime = performance.now();
}

function endGame() {
  state.mode = 'gameover';
  state.best = Math.max(state.best, Math.floor(state.score));
  writeStorage('astra-drift-best', state.best.toString());
  ui.finalScore.textContent = Math.floor(state.score).toString();
  ui.finalBest.textContent = state.best.toString();
  ui.menuBest.textContent = state.best.toString();
  setPanel(ui.hud, false);
  setPanel(ui.gameOver, true);
  playTone(110, 0.45, 'sawtooth', 0.07);
}

function spawnAsteroid() {
  const radius = 18 + Math.random() * 23;
  const levelBoost = Math.min(state.level * 8, 72);
  objects.push({
    type: 'asteroid',
    x: radius + Math.random() * (W - radius * 2),
    y: -radius - 20,
    radius,
    speed: 155 + Math.random() * 95 + levelBoost,
    rotation: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 2.2,
    points: Array.from({ length: 9 }, (_, i) => ({
      angle: (i / 9) * Math.PI * 2,
      scale: 0.76 + Math.random() * 0.24,
    })),
  });
}

function spawnStar() {
  objects.push({
    type: 'star',
    x: 28 + Math.random() * (W - 56),
    y: -35,
    radius: 15,
    speed: 150 + Math.random() * 40,
    rotation: 0,
  });
}

function emit(x, y, color, count = 12) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 130;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.45 + Math.random() * 0.45,
      maxLife: 0.9,
      size: 1 + Math.random() * 3,
      color,
    });
  }
}

function hitPlayer(asteroid) {
  state.lives -= 1;
  state.shake = 0.38;
  state.flash = 0.18;
  player.invincible = 1.65;
  emit(asteroid.x, asteroid.y, '#ff4bb3', 22);
  playTone(92, 0.22, 'square', 0.05);
  updateHud();
  if (state.lives <= 0) endGame();
}

function collectStar(star) {
  state.score += 125;
  emit(star.x, star.y, '#64efff', 16);
  playTone(780, 0.09, 'sine', 0.045);
}

function circleHit(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const radii = a.radius + b.radius;
  return dx * dx + dy * dy < radii * radii;
}

function update(dt) {
  state.elapsed += dt;
  state.score += dt * (18 + state.level * 2);
  state.level = Math.min(12, Math.floor(state.elapsed / 15) + 1);
  state.shake = Math.max(0, state.shake - dt);
  state.flash = Math.max(0, state.flash - dt);
  player.invincible = Math.max(0, player.invincible - dt);

  const keyboardSpeed = 340;
  if (state.keys.has('ArrowLeft') || state.keys.has('a')) {
    player.targetX -= keyboardSpeed * dt;
  }
  if (state.keys.has('ArrowRight') || state.keys.has('d')) {
    player.targetX += keyboardSpeed * dt;
  }
  player.targetX = Math.max(28, Math.min(W - 28, player.targetX));
  player.x += (player.targetX - player.x) * Math.min(1, dt * 14);
  player.tilt += ((player.targetX - player.x) * 0.003 - player.tilt) * Math.min(1, dt * 10);

  state.spawnTimer -= dt;
  state.starTimer -= dt;
  if (state.spawnTimer <= 0) {
    spawnAsteroid();
    const interval = Math.max(0.32, 0.86 - state.level * 0.045);
    state.spawnTimer = interval * (0.72 + Math.random() * 0.58);
  }
  if (state.starTimer <= 0) {
    spawnStar();
    state.starTimer = 3.2 + Math.random() * 2.8;
  }

  objects.forEach((object) => {
    object.y += object.speed * dt;
    object.rotation += (object.spin || 0.8) * dt;
  });

  for (let i = objects.length - 1; i >= 0; i -= 1) {
    const object = objects[i];
    if (object.y > H + object.radius + 30) {
      objects.splice(i, 1);
      continue;
    }
    if (object.type === 'star' && circleHit(player, object)) {
      collectStar(object);
      objects.splice(i, 1);
      continue;
    }
    if (
      object.type === 'asteroid'
      && player.invincible <= 0
      && circleHit({ x: player.x, y: player.y, radius: player.radius * 0.72 }, object)
    ) {
      objects.splice(i, 1);
      hitPlayer(object);
    }
  }

  particles.forEach((particle) => {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= 1 - dt * 2.3;
    particle.vy *= 1 - dt * 2.3;
    particle.life -= dt;
  });
  particles = particles.filter((particle) => particle.life > 0);
  updateHud();
}

function drawBackground(time) {
  const gradient = ctx.createLinearGradient(0, 0, 0, H);
  gradient.addColorStop(0, '#08091d');
  gradient.addColorStop(0.55, '#0c1027');
  gradient.addColorStop(1, '#08091a');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);

  const nebula = ctx.createRadialGradient(W * 0.72, H * 0.25, 0, W * 0.72, H * 0.25, 230);
  nebula.addColorStop(0, 'rgba(125, 77, 255, 0.14)');
  nebula.addColorStop(1, 'rgba(125, 77, 255, 0)');
  ctx.fillStyle = nebula;
  ctx.fillRect(0, 0, W, H);

  stars.forEach((star) => {
    if (state.mode === 'playing') {
      star.y += star.speed * (1 / 60);
      if (star.y > H) star.y = -3;
    }
    ctx.globalAlpha = star.alpha * (0.72 + Math.sin(time * 0.002 + star.x) * 0.28);
    ctx.fillStyle = '#d7eaff';
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function drawPlayer() {
  if (player.invincible > 0 && Math.floor(player.invincible * 12) % 2 === 0) return;
  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.tilt);

  ctx.shadowBlur = 24;
  ctx.shadowColor = '#64efff';
  ctx.fillStyle = 'rgba(100, 239, 255, 0.22)';
  ctx.beginPath();
  ctx.moveTo(0, 31);
  ctx.lineTo(-13, 47);
  ctx.lineTo(13, 47);
  ctx.closePath();
  ctx.fill();

  const body = ctx.createLinearGradient(-20, -22, 20, 25);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.38, '#79f3ff');
  body.addColorStop(1, '#655cff');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(20, 20);
  ctx.lineTo(8, 15);
  ctx.lineTo(0, 25);
  ctx.lineTo(-8, 15);
  ctx.lineTo(-20, 20);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 12;
  ctx.shadowColor = '#9d65ff';
  ctx.fillStyle = '#12193a';
  ctx.beginPath();
  ctx.ellipse(0, -5, 7, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#64efff';
  ctx.beginPath();
  ctx.ellipse(0, -7, 3, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawAsteroid(object) {
  ctx.save();
  ctx.translate(object.x, object.y);
  ctx.rotate(object.rotation);
  ctx.shadowBlur = 16;
  ctx.shadowColor = 'rgba(255, 75, 179, 0.22)';
  const gradient = ctx.createRadialGradient(-7, -9, 2, 0, 0, object.radius);
  gradient.addColorStop(0, '#7a657f');
  gradient.addColorStop(0.55, '#3a314c');
  gradient.addColorStop(1, '#171828');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  object.points.forEach((point, i) => {
    const x = Math.cos(point.angle) * object.radius * point.scale;
    const y = Math.sin(point.angle) * object.radius * point.scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 160, 215, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawStar(object) {
  ctx.save();
  ctx.translate(object.x, object.y);
  ctx.rotate(object.rotation);
  ctx.shadowBlur = 22;
  ctx.shadowColor = '#64efff';
  ctx.fillStyle = '#64efff';
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? 15 : 6;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawParticles() {
  particles.forEach((particle) => {
    ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
    ctx.fillStyle = particle.color;
    ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
  });
  ctx.globalAlpha = 1;
}

function draw(time) {
  ctx.save();
  if (state.shake > 0) {
    ctx.translate(
      (Math.random() - 0.5) * state.shake * 28,
      (Math.random() - 0.5) * state.shake * 28,
    );
  }
  drawBackground(time);
  objects.forEach((object) => {
    if (object.type === 'asteroid') drawAsteroid(object);
    else drawStar(object);
  });
  drawParticles();
  drawPlayer();
  ctx.restore();

  if (state.flash > 0) {
    ctx.fillStyle = `rgba(255, 75, 179, ${state.flash * 1.8})`;
    ctx.fillRect(0, 0, W, H);
  }
}

function frame(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.034);
  lastTime = now;
  if (state.mode === 'playing') update(dt);
  draw(now);
  requestAnimationFrame(frame);
}

function playTone(frequency, duration, type, volume) {
  if (state.muted) return;
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch {
    // Le jeu reste jouable si l'audio est indisponible.
  }
}

function pointerX(event) {
  const rect = canvas.getBoundingClientRect();
  return ((event.clientX - rect.left) / rect.width) * W;
}

canvas.addEventListener('pointerdown', (event) => {
  if (state.mode !== 'playing') return;
  state.pointerActive = true;
  canvas.setPointerCapture(event.pointerId);
  player.targetX = pointerX(event);
});

canvas.addEventListener('pointermove', (event) => {
  if (!state.pointerActive || state.mode !== 'playing') return;
  player.targetX = pointerX(event);
});

canvas.addEventListener('pointerup', () => {
  state.pointerActive = false;
});

canvas.addEventListener('pointercancel', () => {
  state.pointerActive = false;
});

window.addEventListener('keydown', (event) => {
  if (['ArrowLeft', 'ArrowRight', 'a', 'd', 'p', 'P', 'Escape'].includes(event.key)) {
    event.preventDefault();
  }
  if ((event.key === 'p' || event.key === 'P' || event.key === 'Escape') && !event.repeat) {
    if (state.mode === 'playing') pauseGame();
    else if (state.mode === 'paused') resumeGame();
    return;
  }
  state.keys.add(event.key);
});

window.addEventListener('keyup', (event) => {
  state.keys.delete(event.key);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'playing') pauseGame();
});

document.getElementById('startButton').addEventListener('click', startGame);
document.getElementById('restartButton').addEventListener('click', startGame);
document.getElementById('resumeButton').addEventListener('click', resumeGame);
document.getElementById('pauseRestartButton').addEventListener('click', startGame);

ui.soundButton.addEventListener('click', () => {
  state.muted = !state.muted;
  writeStorage('astra-drift-muted', state.muted.toString());
  ui.soundIcon.textContent = state.muted ? '×' : '♪';
  ui.soundButton.setAttribute('aria-label', state.muted ? 'Activer le son' : 'Couper le son');
});

window.addEventListener('resize', resizeCanvas);

makeStars();
resizeCanvas();
ui.menuBest.textContent = state.best.toString();
ui.soundIcon.textContent = state.muted ? '×' : '♪';
ui.soundButton.setAttribute('aria-label', state.muted ? 'Activer le son' : 'Couper le son');
requestAnimationFrame(frame);
