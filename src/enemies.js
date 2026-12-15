// Gegner und ihre Geschosse.
// Alle Modelle bestehen aus einfachen Körpern. Vorne ist bei jedem Modell +z.
// Treffer werden über unsichtbare Kugeln ("spheres") geprüft, nicht über die Modelle selbst.
import * as THREE from 'three';
import { heightAt } from './world.js';
import { createModel } from './models.js';

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------
const mat = (color, opts = {}) =>
  new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, metalness: 0.05, ...opts });

const MAT = {
  olive: mat(0x58612f), oliveDark: mat(0x3b4222), khaki: mat(0x7b7150), sand: mat(0xa08a5b),
  sandDark: mat(0x7d6b47), metal: mat(0x2e3032, { metalness: 0.4, roughness: 0.55 }), tire: mat(0x161616),
  glass: mat(0x1b2730, { metalness: 0.4, roughness: 0.15 }), skin: mat(0xb48663), canvas: mat(0x6e6a48),
  grey: mat(0x737a7f), greyDark: mat(0x4a5055), char: mat(0x171412, { roughness: 1 }),
  glow: new THREE.MeshBasicMaterial({ color: 0xffb35a }),
};

const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  wheel: new THREE.CylinderGeometry(1, 1, 1, 14).rotateZ(Math.PI / 2),
  cone: new THREE.ConeGeometry(1, 1, 12),
  ball: new THREE.IcosahedronGeometry(1, 1),
};

function part(parent, geo, material, [sx, sy, sz], [x, y, z], rot) {
  const m = new THREE.Mesh(geo, material);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}

const clamp = THREE.MathUtils.clamp;
const rnd = (a, b) => a + Math.random() * (b - a);
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
// Drehwinkel, bei dem +z auf den Turm (Ursprung) zeigt
const yawToTower = (x, z) => Math.atan2(-x, -z);
const _v = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Basisklasse
// ---------------------------------------------------------------------------
class Enemy {
  constructor(game, cfg) {
    this.game = game;
    this.kind = cfg.kind;
    this.name = cfg.name;
    this.hp = cfg.hp;
    this.maxHp = cfg.hp;
    this.scale = cfg.scale ?? 1; // Modelle sind grösser als echt, damit man sie auf Distanz gut sieht
    this.score = cfg.score;
    this.air = !!cfg.air;
    this.armored = !!cfg.armored;
    this.alive = true;
    this.removed = false;
    this.escaping = false; // zieht ab, zählt nicht mehr für das Wellenende
    this.deadTime = 0;
    this.age = 0;
    this.spheres = [];
    this.mesh = new THREE.Group();
    this.mesh.rotation.order = 'YXZ';
    this.mesh.scale.setScalar(this.scale);
    game.scene.add(this.mesh);
  }

  get pos() { return this.mesh.position; }
  distance() { return Math.hypot(this.pos.x, this.pos.z); }

  addSphere(x, y, z, r) {
    this.spheres.push({ local: new THREE.Vector3(x, y, z), world: new THREE.Vector3(), r: r * this.scale });
  }

  updateSpheres() {
    this.mesh.updateMatrixWorld(true);
    for (const s of this.spheres) s.world.copy(s.local).applyMatrix4(this.mesh.matrixWorld);
  }

  worldPoint(x, y, z, obj = this.mesh) {
    obj.updateMatrixWorld(true);
    return new THREE.Vector3(x, y, z).applyMatrix4(obj.matrixWorld);
  }

  center() { return this.spheres.length ? this.worldPoint(...this.spheres[0].local.toArray()) : this.pos.clone(); }

  // Gibt true zurück, wenn der Treffer tödlich war
  damage(amount) {
    if (!this.alive) return false;
    this.hp -= amount;
    if (this.hp > 0) return false;
    this.alive = false;
    this.die();
    return true;
  }

  die() {}

  remove() {
    this.removed = true;
    this.mesh.removeFromParent();
    if (this.fire) this.fire.life = Math.min(this.fire.life, 0);
  }

  // Meshy-Modell einsetzen. Die einfachen Formen bleiben unsichtbar erhalten,
  // weil die Logik sie für Mündungs- und Drehpunkte braucht. keep: Teile, die sichtbar bleiben.
  useModel(keep = []) {
    this.model = createModel(this.kind);
    if (!this.model) return;
    for (const child of [...this.mesh.children]) if (!keep.includes(child)) child.visible = false;
    this.mesh.add(this.model.object);
  }

  // Ausgebrannt: einfache Formen schwarz, Meshy-Modell stark abgedunkelt (Textur bleibt erkennbar)
  charMesh() {
    this.mesh.traverse(o => {
      if (!o.isMesh) return;
      if (o.material?.map) {
        o.material = o.material.clone();
        o.material.color.setRGB(0.18, 0.16, 0.15);
        o.material.roughness = 1;
      } else {
        o.material = MAT.char;
      }
    });
  }

  turnTowards(yaw, rate, dt) {
    const diff = wrapAngle(yaw - this.mesh.rotation.y);
    this.mesh.rotation.y += clamp(diff, -rate * dt, rate * dt);
  }

  forward(out = _v) {
    const a = this.mesh.rotation.y;
    return out.set(Math.sin(a), 0, Math.cos(a));
  }

  // Fahrzeug wird zum brennenden Wrack und verschwindet später im Boden
  wreck(size) {
    this.charMesh();
    this.game.explodeAt(this.center(), size, { credit: true });
    this.fire = this.game.effects.addFire(this.mesh.position, { life: 16, size: size * 0.9, height: 1.4 });
  }

  updateWreck(dt) {
    this.deadTime += dt;
    if (this.deadTime > 20) this.pos.y -= dt * 0.4;
    if (this.deadTime > 26) this.remove();
  }

  // Feuerstösse: n Schüsse im Abstand gap
  startBurst(n, gap) { this.burstLeft = n; this.burstGap = gap; this.burstTimer = 0; }

  updateBurst(dt, muzzleFn, accuracy, damage) {
    if (!this.burstLeft) return;
    this.burstTimer -= dt;
    if (this.burstTimer > 0) return;
    this.burstTimer = this.burstGap;
    this.burstLeft--;
    this.game.enemyFire(muzzleFn(), accuracy, damage);
  }
}

// ---------------------------------------------------------------------------
// Soldat: läuft auf den Turm zu, bleibt stehen und schiesst. Manche tragen Raketenwerfer.
// ---------------------------------------------------------------------------
export class Soldier extends Enemy {
  constructor(game, x, z) {
    super(game, { kind: 'soldier', name: 'Soldat', hp: 30, score: 10, scale: 1.6 });
    const g = this.mesh;
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(0.12 * side, 0.9, 0);
      g.add(hip);
      part(hip, GEO.box, MAT.khaki, [0.17, 0.85, 0.2], [0, -0.42, 0]);
      part(hip, GEO.box, MAT.tire, [0.18, 0.12, 0.3], [0, -0.85, 0.04]);
      this.legs.push(hip);
    }
    part(g, GEO.box, MAT.olive, [0.46, 0.62, 0.28], [0, 1.22, 0]);
    part(g, GEO.box, MAT.oliveDark, [0.5, 0.36, 0.34], [0, 1.28, 0.01]);
    part(g, GEO.box, MAT.skin, [0.22, 0.24, 0.22], [0, 1.66, 0]);
    part(g, GEO.box, MAT.oliveDark, [0.32, 0.13, 0.34], [0, 1.81, 0]);
    part(g, GEO.box, MAT.olive, [0.13, 0.5, 0.13], [-0.27, 1.3, 0.16], [-1.1, 0, 0.25]);
    part(g, GEO.box, MAT.olive, [0.13, 0.5, 0.13], [0.27, 1.3, 0.16], [-1.1, 0, -0.25]);

    this.rpg = Math.random() < game.rpgChance();
    const weapon = [];
    if (this.rpg) {
      weapon.push(part(g, GEO.cyl, MAT.oliveDark, [0.09, 1.2, 0.09], [0.22, 1.62, 0.1], [Math.PI / 2, 0, 0]));
      weapon.push(part(g, GEO.cone, MAT.olive, [0.13, 0.35, 0.13], [0.22, 1.62, 0.85], [Math.PI / 2, 0, 0]));
    } else {
      weapon.push(part(g, GEO.box, MAT.metal, [0.07, 0.1, 0.85], [0.1, 1.2, 0.4]));
    }
    this.useModel(weapon);
    if (this.model?.action) this.model.action.time = Math.random() * this.model.action.getClip().duration;

    g.position.set(x, heightAt(x, z), z);
    g.rotation.y = yawToTower(x, z);
    this.speed = rnd(3.2, 4.8);
    this.stopDist = rnd(60, 130);
    this.fireTimer = rnd(0.5, 2.5);
    this.phase = rnd(0, 10);
    this.addSphere(0, 1.1, 0, 0.75);
  }

  update(dt) {
    const p = this.pos;
    if (!this.alive) {
      // umfallen, liegen bleiben, versinken
      this.deadTime += dt;
      this.mesh.rotation.x = -Math.min(1, this.deadTime / 0.4) * Math.PI / 2;
      if (this.deadTime > 6) p.y -= dt * 0.4;
      if (this.deadTime > 9) this.remove();
      return;
    }
    const d = this.distance();
    this.mesh.rotation.y = yawToTower(p.x, p.z);
    if (d > this.stopDist) {
      const step = this.speed * dt / d;
      p.x -= p.x * step;
      p.z -= p.z * step;
      this.phase += dt * this.speed * 2.4;
      const swing = Math.sin(this.phase) * 0.6;
      this.legs[0].rotation.x = swing;
      this.legs[1].rotation.x = -swing;
      this.model?.mixer?.update(dt * this.speed / 3.6);
    } else {
      this.legs[0].rotation.x = this.legs[1].rotation.x = 0;
      this.fireTimer -= dt;
      if (this.fireTimer <= 0) {
        if (this.rpg) {
          this.game.launch('rocket', this.worldPoint(0.22, 1.62, 1.1));
          this.fireTimer = rnd(8, 12);
        } else {
          this.startBurst(3, 0.13);
          this.fireTimer = rnd(2, 4.5);
        }
      }
      this.updateBurst(dt, () => this.worldPoint(0.1, 1.2, 0.85), 0.09, 1.5);
    }
    p.y = heightAt(p.x, p.z);
  }

  die() {
    this.legs[0].rotation.x = this.legs[1].rotation.x = 0;
  }
}

// ---------------------------------------------------------------------------
// Jeep: rast heran und kreist mit aufgesessenem MG um den Turm
// ---------------------------------------------------------------------------
export class Jeep extends Enemy {
  constructor(game, x, z) {
    super(game, { kind: 'jeep', name: 'Jeep', hp: 220, score: 50, armored: true, scale: 1.3 });
    const g = this.mesh;
    part(g, GEO.box, MAT.sand, [2.0, 0.65, 4.2], [0, 0.95, 0]);
    part(g, GEO.box, MAT.sandDark, [1.9, 0.25, 1.5], [0, 1.38, 1.25]);
    part(g, GEO.box, MAT.glass, [1.8, 0.55, 0.06], [0, 1.6, 0.45], [-0.3, 0, 0]);
    part(g, GEO.box, MAT.sandDark, [0.5, 0.5, 0.5], [-0.45, 1.45, -0.1]);
    part(g, GEO.box, MAT.sandDark, [0.5, 0.5, 0.5], [0.45, 1.45, -0.1]);
    part(g, GEO.box, MAT.metal, [2.0, 0.08, 0.08], [0, 2.05, -0.35]);
    part(g, GEO.box, MAT.metal, [0.08, 0.8, 0.08], [-0.95, 1.65, -0.35]);
    part(g, GEO.box, MAT.metal, [0.08, 0.8, 0.08], [0.95, 1.65, -0.35]);
    part(g, GEO.box, MAT.metal, [0.1, 1.0, 0.1], [0, 1.8, -1.1]);
    this.wheels = [];
    for (const [wx, wz] of [[-1.02, 1.4], [1.02, 1.4], [-1.02, -1.4], [1.02, -1.4]]) {
      this.wheels.push(part(g, GEO.wheel, MAT.tire, [0.32, 0.46, 0.46], [wx, 0.46, wz]));
    }
    // Schütze mit MG, dreht sich zum Turm
    this.turret = new THREE.Group();
    this.turret.position.set(0, 2.3, -1.1);
    g.add(this.turret);
    part(this.turret, GEO.box, MAT.metal, [0.16, 0.18, 1.2], [0, 0, 0.35]);
    part(this.turret, GEO.box, MAT.metal, [0.3, 0.3, 0.06], [0, 0.05, 0.1]);
    part(this.turret, GEO.box, MAT.olive, [0.45, 0.6, 0.28], [0, -0.15, -0.5]);
    part(this.turret, GEO.box, MAT.skin, [0.22, 0.24, 0.22], [0, 0.3, -0.5]);
    part(this.turret, GEO.box, MAT.oliveDark, [0.32, 0.13, 0.34], [0, 0.45, -0.5]);

    this.useModel();
    g.position.set(x, heightAt(x, z), z);
    g.rotation.y = yawToTower(x, z);
    this.speed = rnd(15, 19);
    this.orbitR = rnd(100, 150);
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.fireTimer = rnd(1, 3);
    this.addSphere(0, 1.15, 1.0, 1.5);
    this.addSphere(0, 1.15, -1.0, 1.5);
    this.addSphere(0, 2.2, -1.2, 0.7);
  }

  update(dt) {
    if (!this.alive) return this.updateWreck(dt);
    const p = this.pos, d = this.distance();
    let desired;
    if (d > this.orbitR + 20) {
      desired = yawToTower(p.x, p.z);
    } else {
      // tangential um den Turm, mit Korrektur zum Wunschradius
      const corr = clamp((d - this.orbitR) / 30, -1, 1);
      const vx = -p.z / d * this.orbitDir - p.x / d * corr;
      const vz = p.x / d * this.orbitDir - p.z / d * corr;
      desired = Math.atan2(vx, vz);
    }
    this.turnTowards(desired, 1.3, dt);
    const f = this.forward();
    p.x += f.x * this.speed * dt;
    p.z += f.z * this.speed * dt;
    p.y = heightAt(p.x, p.z);
    for (const w of this.wheels) w.rotation.x += this.speed * dt / 0.46;
    this.turret.rotation.y = wrapAngle(yawToTower(p.x, p.z) - this.mesh.rotation.y);

    if (d < 260) {
      this.fireTimer -= dt;
      if (this.fireTimer <= 0) { this.startBurst(5, 0.1); this.fireTimer = rnd(2, 3.5); }
      this.updateBurst(dt, () => this.worldPoint(0, 0, 0.95, this.turret), 0.09, 2.5);
    }
  }

  die() { this.wreck(1.2); }
}

// ---------------------------------------------------------------------------
// Lastwagen: bringt sechs Soldaten, lädt sie ab und fährt wieder weg
// ---------------------------------------------------------------------------
export class Truck extends Enemy {
  constructor(game, x, z) {
    super(game, { kind: 'truck', name: 'Lastwagen', hp: 450, score: 80, armored: true, scale: 1.25 });
    const g = this.mesh;
    part(g, GEO.box, MAT.metal, [2.1, 0.3, 6.4], [0, 0.8, 0]);
    part(g, GEO.box, MAT.sand, [2.3, 1.5, 1.8], [0, 1.7, 2.3]);
    part(g, GEO.box, MAT.sandDark, [2.2, 0.8, 1.0], [0, 1.25, 3.55]);
    part(g, GEO.box, MAT.glass, [2.0, 0.6, 0.06], [0, 2.1, 3.21]);
    part(g, GEO.box, MAT.sandDark, [2.4, 0.5, 4.2], [0, 1.2, -0.9]);
    part(g, GEO.box, MAT.canvas, [2.4, 1.7, 4.1], [0, 2.3, -0.9]);
    this.wheels = [];
    for (const wz of [2.4, -0.7, -2.2]) for (const wx of [-1.05, 1.05]) {
      this.wheels.push(part(g, GEO.wheel, MAT.tire, [0.35, 0.55, 0.55], [wx, 0.55, wz]));
    }
    this.useModel();
    g.position.set(x, heightAt(x, z), z);
    g.rotation.y = yawToTower(x, z);
    this.state = 'approach';
    this.speed = 11;
    this.cargo = 6;
    this.unloadR = rnd(150, 190);
    this.timer = 0;
    this.addSphere(0, 1.7, 2.4, 1.6);
    this.addSphere(0, 1.9, -0.1, 1.9);
    this.addSphere(0, 1.9, -2.1, 1.9);
  }

  update(dt) {
    if (!this.alive) return this.updateWreck(dt);
    const p = this.pos, d = this.distance();
    let speed = 0;
    if (this.state === 'approach') {
      this.turnTowards(yawToTower(p.x, p.z), 0.8, dt);
      speed = this.speed;
      if (d < this.unloadR) { this.state = 'unload'; this.timer = 0.8; }
    } else if (this.state === 'unload') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.cargo > 0) {
          const s = this.worldPoint(rnd(-0.7, 0.7), 0, -3.8);
          this.game.spawn('soldier', s.x, s.z);
          this.cargo--;
          this.timer = 0.45;
        } else {
          this.state = 'leave';
          this.escaping = true;
        }
      }
    } else {
      this.turnTowards(Math.atan2(p.x, p.z), 0.6, dt);
      speed = this.speed;
      if (d > 620) this.remove();
    }
    const f = this.forward();
    p.x += f.x * speed * dt;
    p.z += f.z * speed * dt;
    p.y = heightAt(p.x, p.z);
    for (const w of this.wheels) w.rotation.x += speed * dt / 0.55;
  }

  die() { this.wreck(1.6); }
}

// ---------------------------------------------------------------------------
// Panzer: langsam, sehr robust, schiesst mit der Kanone auf den Turm
// ---------------------------------------------------------------------------
export class Tank extends Enemy {
  constructor(game, x, z) {
    super(game, { kind: 'tank', name: 'Panzer', hp: 1600, score: 300, armored: true, scale: 1.3 });
    const g = this.mesh;
    part(g, GEO.box, MAT.olive, [3.1, 1.0, 6.0], [0, 1.05, 0]);
    part(g, GEO.box, MAT.olive, [3.1, 0.7, 1.2], [0, 1.0, 3.2], [0.7, 0, 0]);
    part(g, GEO.box, MAT.tire, [0.75, 1.05, 6.6], [-1.75, 0.6, 0]);
    part(g, GEO.box, MAT.tire, [0.75, 1.05, 6.6], [1.75, 0.6, 0]);
    part(g, GEO.box, MAT.oliveDark, [0.8, 0.12, 6.6], [-1.75, 1.18, 0]);
    part(g, GEO.box, MAT.oliveDark, [0.8, 0.12, 6.6], [1.75, 1.18, 0]);
    part(g, GEO.box, MAT.oliveDark, [2.2, 0.3, 1.2], [0, 1.65, -2.4]);

    this.turret = new THREE.Group();
    this.turret.position.set(0, 1.55, -0.3);
    g.add(this.turret);
    part(this.turret, GEO.box, MAT.olive, [2.4, 0.85, 3.0], [0, 0.42, 0]);
    part(this.turret, GEO.box, MAT.oliveDark, [1.0, 0.6, 0.5], [0, 0.45, 1.6]);
    part(this.turret, GEO.cyl, MAT.oliveDark, [0.42, 0.14, 0.42], [-0.5, 0.92, -0.5]);
    part(this.turret, GEO.box, MAT.metal, [0.03, 2.2, 0.03], [0.8, 1.9, -1.2]);
    this.barrel = new THREE.Group();
    this.barrel.position.set(0, 0.45, 1.75);
    this.turret.add(this.barrel);
    part(this.barrel, GEO.cyl, MAT.oliveDark, [0.14, 4.3, 0.14], [0, 0, 2.15], [Math.PI / 2, 0, 0]);
    part(this.barrel, GEO.cyl, MAT.metal, [0.21, 0.4, 0.21], [0, 0, 4.3], [Math.PI / 2, 0, 0]);

    this.useModel();
    g.position.set(x, heightAt(x, z), z);
    g.rotation.y = yawToTower(x, z);
    this.speed = 3.6;
    this.stopR = rnd(170, 230);
    this.reload = rnd(4, 7);
    this.recoil = 0;
    this.addSphere(0, 1.2, 1.7, 2.3);
    this.addSphere(0, 1.2, -1.7, 2.3);
    this.addSphere(0, 2.1, -0.3, 1.6);
  }

  update(dt) {
    if (!this.alive) return this.updateWreck(dt);
    const p = this.pos, d = this.distance();
    if (d > this.stopR) {
      this.turnTowards(yawToTower(p.x, p.z), 0.35, dt);
      const f = this.forward();
      p.x += f.x * this.speed * dt;
      p.z += f.z * this.speed * dt;
      p.y = heightAt(p.x, p.z);
    }
    const want = wrapAngle(yawToTower(p.x, p.z) - this.mesh.rotation.y);
    const diff = wrapAngle(want - this.turret.rotation.y);
    this.turret.rotation.y += clamp(diff, -0.5 * dt, 0.5 * dt);

    this.recoil *= Math.exp(-4 * dt);
    this.barrel.position.z = 1.75 - this.recoil * 0.7;

    this.reload -= dt;
    if (this.reload <= 0 && Math.abs(diff) < 0.04 && d < 450) {
      const muzzle = this.worldPoint(0, 0, 4.6, this.barrel);
      this.game.launch('shell', muzzle);
      this.game.effects.muzzleBlast(muzzle, 1.4);
      this.game.audio.cannon(muzzle.length());
      this.recoil = 1;
      this.reload = rnd(6, 9);
    }
  }

  die() { this.wreck(2.2); }
}

// ---------------------------------------------------------------------------
// Hubschrauber: kreist um den Turm, feuert Raketen und Bordkanone
// ---------------------------------------------------------------------------
export class Heli extends Enemy {
  constructor(game, x, z) {
    super(game, { kind: 'heli', name: 'Hubschrauber', hp: 800, score: 250, air: true, armored: true, scale: 1.4 });
    const g = this.mesh;
    part(g, GEO.box, MAT.grey, [1.8, 1.7, 3.8], [0, 0, 0]);
    part(g, GEO.box, MAT.grey, [1.4, 1.2, 1.4], [0, -0.2, 2.4]);
    part(g, GEO.box, MAT.glass, [1.3, 0.8, 1.3], [0, 0.35, 2.4], [0.35, 0, 0]);
    part(g, GEO.box, MAT.grey, [0.45, 0.45, 5.2], [0, 0.35, -4.2]);
    part(g, GEO.box, MAT.greyDark, [0.15, 1.5, 0.9], [0, 0.95, -6.6]);
    part(g, GEO.box, MAT.greyDark, [2.0, 0.1, 0.5], [0, 0.45, -6.2]);
    part(g, GEO.box, MAT.greyDark, [3.6, 0.12, 0.7], [0, -0.3, 0.3]);
    for (const sx of [-1, 1]) {
      part(g, GEO.cyl, MAT.greyDark, [0.22, 1.4, 0.22], [1.6 * sx, -0.55, 0.4], [Math.PI / 2, 0, 0]);
      part(g, GEO.box, MAT.metal, [0.08, 0.08, 3.4], [0.9 * sx, -1.35, 0.2]);
      part(g, GEO.box, MAT.metal, [0.06, 0.5, 0.06], [0.9 * sx, -1.1, 1.0]);
      part(g, GEO.box, MAT.metal, [0.06, 0.5, 0.06], [0.9 * sx, -1.1, -0.6]);
    }
    part(g, GEO.cyl, MAT.metal, [0.15, 0.5, 0.15], [0, 1.05, 0]);
    this.rotor = new THREE.Group();
    this.rotor.position.set(0, 1.3, 0);
    g.add(this.rotor);
    part(this.rotor, GEO.box, MAT.metal, [11, 0.05, 0.35], [0, 0, 0]);
    part(this.rotor, GEO.box, MAT.metal, [0.35, 0.05, 11], [0, 0, 0]);
    this.tailRotor = new THREE.Group();
    this.tailRotor.position.set(0.15, 1.0, -6.6);
    g.add(this.tailRotor);
    part(this.tailRotor, GEO.box, MAT.metal, [0.04, 2.0, 0.2], [0, 0, 0]);

    this.useModel();
    this.alt = rnd(35, 55);
    g.position.set(x, heightAt(x, z) + this.alt, z);
    g.rotation.y = yawToTower(x, z);
    this.orbitR = rnd(150, 200);
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.vel = new THREE.Vector3();
    this.rocketTimer = rnd(3, 5);
    this.gunTimer = rnd(2, 4);
    this.salvo = 0;
    this.salvoTimer = 0;
    this.addSphere(0, 0, 0.8, 1.9);
    this.addSphere(0, 0, -1.4, 1.8);
    this.addSphere(0, 0.35, -4.5, 1.0);
  }

  update(dt) {
    this.age += dt;
    const p = this.pos;
    this.rotor.rotation.y += (this.alive ? 32 : 10) * dt;
    this.tailRotor.rotation.x += 40 * dt;
    this.model?.spin('rotor', (this.alive ? 32 : 10) * dt);
    if (!this.alive) return this.updateFalling(dt);

    const d = this.distance();
    let tx, tz, speed;
    if (d > this.orbitR + 30) {
      tx = -p.x / d; tz = -p.z / d; speed = 30;
    } else {
      const corr = clamp((d - this.orbitR) / 40, -1, 1);
      tx = -p.z / d * this.orbitDir - p.x / d * corr;
      tz = p.x / d * this.orbitDir - p.z / d * corr;
      const len = Math.hypot(tx, tz); tx /= len; tz /= len;
      speed = 17;
    }
    this.vel.x += (tx * speed - this.vel.x) * Math.min(1, dt * 0.8);
    this.vel.z += (tz * speed - this.vel.z) * Math.min(1, dt * 0.8);
    p.x += this.vel.x * dt;
    p.z += this.vel.z * dt;
    p.y = heightAt(p.x, p.z) + this.alt + Math.sin(this.age * 0.7) * 3;

    // schaut immer zum Turm, neigt sich in Flugrichtung
    const yaw = yawToTower(p.x, p.z);
    this.mesh.rotation.y = yaw;
    const fwd = this.vel.x * Math.sin(yaw) + this.vel.z * Math.cos(yaw);
    const side = -this.vel.x * Math.cos(yaw) + this.vel.z * Math.sin(yaw);
    this.mesh.rotation.x = clamp(fwd * 0.012, -0.3, 0.3);
    this.mesh.rotation.z = clamp(-side * 0.02, -0.4, 0.4);

    if (d < 320) {
      this.rocketTimer -= dt;
      if (this.rocketTimer <= 0) { this.salvo = 2; this.salvoTimer = 0; this.rocketTimer = rnd(5, 8); }
      if (this.salvo > 0) {
        this.salvoTimer -= dt;
        if (this.salvoTimer <= 0) {
          const from = this.worldPoint(this.salvo === 2 ? -1.6 : 1.6, -0.55, 1.3);
          this.game.launch('rocket', from);
          this.salvo--;
          this.salvoTimer = 0.35;
        }
      }
      this.gunTimer -= dt;
      if (this.gunTimer <= 0) { this.startBurst(6, 0.09); this.gunTimer = rnd(2.5, 4); }
      this.updateBurst(dt, () => this.worldPoint(0, -0.9, 3.0), 0.12, 3);
    }
  }

  die() {
    this.state = 'falling';
    this.vy = 0;
    this.game.effects.explosion(this.center(), 0.8);
    this.game.audio.explosion(this.pos.length(), 0.8);
    this.fire = this.game.effects.addFire(this.mesh.position, { life: 30, size: 1.2, height: 0 });
  }

  updateFalling(dt) {
    const p = this.pos;
    if (this.state === 'falling') {
      this.vy -= 12 * dt;
      p.y += this.vy * dt;
      p.x += this.vel.x * dt;
      p.z += this.vel.z * dt;
      this.mesh.rotation.y += 3.5 * dt;
      this.mesh.rotation.z += 0.3 * dt;
      const ground = heightAt(p.x, p.z);
      if (p.y <= ground + 1.2 * this.scale) {
        p.y = ground + 1.2 * this.scale;
        this.mesh.rotation.x = 0.15;
        this.mesh.rotation.z = 0.5;
        this.state = 'wreck';
        this.charMesh();
        this.game.explodeAt(p.clone(), 2, { credit: true });
        this.fire.life = 16;
        this.fire.height = 1;
      }
      return;
    }
    this.updateWreck(dt);
  }
}

// ---------------------------------------------------------------------------
// Flugzeug: Tiefflug über den Turm mit Bordkanone und Raketen, mehrere Anflüge
// ---------------------------------------------------------------------------
export class Plane extends Enemy {
  constructor(game) {
    super(game, { kind: 'plane', name: 'Kampfjet', hp: 350, score: 200, air: true, armored: true, scale: 1.4 });
    const g = this.mesh;
    part(g, GEO.cyl, MAT.greyDark, [0.75, 9, 0.75], [0, 0, 0], [Math.PI / 2, 0, 0]);
    part(g, GEO.cone, MAT.greyDark, [0.75, 2, 0.75], [0, 0, 5.5], [Math.PI / 2, 0, 0]);
    part(g, GEO.box, MAT.glass, [0.75, 0.6, 2], [0, 0.65, 2.4]);
    part(g, GEO.box, MAT.grey, [11, 0.18, 2.4], [0, -0.1, 0]);
    part(g, GEO.box, MAT.grey, [4.2, 0.12, 1.3], [0, 0.1, -3.9]);
    part(g, GEO.box, MAT.grey, [0.15, 2, 1.5], [0, 1.1, -3.8]);
    part(g, GEO.cyl, MAT.metal, [0.2, 1.6, 0.2], [-2.5, -0.4, 0.4], [Math.PI / 2, 0, 0]);
    part(g, GEO.cyl, MAT.metal, [0.2, 1.6, 0.2], [2.5, -0.4, 0.4], [Math.PI / 2, 0, 0]);
    part(g, GEO.cyl, MAT.glow, [0.55, 0.1, 0.55], [0, 0, -4.55], [Math.PI / 2, 0, 0]);

    this.useModel();
    this.speed = 95;
    this.passes = 0;
    this.dir = new THREE.Vector3();
    const a = Math.random() * Math.PI * 2;
    g.position.set(Math.sin(a) * 1150, 0, Math.cos(a) * 1150);
    this.newPass();
    this.addSphere(0, 0, 2.2, 2.6);
    this.addSphere(0, 0, -2.2, 2.6);
    this.addSphere(-4, 0, 0, 2.0);
    this.addSphere(4, 0, 0, 2.0);
  }

  newPass() {
    const p = this.pos;
    const lateral = rnd(-50, 50);
    const toward = new THREE.Vector3(-p.x, 0, -p.z).normalize();
    const side = new THREE.Vector3(-toward.z, 0, toward.x);
    const aim = side.multiplyScalar(lateral);
    this.dir.set(aim.x - p.x, 0, aim.z - p.z).normalize();
    this.alt = rnd(80, 130);
    p.y = this.alt;
    this.mesh.rotation.set(0, Math.atan2(this.dir.x, this.dir.z), 0);
    this.rocketsFired = false;
    this.whooshed = false;
    this.fireTimer = 0;
  }

  update(dt) {
    this.age += dt;
    const p = this.pos;
    if (!this.alive) return this.updateFalling(dt);

    p.addScaledVector(this.dir, this.speed * dt);
    p.y = this.alt;
    this.mesh.rotation.z = Math.sin(this.age * 0.8) * 0.12;
    const d = this.distance();
    const approaching = p.x * this.dir.x + p.z * this.dir.z < 0;

    if (approaching && d < 650 && d > 170) {
      this.fireTimer -= dt;
      if (this.fireTimer <= 0) {
        this.fireTimer = 0.08;
        this.game.enemyFire(this.worldPoint(0, -0.4, 5.5), 0.05, 4);
      }
      if (!this.rocketsFired && d < 520) {
        this.rocketsFired = true;
        this.game.launch('rocket', this.worldPoint(-2.5, -0.5, 1.5));
        this.game.launch('rocket', this.worldPoint(2.5, -0.5, 1.5));
      }
    }
    if (!this.whooshed && d < 320) {
      this.whooshed = true;
      this.game.audio.jet(Math.hypot(d, this.alt));
    }
    if (!approaching && d > 1150) {
      this.passes++;
      this.escaping = true;
      if (this.passes >= 3) this.remove();
      else this.newPass();
    }
  }

  die() {
    this.vel = this.dir.clone().multiplyScalar(this.speed);
    this.game.effects.explosion(this.center(), 0.8);
    this.game.audio.explosion(this.pos.length(), 0.8);
    this.fire = this.game.effects.addFire(this.mesh.position, { life: 30, size: 1.3, height: 0 });
  }

  updateFalling(dt) {
    const p = this.pos;
    this.vel.y -= 16 * dt;
    p.addScaledVector(this.vel, dt);
    this.mesh.rotation.z += 2.5 * dt;
    this.mesh.rotation.x = clamp(-Math.atan2(this.vel.y, this.speed), -1.2, 1.2);
    if (p.y <= heightAt(p.x, p.z) + 1) {
      this.game.explodeAt(p.clone(), 2.6, { credit: true, playerDamage: 30, playerRadius: 25 });
      this.remove();
    }
  }
}

// ---------------------------------------------------------------------------
// Geschosse der Gegner (Panzergranaten, Raketen). Raketen kann man abschiessen.
// ---------------------------------------------------------------------------
const PROJECTILES = {
  shell: { speed: 170, damage: 22, radius: 7, size: 1.2, miss: 7, shootable: false },
  rocket: { speed: 70, damage: 16, radius: 7, size: 1.0, miss: 6, shootable: true },
};

export class Projectile {
  constructor(game, kind, from) {
    const cfg = PROJECTILES[kind];
    this.game = game;
    this.kind = kind;
    this.cfg = cfg;
    this.shootable = cfg.shootable;
    this.dead = false;
    this.pos = from.clone();

    // Ziel ist der Turm, mit Streuung
    const off = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(cfg.miss);
    this.target = game.target.clone().add(off);
    this.target.y = Math.max(0.5, this.target.y);
    this.vel = this.target.clone().sub(from).normalize().multiplyScalar(cfg.speed);

    this.mesh = new THREE.Group();
    if (kind === 'rocket') {
      part(this.mesh, GEO.cyl, MAT.greyDark, [0.1, 1.0, 0.1], [0, 0, 0], [Math.PI / 2, 0, 0]);
      part(this.mesh, GEO.cone, MAT.olive, [0.1, 0.3, 0.1], [0, 0, 0.65], [Math.PI / 2, 0, 0]);
      part(this.mesh, GEO.ball, MAT.glow, [0.16, 0.16, 0.16], [0, 0, -0.55]);
      game.audio.rocket(from.length());
    } else {
      part(this.mesh, GEO.box, MAT.glow, [0.18, 0.18, 1.4], [0, 0, 0]);
    }
    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.vel.clone().normalize());
    game.scene.add(this.mesh);
  }

  update(dt) {
    this.pos.addScaledVector(this.vel, dt);
    this.mesh.position.copy(this.pos);
    if (this.kind === 'rocket') this.game.effects.trail(this.pos);
    else this.game.effects.glow.spawn({ p: this.pos.toArray(), v: [0, 0, 0], life: 0.12, s0: 1.2, s1: 0.4, c0: [1, 0.7, 0.3] });

    const toTarget = _v.subVectors(this.target, this.pos);
    if (toTarget.dot(this.vel) <= 0) return this.impact(this.target);
    if (this.pos.y < heightAt(this.pos.x, this.pos.z)) this.impact(this.pos);
  }

  impact(at) {
    this.dead = true;
    this.mesh.removeFromParent();
    this.game.explodeAt(at.clone(), this.cfg.size, {
      playerDamage: this.cfg.damage, playerRadius: this.cfg.radius, credit: true,
    });
  }

  shootDown() {
    this.dead = true;
    this.mesh.removeFromParent();
    this.game.explodeAt(this.pos.clone(), 0.6, { credit: true });
  }

  remove() { this.dead = true; this.mesh.removeFromParent(); }
}

// ---------------------------------------------------------------------------
const TYPES = { soldier: Soldier, jeep: Jeep, truck: Truck, tank: Tank, heli: Heli, plane: Plane };

export function createEnemy(game, kind, x, z) {
  return new TYPES[kind](game, x, z);
}
