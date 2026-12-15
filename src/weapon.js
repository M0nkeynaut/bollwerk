// Die Gatling: sechs rotierende Läufe, die erst hochdrehen müssen.
// Modell vor der Kamera, Feuern, Rückstoss, Hitze, Mündungsfeuer, Nachladen.
import * as THREE from 'three';
import { createModel } from './models.js';

const BASE = {
  magSize: 300,      // Schuss pro Gurt
  reloadTime: 3.0,   // Sekunden
  fireRate: 22,      // Schuss pro Sekunde bei voller Drehzahl
  heatPerShot: 0.016,
  spinUp: 2.4,       // wie schnell die Läufe hochdrehen (pro Sekunde)
};
const FIRE_SPIN = 0.75;  // ab dieser Drehzahl wird geschossen
const PIVOT_Y = -0.6;
const FORWARD = new THREE.Vector3(0, 0, -1);
const _q = new THREE.Quaternion();

export class Gatling {
  constructor(camera, effects, audio) {
    this.camera = camera;
    this.effects = effects;
    this.audio = audio;
    this.onShot = null;   // wird von main.js gesetzt: (muzzle, direction, shotNumber) => void
    this.kick = { pitch: 0, yaw: 0 };
    Object.assign(this, BASE);

    // Drehpunkt unterhalb der Augen, das Modell hängt daran
    this.pivot = new THREE.Group();
    this.pivot.position.set(0.03, PIVOT_Y, -0.55);
    camera.add(this.pivot);
    this.model = new THREE.Group();
    this.pivot.add(this.model);
    this.buildModel();

    // Aufhelllicht, damit die Waffe auch im Gegenlicht erkennbar bleibt
    const fill = new THREE.PointLight(0xffe8cc, 4, 5, 1);
    fill.position.set(0.5, 0.7, 0.2);
    camera.add(fill);
    this.reset();
  }

  // Meshy-Modell statt der einfachen Formen. Mündung, Auswurf und Mündungsfeuer bleiben.
  useModel() {
    const model = createModel('gatling');
    if (!model) return;
    const keep = [this.muzzle, this.ejector];
    for (const child of this.model.children) if (!keep.includes(child)) child.visible = false;
    // Modell ist um seine Mitte zentriert: so weit nach vorne schieben, dass die Laufspitze an der Mündung liegt
    model.object.position.set(0.2, -0.32, -1.15);
    this.muzzle.position.set(0.2, -0.32, -2.05);
    this.ejector.position.set(0.35, -0.3, -0.9);
    this.model.add(model.object);
    this.meshyModel = model;
    // Läufe bekommen eigenes Material, damit nur sie bei Hitze glühen
    this.heatMats = [];
    model.object.getObjectByName('barrels')?.traverse(o => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      this.heatMats.push(o.material);
    });
  }

  // Werte aus den Upgrades übernehmen
  applyMods(m) {
    this.magSize = Math.round(BASE.magSize * m.mag);
    this.reloadTime = BASE.reloadTime * m.reload;
    this.fireRate = BASE.fireRate * m.fireRate;
    this.heatPerShot = BASE.heatPerShot * m.heat;
    this.spinUp = BASE.spinUp * m.spin;
    this.ammo = Math.min(this.ammo, this.magSize);
  }

  reset() {
    this.ammo = this.magSize;
    this.reloading = false;
    this.reloadT = 0;
    this.cooldown = 0;
    this.heat = 0;
    this.spin = 0;
    this.recoil = 0;
    this.flashT = 0;
    this.shots = 0;
    this.ammoBox.position.y = this.ammoBoxY;
  }

  get reloadProgress() { return this.reloading ? this.reloadT / this.reloadTime : 0; }

  buildModel() {
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.45, roughness: 0.42, flatShading: true });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2c3035, metalness: 0.45, roughness: 0.5, flatShading: true });
    const olive = new THREE.MeshStandardMaterial({ color: 0x4e5730, roughness: 0.8, flatShading: true });
    const grip = new THREE.MeshStandardMaterial({ color: 0x3b2c1e, roughness: 0.9 });
    this.barrelMat = new THREE.MeshStandardMaterial({ color: 0x3a3e44, metalness: 0.5, roughness: 0.4, emissive: 0x000000 });

    const box = new THREE.BoxGeometry(1, 1, 1);
    const cylZ = new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2); // Achse entlang z
    const add = (geo, material, s, p, parent = this.model) => {
      const m = new THREE.Mesh(geo, material);
      m.scale.set(...s);
      m.position.set(...p);
      parent.add(m);
      return m;
    };

    // Gehäuse mit Antriebsmotor
    add(cylZ, gunMetal, [0.15, 0.15, 0.42], [0, 0, -0.28]);
    add(cylZ, darkMetal, [0.16, 0.16, 0.04], [0, 0, -0.08]);
    add(box, darkMetal, [0.11, 0.11, 0.26], [0.13, 0.13, -0.3]);
    add(cylZ, gunMetal, [0.05, 0.05, 0.08], [0.13, 0.13, -0.47]);
    add(box, darkMetal, [0.05, 0.12, 0.05], [0, 0.17, -0.25]);

    // Rotierendes Laufbündel
    this.barrels = new THREE.Group();
    this.barrels.position.set(0, 0, -0.5);
    this.model.add(this.barrels);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      add(cylZ, this.barrelMat, [0.026, 0.026, 1.45], [Math.cos(a) * 0.075, Math.sin(a) * 0.075, -0.72], this.barrels);
    }
    add(cylZ, darkMetal, [0.04, 0.04, 1.45], [0, 0, -0.72], this.barrels);
    for (const z of [-0.05, -0.55, -1.15]) add(cylZ, gunMetal, [0.115, 0.115, 0.05], [0, 0, z], this.barrels);
    add(cylZ, darkMetal, [0.11, 0.11, 0.07], [0, 0, -1.42], this.barrels);
    add(box, darkMetal, [0.03, 0.06, 0.3], [0, 0.12, -0.3], this.barrels); // Markierung, damit man das Drehen sieht

    // Griffe mit Abzugsbügel
    for (const sx of [-1, 1]) {
      add(box, darkMetal, [0.035, 0.035, 0.16], [0.13 * sx, -0.02, 0.0]);
      add(box, grip, [0.05, 0.17, 0.05], [0.16 * sx, -0.04, 0.08]);
    }
    add(box, darkMetal, [0.3, 0.035, 0.035], [0, -0.02, 0.06]);

    // Lafette
    add(box, olive, [0.16, 0.2, 0.4], [0, -0.24, -0.3]);
    add(cylZ, darkMetal, [0.05, 0.05, 0.35], [0, -0.34, -0.3]);

    // Munitionskasten links mit Zuführung
    this.ammoBox = new THREE.Group();
    this.ammoBoxY = -0.12;
    this.ammoBox.position.set(-0.4, this.ammoBoxY, -0.25);
    this.model.add(this.ammoBox);
    add(box, olive, [0.26, 0.3, 0.42], [0, 0, 0], this.ammoBox);
    add(box, darkMetal, [0.27, 0.03, 0.12], [0, 0.15, 0.12], this.ammoBox);
    add(box, darkMetal, [0.27, 0.06, 0.04], [0, 0.05, -0.21], this.ammoBox);
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      const seg = add(box, darkMetal, [0.07, 0.05, 0.12], [-0.3 + t * 0.17, 0.08 + Math.sin(t * Math.PI) * 0.07, -0.3]);
      seg.rotation.z = (0.5 - t) * 1.2;
    }

    // Mündungsfeuer: gekreuzte Flächen mit Sterntextur
    const flashMat = new THREE.MeshBasicMaterial({
      map: makeFlashTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false,
    });
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, -2.0);
    this.model.add(this.muzzle);
    this.flash = new THREE.Group();
    this.muzzle.add(this.flash);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), flashMat);
    const side1 = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.2), flashMat);
    side1.rotation.set(Math.PI / 2, 0, 0);
    side1.position.z = -0.45;
    const side2 = side1.clone();
    side2.rotation.set(Math.PI / 2, Math.PI / 2, 0);
    this.flash.add(front, side1, side2);
    this.flash.visible = false;
    this.muzzleLight = new THREE.PointLight(0xffa64d, 0, 10, 1.5);
    this.muzzle.add(this.muzzleLight);

    this.ejector = new THREE.Object3D();
    this.ejector.position.set(0.12, -0.12, -0.3);
    this.model.add(this.ejector);
  }

  startReload() {
    if (this.reloading || this.ammo === this.magSize) return;
    this.reloading = true;
    this.reloadT = 0;
    this.audio.reload();
  }

  // aimWorld: Zielrichtung in Weltkoordinaten, aimCam: dieselbe Richtung im Kamerasystem
  // zoom: 0 = normal, 1 = voll gezoomt (Waffe wird dann aus dem Bild genommen)
  update(dt, triggerHeld, aimWorld, aimCam, zoom = 0) {
    _q.setFromUnitVectors(FORWARD, aimCam);
    this.pivot.quaternion.slerp(_q, 1 - Math.exp(-30 * dt));
    this.pivot.position.y = PIVOT_Y - zoom * 0.7;

    // Läufe drehen hoch, solange der Abzug gedrückt ist
    const wantSpin = triggerHeld && !this.reloading;
    this.spin = wantSpin ? Math.min(1, this.spin + dt * this.spinUp) : Math.max(0, this.spin - dt * 0.7);
    this.barrels.rotation.z += this.spin * 40 * dt;
    this.meshyModel?.spin('barrels', this.spin * 40 * dt);
    this.audio.setMotor(this.spin);

    this.cooldown -= dt;
    if (this.reloading) {
      this.reloadT += dt;
      if (this.reloadT >= this.reloadTime) {
        this.reloading = false;
        this.ammo = this.magSize;
      }
    } else if (triggerHeld && this.spin >= FIRE_SPIN) {
      if (this.ammo <= 0) {
        this.audio.empty();
        this.startReload();
      }
      const rate = this.fireRate * this.spin;
      while (this.cooldown <= 0 && this.ammo > 0) {
        this.shoot(aimWorld);
        this.cooldown += 1 / rate;
      }
    }
    if (this.cooldown < 0) this.cooldown = 0;

    this.heat = Math.max(0, this.heat - dt * 0.3);
    const h = this.heat * this.heat;
    this.barrelMat.emissive.setRGB(h * 1.6, h * 0.35, 0);
    for (const m of this.heatMats || []) m.emissive.setRGB(h * 1.2, h * 0.25, 0);
    this.animate(dt);
  }

  shoot(aimWorld) {
    this.ammo--;
    this.shots++;
    this.heat = Math.min(1, this.heat + this.heatPerShot);
    this.recoil = Math.min(1.2, this.recoil + 0.3);
    this.flashT = 0.035;
    this.audio.gatlingShot();

    // Streuung wächst mit der Hitze
    const spread = 0.003 + this.heat * 0.012;
    const dir = aimWorld.clone();
    dir.x += (Math.random() - 0.5) * 2 * spread;
    dir.y += (Math.random() - 0.5) * 2 * spread;
    dir.z += (Math.random() - 0.5) * 2 * spread;
    dir.normalize();

    this.camera.updateMatrixWorld(true);
    const muzzle = this.muzzle.getWorldPosition(new THREE.Vector3());
    if (this.onShot) this.onShot(muzzle, dir, this.shots);

    // Hülse auswerfen (nur jede zweite, sonst wird es ein Regen)
    if (this.shots % 2 === 0) {
      const ej = this.ejector.getWorldPosition(new THREE.Vector3());
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const vel = right.multiplyScalar(1.5 + Math.random()).add(new THREE.Vector3(0, 1 + Math.random(), 0));
      this.effects.casing(ej, vel);
    }
    if (this.shots % 3 === 0) this.effects.muzzleSmoke(muzzle);

    this.kick.pitch += 0.0011 + this.heat * 0.001;
    this.kick.yaw += (Math.random() - 0.5) * 0.0018;
  }

  takeKick() {
    const k = { ...this.kick };
    this.kick.pitch = this.kick.yaw = 0;
    return k;
  }

  animate(dt) {
    this.recoil *= Math.exp(-18 * dt);
    this.flashT -= dt;
    const flashing = this.flashT > 0;
    this.flash.visible = flashing;
    if (flashing) {
      this.flash.rotation.z = Math.random() * Math.PI;
      this.flash.scale.setScalar(0.7 + Math.random() * 0.5);
    }
    this.muzzleLight.intensity = flashing ? 8 : 0;

    // Nachladebewegung: Waffe kippt weg, Kasten wird getauscht
    let pose = 0, boxDrop = 0;
    if (this.reloading) {
      const k = this.reloadT / this.reloadTime;
      pose = Math.sin(Math.min(1, k) * Math.PI);
      if (k > 0.2 && k < 0.62) boxDrop = Math.sin((k - 0.2) / 0.42 * Math.PI);
    }
    const jitter = this.recoil * 0.006;
    this.model.position.set((Math.random() - 0.5) * jitter, -pose * 0.16 + (Math.random() - 0.5) * jitter, this.recoil * 0.035);
    this.model.rotation.set(this.recoil * 0.015 - pose * 0.08, 0, pose * 0.5);
    this.ammoBox.position.y = this.ammoBoxY - boxDrop * 0.55;
  }
}

function makeFlashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,230,1)');
  grad.addColorStop(0.25, 'rgba(255,210,120,0.95)');
  grad.addColorStop(0.6, 'rgba(255,120,30,0.5)');
  grad.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = grad;
  g.beginPath();
  const spikes = 7;
  for (let i = 0; i <= spikes * 2; i++) {
    const a = i / (spikes * 2) * Math.PI * 2;
    const r = i % 2 === 0 ? 62 : 20;
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
  }
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
