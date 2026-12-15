// BOLLWERK – Hauptprogramm: Spielschleife, Eingabe, Wellen, Trefferprüfung, Upgrades.
import * as THREE from 'three';
import { createWorld, heightAt, EYE_HEIGHT } from './world.js';
import { Effects } from './effects.js';
import { GameAudio } from './audio.js';
import { Hud } from './hud.js';
import { Gatling } from './weapon.js';
import { createEnemy, Projectile } from './enemies.js';
import { Specials, SPECIALS, raySphere } from './specials.js';
import { UpgradePicker, computeMods } from './upgrades.js';
import { loadModels } from './models.js';

// ---------------------------------------------------------------------------
// Einstellungen
// ---------------------------------------------------------------------------
const BULLET_DAMAGE = 14;
const MAX_RANGE = 1200;
const BASE_FOV = 72;
const PITCH_MIN = -0.33, PITCH_MAX = 1.25;
const BASE_SENS = 0.0021;
const MAX_ALIVE = 45;
const PLAYER_TRACER = [1, 0.78, 0.35];
const ENEMY_TRACER = [1, 0.25, 0.15];

const storage = {
  get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* z. B. in gesperrten iFrames */ } },
};

// ---------------------------------------------------------------------------
// Grundaufbau
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('game').appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.05, 3000);
camera.rotation.order = 'YXZ';
camera.position.set(0, EYE_HEIGHT, 0);
scene.add(camera);

createWorld(scene);
const effects = new Effects(scene);
const audio = new GameAudio();
const hud = new Hud();
const gun = new Gatling(camera, effects, audio);
effects.setViewport(innerHeight, camera.fov);

const TARGET = new THREE.Vector3(0, EYE_HEIGHT - 0.6, 0); // worauf die Gegner zielen

// ---------------------------------------------------------------------------
// Zustand
// ---------------------------------------------------------------------------
const view = { yaw: 0, pitch: 0.03, zoom: 0 }; // zoom: 0 = normal, 1 = ganz gezoomt
const input = {
  fire: false, zoom: false, keys: new Set(),
  locked: false, everLocked: false, freeAim: false,
  cursor: { x: innerWidth / 2, y: innerHeight / 2 }, cursorInside: false,
};
let sensitivity = Number(storage.get('bollwerk.sens', '1')) || 1;

const state = {
  mode: 'menu', // menu | playing | paused | upgrade | over
  time: 0, hp: 100, lastHurt: -99,
  score: 0, kills: 0, wave: 0,
  queue: [], spawnTimer: 0, waveBreak: 0,
  levels: {},             // Upgrade-Stufen
  mods: computeMods({}),  // daraus berechnete Werte
};
let enemies = [];
let projectiles = [];

// Schnittstelle, über die Gegner und Geschosse mit dem Spiel reden
const game = {
  scene, effects, audio, target: TARGET,
  rpgChance: () => (state.wave >= 2 ? Math.min(0.25, 0.06 * state.wave) : 0),
  spawn: (kind, x, z) => { const e = createEnemy(game, kind, x, z); enemies.push(e); return e; },
  launch: (kind, from) => projectiles.push(new Projectile(game, kind, from)),
  enemyFire, explodeAt,
};

const specials = new Specials({
  scene, effects, audio, camera,
  getEnemies: () => enemies,
  explodeAt, onKill, rayGround,
  message: text => hud.message(text),
});

const picker = new UpgradePicker(choice => {
  applyUpgrade(choice.id);
  state.mode = 'playing';
  state.waveBreak = 3;
  requestLock();
});

// ---------------------------------------------------------------------------
// Kampf
// ---------------------------------------------------------------------------
function enemyFire(from, accuracy, damage) {
  const dist = from.distanceTo(TARGET);
  const chance = accuracy * THREE.MathUtils.clamp(140 / dist, 0.4, 1.6);
  const hit = Math.random() < chance;
  const to = TARGET.clone();
  if (hit) {
    to.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5));
  } else {
    // daneben: knapp am Turm vorbei und weiter ins Gelände
    to.add(new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.3) * 6, (Math.random() - 0.5) * 10));
    to.sub(from).multiplyScalar(1.3).add(from);
  }
  effects.tracer(from, to, ENEMY_TRACER, 450, 10);
  audio.enemyShot(dist);
  if (hit) hurtPlayer(damage, from);
}

// air: true lässt die Druckwelle auch Luftziele treffen (eigene Raketen)
function explodeAt(pos, size, { playerDamage = 0, playerRadius = 0, credit = false, air = false } = {}) {
  effects.explosion(pos, size);
  const dist = pos.distanceTo(camera.position);
  audio.explosion(dist, size);
  effects.addTrauma(THREE.MathUtils.clamp(size * 14 / (dist + 8), 0, 0.85));
  if (playerDamage && dist < playerRadius) hurtPlayer(playerDamage * (1 - dist / playerRadius), pos);

  // Druckwelle trifft Gegner in der Nähe
  const radius = 6 * size;
  for (const e of enemies) {
    if (!e.alive || (e.air && !air)) continue;
    const d = e.pos.distanceTo(pos);
    if (d < radius && e.damage(160 * size * (1 - d / radius)) && credit) onKill(e);
  }
}

function hurtPlayer(amount, fromPos) {
  if (state.mode !== 'playing' || amount <= 0) return;
  amount *= state.mods.damageTaken;
  state.hp -= amount;
  state.lastHurt = state.time;
  const rel = fromPos.clone().sub(camera.position);
  const fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw), rx = Math.cos(view.yaw), rz = -Math.sin(view.yaw);
  hud.hurt(Math.atan2(rel.x * rx + rel.z * rz, rel.x * fx + rel.z * fz), amount);
  audio.hurt();
  effects.addTrauma(Math.min(0.35, amount * 0.025));
  if (state.hp <= 0) gameOver();
}

function onKill(e) {
  state.score += e.score;
  state.kills++;
  hud.popup(`+${e.score}`);
  if (e.kind !== 'soldier') hud.killfeed(`${e.name} zerstört`, e.score);
}

// Wo trifft der Strahl das Gelände? Schrittweise abtasten, dann verfeinern.
function rayGround(o, d, maxT) {
  if (d.y >= 0.05) return null;
  let prev = 0, t = 0;
  while (t < maxT) {
    t = Math.min(maxT, t + (t < 80 ? 1.5 : 4));
    if (o.y + d.y * t < heightAt(o.x + d.x * t, o.z + d.z * t)) {
      let lo = prev, hi = t;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        if (o.y + d.y * mid < heightAt(o.x + d.x * mid, o.z + d.z * mid)) hi = mid; else lo = mid;
      }
      return hi;
    }
    prev = t;
  }
  return null;
}

// Was liegt in Richtung dir? Liefert Abstand und getroffenes Ziel.
function traceRay(origin, dir) {
  let best = MAX_RANGE, enemy = null, proj = null;
  for (const e of enemies) {
    if (!e.alive) continue;
    for (const s of e.spheres) {
      const t = raySphere(origin, dir, s.world, s.r);
      if (t > 0 && t < best) { best = t; enemy = e; }
    }
  }
  for (const p of projectiles) {
    if (!p.shootable || p.dead) continue;
    const t = raySphere(origin, dir, p.pos, 1.4);
    if (t > 0 && t < best) { best = t; proj = p; enemy = null; }
  }
  const ground = rayGround(origin, dir, best);
  if (ground !== null) return { t: ground, ground: true };
  if (enemy) return { t: best, enemy };
  if (proj) return { t: best, proj };
  return { t: best, sky: true };
}

// Ein Schuss des Spielers. Getroffen wird, was in der Mitte des Fadenkreuzes liegt.
function fireBullet(muzzle, dir, shotNumber) {
  const hit = traceRay(camera.position, dir);
  const point = camera.position.clone().addScaledVector(dir, hit.t);
  const damage = BULLET_DAMAGE * state.mods.damage;

  if (hit.ground) {
    effects.impactGround(point);
  } else if (hit.proj) {
    hit.proj.shootDown();
    state.score += 25;
    hud.showHit(true);
    hud.popup('+25 Rakete');
    audio.kill();
  } else if (hit.enemy) {
    const killed = hit.enemy.damage(damage);
    if (hit.enemy.armored) effects.impactMetal(point); else effects.impactFlesh(point);
    hud.showHit(killed);
    if (killed) { audio.kill(); onKill(hit.enemy); } else audio.hit();
  }

  // Explosivmunition: kleiner Splitterradius um den Einschlag
  const ex = state.mods.explosive;
  if (ex && !hit.sky) {
    effects.glow.spawn({ p: point.toArray(), v: [0, 0, 0], life: 0.1, s0: 1 + ex * 0.5, s1: 2 + ex, c0: [1, 0.75, 0.35] });
    const r = 2 + ex;
    for (const e of enemies) {
      if (!e.alive || e === hit.enemy) continue;
      if (e.center().distanceTo(point) < r && e.damage(damage * 0.4 * ex)) onKill(e);
    }
  }

  // jede dritte Kugel ist ein Leuchtspurgeschoss
  if (shotNumber % 3 === 0) effects.tracer(muzzle, point, PLAYER_TRACER, 900, 18);
}

// ---------------------------------------------------------------------------
// Upgrades
// ---------------------------------------------------------------------------
function applyUpgrade(id) {
  const oldMax = state.mods.maxHp;
  if (id !== 'heal') state.levels[id] = (state.levels[id] || 0) + 1;
  state.mods = computeMods(state.levels);
  gun.applyMods(state.mods);
  if (SPECIALS[id]) specials.levelUp(id);
  if (id === 'armor' || id === 'heal') state.hp = state.mods.maxHp;
  else state.hp = Math.min(state.hp + (state.mods.maxHp - oldMax), state.mods.maxHp);
}

// ---------------------------------------------------------------------------
// Wellen
// ---------------------------------------------------------------------------
const NAMES = {
  squad: ['Trupp', 'Trupps'], jeep: ['Jeep', 'Jeeps'], truck: ['Lastwagen', 'Lastwagen'],
  tank: ['Panzer', 'Panzer'], heli: ['Hubschrauber', 'Hubschrauber'], plane: ['Kampfjet', 'Kampfjets'],
};

function buildWave(n) {
  const q = [];
  const add = (kind, count) => { for (let i = 0; i < count; i++) q.push(kind); };
  add('squad', 2 + n);
  add('jeep', Math.ceil(n / 2));
  if (n >= 2) add('truck', Math.floor((n + 1) / 3));
  if (n >= 2) add('tank', Math.floor(n / 2));
  if (n >= 3) add('plane', Math.floor(n / 3));
  if (n >= 3) add('heli', Math.floor((n - 1) / 2));
  for (let i = q.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [q[i], q[j]] = [q[j], q[i]];
  }
  q.unshift('squad'); // Jede Welle beginnt mit Fusstruppen
  return q;
}

function describeWave(q) {
  const counts = {};
  for (const k of q) counts[k] = (counts[k] || 0) + 1;
  return Object.entries(counts).map(([k, c]) => `${c} ${NAMES[k][c > 1 ? 1 : 0]}`).join(' · ');
}

function spawnEntry(kind) {
  const a = Math.random() * Math.PI * 2;
  const at = r => [Math.sin(a) * r, Math.cos(a) * r];
  if (kind === 'squad') {
    const n = 3 + Math.floor(Math.random() * 2 + state.wave * 0.15);
    const [x, z] = at(230 + Math.random() * 60);
    for (let i = 0; i < n; i++) game.spawn('soldier', x + (Math.random() - 0.5) * 16, z + (Math.random() - 0.5) * 16);
  } else if (kind === 'plane') {
    game.spawn('plane');
  } else {
    game.spawn(kind, ...at(kind === 'heli' ? 560 : 470));
  }
}

function startWave() {
  state.wave++;
  state.queue = buildWave(state.wave);
  state.spawnTimer = 0.5;
  hud.showBanner(`Welle ${state.wave}`, describeWave(state.queue));
  audio.siren();
}

function waveCleared() {
  state.hp = Math.min(state.mods.maxHp, state.hp + 30);
  state.mode = 'upgrade';
  input.fire = false;
  input.zoom = false;
  hud.clearMarkers();
  hud.hideBanner();
  audio.setMotor(0);
  picker.open(state.levels, state.wave);
}

function updateWaves(dt) {
  if (state.waveBreak > 0) {
    state.waveBreak -= dt;
    if (state.waveBreak <= 0) startWave();
    return;
  }
  if (state.queue.length) {
    state.spawnTimer -= dt;
    const alive = enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
    if (state.spawnTimer <= 0 && alive < MAX_ALIVE) {
      spawnEntry(state.queue.shift());
      state.spawnTimer = Math.max(1.6, 5 - state.wave * 0.3) * (0.7 + Math.random() * 0.6);
    }
  } else if (!enemies.some(e => e.alive && !e.escaping)) {
    waveCleared();
  }
}

// ---------------------------------------------------------------------------
// Ablauf: Menü, Start, Pause, Ende
// ---------------------------------------------------------------------------
const screens = {
  menu: document.getElementById('menu'),
  pause: document.getElementById('pause'),
  over: document.getElementById('gameover'),
};
const showScreen = name => {
  for (const [key, el] of Object.entries(screens)) el.classList.toggle('hidden', key !== name);
};

function resetGame() {
  for (const e of enemies) e.remove();
  for (const p of projectiles) p.remove();
  enemies = [];
  projectiles = [];
  effects.clear();
  hud.clearTransient();
  specials.reset();
  picker.close();
  Object.assign(state, {
    time: 0, hp: 100, lastHurt: -99, score: 0, kills: 0, wave: 0,
    queue: [], spawnTimer: 0, waveBreak: 2, levels: {}, mods: computeMods({}),
  });
  gun.applyMods(state.mods);
  gun.reset();
  Object.assign(view, { yaw: 0, pitch: 0.03, zoom: 0 });
}

function startGame() {
  audio.init();
  resetGame();
  state.mode = 'playing';
  showScreen(null);
  hud.show(true);
  hud.showBanner('Halte den Turm', 'Gegner kommen aus allen Richtungen – behalte das Radar im Blick', 2.5);
  requestLock();
}

function pauseGame() {
  if (state.mode !== 'playing') return;
  state.mode = 'paused';
  input.fire = input.zoom = false;
  audio.setMotor(0);
  showScreen('pause');
}

function resumeGame() {
  if (state.mode !== 'paused') return;
  state.mode = 'playing';
  showScreen(null);
  audio.init();
  requestLock();
}

function gameOver() {
  state.mode = 'over';
  input.fire = input.zoom = false;
  audio.setMotor(0);
  hud.clearMarkers();
  effects.explosion(new THREE.Vector3(0, EYE_HEIGHT - 2, 2), 1.5);
  effects.addTrauma(1);
  const best = Math.max(Number(storage.get('bollwerk.best', '0')) || 0, state.score);
  storage.set('bollwerk.best', String(best));
  document.getElementById('go-score').textContent = state.score.toLocaleString('de-CH');
  document.getElementById('go-wave').textContent = state.wave;
  document.getElementById('go-kills').textContent = state.kills;
  document.getElementById('go-best').textContent = best.toLocaleString('de-CH');
  updateBestOnMenu();
  setTimeout(() => {
    if (document.pointerLockElement) document.exitPointerLock();
    showScreen('over');
  }, 1400);
}

function updateBestOnMenu() {
  const best = Number(storage.get('bollwerk.best', '0')) || 0;
  document.getElementById('menu-best').textContent = best ? `Rekord: ${best.toLocaleString('de-CH')} Punkte` : '';
}

// ---------------------------------------------------------------------------
// Eingabe
// ---------------------------------------------------------------------------
function requestLock() {
  if (input.freeAim || input.locked) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(onLockError);
  } catch {
    onLockError();
  }
}

// Ohne Mausfang (z. B. in eingebetteter Ansicht) wird mit freiem Mauszeiger gespielt:
// zielen mit dem Zeiger, am Bildrand dreht sich der Turm.
function onLockError() {
  if (input.everLocked) return; // nur eine kurze Sperre des Browsers nach Esc
  input.freeAim = true;
  document.body.classList.add('free-aim');
}

document.addEventListener('pointerlockchange', () => {
  input.locked = document.pointerLockElement === canvas;
  if (input.locked) {
    input.everLocked = true;
    hud.setAimPosition(innerWidth / 2, innerHeight / 2);
  } else if (state.mode === 'playing' && !input.freeAim) {
    pauseGame();
  }
});
document.addEventListener('pointerlockerror', onLockError);

canvas.addEventListener('mousedown', e => {
  if (state.mode !== 'playing') return;
  if (!input.locked && !input.freeAim) requestLock();
  if (e.button === 0) input.fire = true;
  if (e.button === 2) input.zoom = true;
});
window.addEventListener('mouseup', e => {
  if (e.button === 0) input.fire = false;
  if (e.button === 2) input.zoom = false;
});
window.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('blur', () => { input.fire = input.zoom = false; input.keys.clear(); });

document.addEventListener('mousemove', e => {
  input.cursor.x = e.clientX;
  input.cursor.y = e.clientY;
  input.cursorInside = true;
  if (state.mode !== 'playing') return;
  if (input.locked) {
    // gezoomt dreht man feiner
    const sens = BASE_SENS * sensitivity * camera.fov / BASE_FOV;
    view.yaw -= e.movementX * sens;
    view.pitch -= e.movementY * sens;
  } else if (input.freeAim) {
    hud.setAimPosition(e.clientX, e.clientY);
  }
});
document.addEventListener('mouseleave', () => { input.cursorInside = false; });

const SPECIAL_KEYS = { KeyQ: 'rocket', KeyF: 'missile', KeyE: 'strike' };

window.addEventListener('keydown', e => {
  if (state.mode === 'upgrade' && picker.handleKey(e.code)) return;
  input.keys.add(e.code);
  if (state.mode === 'playing' && !e.repeat) {
    if (e.code === 'KeyR') gun.startReload();
    if (SPECIAL_KEYS[e.code]) specials.use(SPECIAL_KEYS[e.code], aimWorld);
  }
  if (e.code === 'KeyM') document.getElementById('mute').textContent = audio.toggleMute() ? 'Ton aus' : '';
  if ((e.code === 'KeyP' || e.code === 'Escape') && input.freeAim) {
    if (state.mode === 'playing') pauseGame(); else if (state.mode === 'paused') resumeGame();
  }
  if (e.code === 'Space' && state.mode === 'playing') { input.fire = true; e.preventDefault(); }
});
window.addEventListener('keyup', e => {
  input.keys.delete(e.code);
  if (e.code === 'Space') input.fire = false;
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

document.getElementById('start').addEventListener('click', startGame);
document.getElementById('again').addEventListener('click', startGame);
screens.pause.addEventListener('click', resumeGame);

const sensSlider = document.getElementById('sens');
const sensValue = document.getElementById('sens-value');
sensSlider.value = sensitivity;
sensValue.textContent = sensitivity.toFixed(1);
sensSlider.addEventListener('input', () => {
  sensitivity = Number(sensSlider.value);
  sensValue.textContent = sensitivity.toFixed(1);
  storage.set('bollwerk.sens', String(sensitivity));
});

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  effects.setViewport(innerHeight, camera.fov);
  hud.resize();
  if (!input.freeAim) hud.setAimPosition(innerWidth / 2, innerHeight / 2);
});

// ---------------------------------------------------------------------------
// Spielschleife
// ---------------------------------------------------------------------------
const aimWorld = new THREE.Vector3(0, 0, -1);
const aimCam = new THREE.Vector3(0, 0, -1);
const _qInv = new THREE.Quaternion();
gun.onShot = fireBullet;

function handleTurning(dt) {
  const k = input.keys;
  const zoomFactor = camera.fov / BASE_FOV;
  const turn = 1.9 * dt * zoomFactor, tilt = 1.0 * dt * zoomFactor;
  if (k.has('KeyA') || k.has('ArrowLeft')) view.yaw += turn;
  if (k.has('KeyD') || k.has('ArrowRight')) view.yaw -= turn;
  if (k.has('KeyW') || k.has('ArrowUp')) view.pitch += tilt;
  if (k.has('KeyS') || k.has('ArrowDown')) view.pitch -= tilt;

  if (input.freeAim && input.cursorInside) {
    const nx = input.cursor.x / innerWidth * 2 - 1;
    const ny = -(input.cursor.y / innerHeight * 2 - 1);
    const edge = (v, start) => Math.sign(v) * Math.max(0, (Math.abs(v) - start) / (1 - start)) ** 1.5;
    view.yaw -= edge(nx, 0.55) * 2.6 * sensitivity * zoomFactor * dt;
    view.pitch += edge(ny, 0.65) * 1.2 * sensitivity * zoomFactor * dt;
  }

  const kick = gun.takeKick();
  view.pitch += kick.pitch * zoomFactor;
  view.yaw += kick.yaw * zoomFactor;
  view.pitch = THREE.MathUtils.clamp(view.pitch, PITCH_MIN, PITCH_MAX);
}

function updateZoom(dt) {
  const want = input.zoom && !gun.reloading ? 1 : 0;
  view.zoom += (want - view.zoom) * Math.min(1, dt * 12);
  const fov = BASE_FOV / (1 + (state.mods.zoom - 1) * view.zoom);
  if (Math.abs(fov - camera.fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
    effects.setViewport(innerHeight, fov);
  }
}

function applyCamera() {
  const s = effects.shake();
  camera.rotation.set(view.pitch + s.x, view.yaw + s.y, s.z);
  camera.updateMatrixWorld(true);
}

function computeAim() {
  if (input.freeAim) {
    const nx = input.cursor.x / innerWidth * 2 - 1;
    const ny = -(input.cursor.y / innerHeight * 2 - 1);
    aimWorld.set(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
  } else {
    camera.getWorldDirection(aimWorld);
  }
  aimCam.copy(aimWorld).applyQuaternion(_qInv.copy(camera.quaternion).invert());
}

function update(dt) {
  state.time += dt;
  handleTurning(dt);
  updateZoom(dt);
  applyCamera();
  computeAim();

  for (const e of enemies) if (e.alive) e.updateSpheres();
  gun.update(dt, input.fire, aimWorld, aimCam, view.zoom);
  specials.update(dt);

  updateWaves(dt);
  for (const e of enemies) e.update(dt);
  enemies = enemies.filter(e => !e.removed);
  for (const p of projectiles) if (!p.dead) p.update(dt);
  projectiles = projectiles.filter(p => !p.dead);

  const m = state.mods;
  if (state.time - state.lastHurt > m.regenDelay && state.hp < m.maxHp) {
    state.hp = Math.min(m.maxHp, state.hp + m.regenRate * dt);
  }

  hud.setStats(state);
  hud.setHealth(state.hp, m.maxHp);
  hud.setWeapon(gun);
  hud.setSpecials(specials, SPECIALS);
  hud.setScope(view.zoom, view.zoom > 0.5 ? traceRay(camera.position, aimWorld).t : null);
  hud.drawMarkers(enemies, camera);
  const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
  hud.drawRadar(enemies, projectiles, view.yaw, hfov);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (state.mode === 'playing') {
    update(dt);
  } else if (state.mode === 'paused') {
    applyCamera();
  } else {
    // Menü, Upgrade-Auswahl und Spielende: Welt läuft optisch weiter
    if (state.mode === 'menu') view.yaw += dt * 0.06; // langsamer Rundblick
    view.zoom = 0;
    updateZoom(1);
    applyCamera();
    gun.update(dt, false, aimWorld.set(0, 0, -1).applyQuaternion(camera.quaternion), aimCam.set(0, 0, -1), 0);
    if (state.mode !== 'upgrade') {
      for (const e of enemies) e.update(dt);
      for (const p of projectiles) if (!p.dead) p.update(dt);
    }
  }
  if (state.mode !== 'paused') effects.update(dt);
  hud.update(dt);
  renderer.render(scene, camera);
}

// Testzugang: bollwerk.html?debug stellt Spielinterna in der Browser-Konsole bereit
if (new URLSearchParams(location.search).has('debug')) {
  window.bollwerk = {
    game, state, view, gun, specials, applyUpgrade, startGame,
    get enemies() { return enemies; }, get projectiles() { return projectiles; },
  };
}

updateBestOnMenu();
hud.setAimPosition(innerWidth / 2, innerHeight / 2);
showScreen('menu');
requestAnimationFrame(frame);

// Modelle entpacken; bis dahin ist der Startknopf gesperrt.
// Klappt es nicht, läuft das Spiel mit den einfachen Formen weiter.
const startButton = document.getElementById('start');
startButton.disabled = true;
startButton.textContent = 'Lade Modelle …';
loadModels()
  .then(() => gun.useModel())
  .catch(err => console.error('Modelle konnten nicht geladen werden:', err))
  .finally(() => {
    startButton.disabled = false;
    startButton.textContent = 'Feuer frei';
  });
