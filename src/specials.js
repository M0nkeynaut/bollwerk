// Spezialwaffen, die man über Upgrades freischaltet:
//   Q  Panzerfaust          – gerade Rakete mit grosser Explosion
//   F  Lenkrakete           – sucht sich selbst das Ziel nahe am Fadenkreuz, bevorzugt Luftziele
//   E  Artillerieschlag     – Granaten auf die Stelle am Boden, auf die man zielt
import * as THREE from 'three';
import { heightAt } from './world.js';

// Abstand entlang eines Strahls bis zu einer Kugel (oder -1)
export function raySphere(o, d, c, r) {
  const ox = c.x - o.x, oy = c.y - o.y, oz = c.z - o.z;
  const tca = ox * d.x + oy * d.y + oz * d.z;
  const d2 = ox * ox + oy * oy + oz * oz - tca * tca;
  if (d2 > r * r) return -1;
  const t = tca - Math.sqrt(r * r - d2);
  if (t >= 0) return t;
  return tca + Math.sqrt(r * r - d2) >= 0 ? 0 : -1; // Startpunkt liegt schon in der Kugel
}

// Werte je Stufe (Stufe 1 = gerade freigeschaltet)
export const SPECIALS = {
  rocket: {
    key: 'Q', name: 'Panzerfaust',
    charges: l => 1 + l, recharge: l => 14 - l * 2,
  },
  missile: {
    key: 'F', name: 'Lenkrakete',
    charges: l => l, recharge: l => 18 - l * 3,
  },
  strike: {
    key: 'E', name: 'Artillerie',
    charges: () => 1, recharge: l => 50 - l * 8, shells: l => 4 + l * 2,
  },
};

const rocketBody = new THREE.MeshStandardMaterial({ color: 0x5a6135, flatShading: true, roughness: 0.7 });
const rocketGlow = new THREE.MeshBasicMaterial({ color: 0xffc060 });

class PlayerRocket {
  constructor(ctx, from, dir, { speed, damage, size, target = null, turn = 0 }) {
    this.ctx = ctx;
    this.pos = from.clone();
    this.dir = dir.clone().normalize();
    this.speed = speed;
    this.damage = damage;
    this.size = size;
    this.target = target;
    this.turn = turn;
    this.age = 0;
    this.dead = false;

    this.mesh = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.9, 8).rotateX(Math.PI / 2), rocketBody);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.45, 8).rotateX(Math.PI / 2), rocketBody);
    nose.position.z = 0.65;
    const glow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), rocketGlow);
    glow.position.z = -0.5;
    this.mesh.add(body, nose, glow);
    ctx.scene.add(this.mesh);
    this.orient();
  }

  orient() {
    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.dir);
  }

  update(dt) {
    this.age += dt;
    // Lenkung: Richtung langsam zum Ziel drehen
    if (this.target && this.target.alive && this.age > 0.25) {
      const want = this.target.center().sub(this.pos).normalize();
      this.dir.lerp(want, Math.min(1, this.turn * dt)).normalize();
    }
    const step = this.speed * dt;

    // Trifft die Rakete auf diesem Wegstück einen Gegner?
    let best = step, hit = null;
    for (const e of this.ctx.getEnemies()) {
      if (!e.alive) continue;
      for (const s of e.spheres) {
        const t = raySphere(this.pos, this.dir, s.world, s.r + 0.4);
        if (t >= 0 && t <= best) { best = t; hit = e; }
      }
    }
    this.pos.addScaledVector(this.dir, hit ? best : step);
    this.orient();
    this.ctx.effects.trail(this.pos);

    if (hit) return this.explode(hit);
    if (this.pos.y < heightAt(this.pos.x, this.pos.z) || this.age > 9) this.explode(null);
  }

  explode(enemy) {
    this.dead = true;
    this.mesh.removeFromParent();
    if (enemy && enemy.damage(this.damage)) this.ctx.onKill(enemy);
    this.ctx.explodeAt(this.pos.clone(), this.size, { credit: true, air: true });
  }

  remove() { this.dead = true; this.mesh.removeFromParent(); }
}

export class Specials {
  constructor(ctx) {
    // ctx: scene, effects, audio, camera, getEnemies(), explodeAt(), onKill(), rayGround(), message()
    this.ctx = ctx;
    this.rockets = [];
    this.strikes = [];
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(10, 11.5, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }),
    );
    this.marker.visible = false;
    ctx.scene.add(this.marker);
    this.reset();
  }

  reset() {
    for (const r of this.rockets) r.remove();
    this.rockets = [];
    this.strikes = [];
    this.marker.visible = false;
    this.slots = {};
    for (const id of Object.keys(SPECIALS)) this.slots[id] = { level: 0, charges: 0, timer: 0 };
  }

  // Neue Stufe: Waffe freischalten oder verbessern, Ladungen auffüllen
  levelUp(id) {
    const slot = this.slots[id];
    slot.level++;
    slot.charges = SPECIALS[id].charges(slot.level);
    slot.timer = 0;
  }

  maxCharges(id) { return SPECIALS[id].charges(this.slots[id].level); }
  rechargeTime(id) { return SPECIALS[id].recharge(this.slots[id].level); }

  update(dt) {
    for (const [id, slot] of Object.entries(this.slots)) {
      if (!slot.level || slot.charges >= this.maxCharges(id)) { slot.timer = 0; continue; }
      slot.timer += dt;
      if (slot.timer >= this.rechargeTime(id)) { slot.timer = 0; slot.charges++; }
    }
    for (const r of this.rockets) if (!r.dead) r.update(dt);
    this.rockets = this.rockets.filter(r => !r.dead);
    this.updateStrikes(dt);
  }

  // Abschussposition: rechts unten neben der Waffe
  launchPoint() {
    const cam = this.ctx.camera;
    return new THREE.Vector3(0.45, -0.25, -0.6).applyMatrix4(cam.matrixWorld);
  }

  use(id, aimWorld) {
    const slot = this.slots[id];
    if (!slot.level) return;
    if (slot.charges <= 0) { this.ctx.audio.empty(); return; }
    const ok = this[id](aimWorld, slot.level);
    if (ok) slot.charges--;
  }

  rocket(aim) {
    const from = this.launchPoint();
    this.rockets.push(new PlayerRocket(this.ctx, from, aim, { speed: 120, damage: 1100, size: 1.8 }));
    this.ctx.effects.muzzleBlast(from, 0.6);
    this.ctx.effects.addTrauma(0.25);
    this.ctx.audio.playerRocket();
    return true;
  }

  missile(aim) {
    // Ziel: Gegner mit dem kleinsten Winkel zum Fadenkreuz, Luftziele zählen doppelt
    const eye = this.ctx.camera.position;
    let best = null, bestScore = Infinity;
    for (const e of this.ctx.getEnemies()) {
      if (!e.alive || e.escaping && !e.air) continue;
      const to = e.center().sub(eye);
      const dist = to.length();
      if (dist > 900) continue;
      const angle = to.normalize().angleTo(aim);
      if (angle > 0.45) continue;
      const score = angle * (e.air ? 0.5 : 1);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    if (!best) { this.ctx.message('Kein Ziel im Visier'); return false; }
    const from = this.launchPoint();
    const up = aim.clone().add(new THREE.Vector3(0, 0.35, 0));
    this.rockets.push(new PlayerRocket(this.ctx, from, up, { speed: 95, damage: 900, size: 1.3, target: best, turn: 4 }));
    this.ctx.effects.muzzleBlast(from, 0.6);
    this.ctx.audio.playerRocket();
    this.ctx.message(`Lenkrakete auf ${best.name}`);
    return true;
  }

  strike(aim, level) {
    const eye = this.ctx.camera.position;
    const t = this.ctx.rayGround(eye, aim, 1100);
    if (t === null) { this.ctx.message('Ziele auf den Boden'); return false; }
    const target = eye.clone().addScaledVector(aim, t);
    if (Math.hypot(target.x, target.z) < 30) { this.ctx.message('Zu nah am Turm'); return false; }
    const shells = SPECIALS.strike.shells(level);
    const delay = 2.2;
    for (let i = 0; i < shells; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 13;
      const x = target.x + Math.cos(a) * r, z = target.z + Math.sin(a) * r;
      this.strikes.push({ t: delay + i * 0.28, pos: new THREE.Vector3(x, heightAt(x, z), z) });
    }
    this.marker.position.set(target.x, target.y + 0.3, target.z);
    this.marker.visible = true;
    this.markerTime = delay + shells * 0.28;
    this.ctx.audio.radio();
    this.ctx.audio.whistle(delay);
    this.ctx.message('Artillerie im Anflug');
    return true;
  }

  updateStrikes(dt) {
    if (this.marker.visible) {
      this.markerTime -= dt;
      this.marker.material.opacity = 0.5 + Math.sin(performance.now() / 90) * 0.35;
      if (this.markerTime <= 0) this.marker.visible = false;
    }
    for (const s of this.strikes) {
      s.t -= dt;
      if (s.t <= 0) {
        // kurzer Einschlagstreifen von oben, dann Explosion
        this.ctx.effects.tracer(s.pos.clone().add(new THREE.Vector3(-20, 120, 10)), s.pos, [1, 0.8, 0.5], 1500, 25);
        this.ctx.explodeAt(s.pos, 2, { credit: true });
      }
    }
    this.strikes = this.strikes.filter(s => s.t > 0);
  }
}
