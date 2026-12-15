// Das schwere Maschinengewehr: Modell vor der Kamera, Feuern, Rückstoss,
// Überhitzung (Streuung, glühender Lauf), Mündungsfeuer und Nachladen.
import * as THREE from 'three';

export const MAG_SIZE = 150;
const FIRE_RATE = 11;      // Schuss pro Sekunde
const RELOAD_TIME = 2.6;   // Sekunden
const FORWARD = new THREE.Vector3(0, 0, -1);
const _q = new THREE.Quaternion();

export class HeavyMG {
  constructor(camera, effects, audio) {
    this.camera = camera;
    this.effects = effects;
    this.audio = audio;
    this.onShot = null;   // wird von main.js gesetzt: (muzzle, direction, shotNumber) => void
    this.kick = { pitch: 0, yaw: 0 };

    // Drehpunkt unterhalb der Augen, das Modell hängt daran
    this.pivot = new THREE.Group();
    this.pivot.position.set(0.03, -0.6, -0.55);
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

  reset() {
    this.ammo = MAG_SIZE;
    this.reloading = false;
    this.reloadT = 0;
    this.cooldown = 0;
    this.heat = 0;
    this.recoil = 0;
    this.flashT = 0;
    this.shots = 0;
    this.ammoBox.position.y = this.ammoBoxY;
    this.updateBelt();
  }

  get magSize() { return MAG_SIZE; }
  get reloadProgress() { return this.reloading ? this.reloadT / RELOAD_TIME : 0; }

  buildModel() {
    const gunMetal = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.45, roughness: 0.42, flatShading: true });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2c3035, metalness: 0.45, roughness: 0.5, flatShading: true });
    const olive = new THREE.MeshStandardMaterial({ color: 0x4e5730, roughness: 0.8, flatShading: true });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a14b, metalness: 0.7, roughness: 0.3 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x3b2c1e, roughness: 0.9 });
    this.barrelMat = new THREE.MeshStandardMaterial({ color: 0x3a3e44, metalness: 0.5, roughness: 0.4, emissive: 0x000000 });

    const box = new THREE.BoxGeometry(1, 1, 1);
    const cylZ = new THREE.CylinderGeometry(1, 1, 1, 14).rotateX(Math.PI / 2); // Achse entlang z
    const add = (geo, material, s, p, parent = this.model) => {
      const m = new THREE.Mesh(geo, material);
      m.scale.set(...s);
      m.position.set(...p);
      parent.add(m);
      return m;
    };

    // Gehäuse
    add(box, gunMetal, [0.22, 0.24, 0.78], [0, 0, -0.45]);
    add(box, darkMetal, [0.2, 0.05, 0.62], [0, 0.14, -0.48]);
    add(box, darkMetal, [0.12, 0.08, 0.2], [0, -0.15, -0.35]);
    add(box, gunMetal, [0.24, 0.1, 0.06], [0, -0.04, -0.06]);
    // Lauf mit Kühlmantel und Mündungsbremse
    add(cylZ, darkMetal, [0.07, 0.07, 0.5], [0, 0.01, -1.05]);
    add(cylZ, this.barrelMat, [0.042, 0.042, 1.55], [0, 0.01, -1.6]);
    add(cylZ, darkMetal, [0.075, 0.075, 0.18], [0, 0.01, -2.4]);
    for (let i = 0; i < 4; i++) add(cylZ, darkMetal, [0.055, 0.055, 0.03], [0, 0.01, -1.45 - i * 0.22]);
    // Tragegriff und Visier
    add(box, darkMetal, [0.03, 0.08, 0.03], [0, 0.18, -0.85]);
    add(box, darkMetal, [0.03, 0.08, 0.03], [0, 0.18, -1.05]);
    add(box, grip, [0.04, 0.04, 0.26], [0, 0.23, -0.95]);
    add(box, darkMetal, [0.05, 0.09, 0.012], [0, 0.21, -0.2]);
    add(box, darkMetal, [0.012, 0.08, 0.012], [0, 0.08, -2.3]);
    // Spatengriffe
    for (const sx of [-1, 1]) {
      add(box, darkMetal, [0.035, 0.035, 0.12], [0.1 * sx, -0.02, -0.02]);
      add(box, grip, [0.05, 0.17, 0.05], [0.13 * sx, -0.04, 0.05]);
    }
    add(box, darkMetal, [0.1, 0.035, 0.03], [0, 0.0, 0.03]);
    // Lafette
    add(box, olive, [0.14, 0.2, 0.36], [0, -0.22, -0.55]);
    add(cylZ, darkMetal, [0.04, 0.04, 0.3], [0, -0.3, -0.55]);

    // Munitionskasten mit Gurt
    this.ammoBox = new THREE.Group();
    this.ammoBoxY = -0.07;
    this.ammoBox.position.set(-0.27, this.ammoBoxY, -0.48);
    this.model.add(this.ammoBox);
    add(box, olive, [0.2, 0.24, 0.36], [0, 0, 0], this.ammoBox);
    add(box, darkMetal, [0.21, 0.02, 0.1], [0, 0.12, 0.1], this.ammoBox);
    this.belt = [];
    const roundGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.11, 6);
    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const r = add(roundGeo, brass, [1, 1, 1], [-0.17 + t * 0.07, 0.04 + Math.sin(t * Math.PI) * 0.06, -0.48 + (i % 2) * 0.004]);
      r.rotation.z = Math.PI / 2;
      this.belt.push(r);
    }

    // Mündungsfeuer: drei gekreuzte Flächen mit Sterntextur
    const tex = makeFlashTexture();
    const flashMat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, toneMapped: false,
    });
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.01, -2.5);
    this.model.add(this.muzzle);
    this.flash = new THREE.Group();
    this.muzzle.add(this.flash);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), flashMat);
    const side1 = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.1), flashMat);
    side1.rotation.set(Math.PI / 2, 0, 0);
    side1.position.z = -0.4;
    const side2 = side1.clone();
    side2.rotation.set(Math.PI / 2, Math.PI / 2, 0);
    this.flash.add(front, side1, side2);
    this.flash.visible = false;
    this.muzzleLight = new THREE.PointLight(0xffa64d, 0, 10, 1.5);
    this.muzzle.add(this.muzzleLight);

    this.ejector = new THREE.Object3D();
    this.ejector.position.set(0.13, 0, -0.45);
    this.model.add(this.ejector);
  }

  updateBelt() {
    const visible = this.reloading ? 0 : Math.min(this.ammo, this.belt.length);
    this.belt.forEach((r, i) => { r.visible = i < visible; });
  }

  startReload() {
    if (this.reloading || this.ammo === MAG_SIZE) return;
    this.reloading = true;
    this.reloadT = 0;
    this.audio.reload();
  }

  // aimWorld: Zielrichtung in Weltkoordinaten, aimCam: dieselbe Richtung im Kamerasystem
  update(dt, triggerHeld, aimWorld, aimCam) {
    _q.setFromUnitVectors(FORWARD, aimCam);
    this.pivot.quaternion.slerp(_q, 1 - Math.exp(-30 * dt));

    this.cooldown -= dt;
    if (this.reloading) {
      this.reloadT += dt;
      if (this.reloadT >= RELOAD_TIME) {
        this.reloading = false;
        this.ammo = MAG_SIZE;
        this.updateBelt();
      }
    } else if (triggerHeld) {
      if (this.ammo <= 0) {
        this.audio.empty();
        this.startReload();
      }
      while (this.cooldown <= 0 && this.ammo > 0) {
        this.shoot(aimWorld);
        this.cooldown += 1 / FIRE_RATE;
      }
    }
    if (this.cooldown < 0) this.cooldown = 0;

    this.heat = Math.max(0, this.heat - dt * 0.22);
    const h = this.heat * this.heat;
    this.barrelMat.emissive.setRGB(h * 1.6, h * 0.35, 0);

    this.animate(dt);
  }

  shoot(aimWorld) {
    this.ammo--;
    this.shots++;
    this.heat = Math.min(1, this.heat + 0.033);
    this.recoil = Math.min(1.4, this.recoil + 0.55);
    this.flashT = 0.04;
    this.updateBelt();
    this.audio.gunshot();

    // Streuung wächst mit der Hitze
    const spread = 0.0025 + this.heat * 0.011;
    const dir = aimWorld.clone();
    dir.x += (Math.random() - 0.5) * 2 * spread;
    dir.y += (Math.random() - 0.5) * 2 * spread;
    dir.z += (Math.random() - 0.5) * 2 * spread;
    dir.normalize();

    this.camera.updateMatrixWorld(true);
    const muzzle = this.muzzle.getWorldPosition(new THREE.Vector3());
    if (this.onShot) this.onShot(muzzle, dir, this.shots);

    // Hülse auswerfen
    const ej = this.ejector.getWorldPosition(new THREE.Vector3());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const vel = right.multiplyScalar(1.5 + Math.random()).add(new THREE.Vector3(0, 1.8 + Math.random(), 0));
    this.effects.casing(ej, vel);
    if (this.shots % 2 === 0) this.effects.muzzleSmoke(muzzle);

    this.kick.pitch += 0.0022 + this.heat * 0.0015;
    this.kick.yaw += (Math.random() - 0.5) * 0.0025;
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
      this.flash.scale.setScalar(0.75 + Math.random() * 0.5);
    }
    this.muzzleLight.intensity = flashing ? 8 : 0;

    // Nachladebewegung: Waffe kippt weg, Kasten wird getauscht
    let pose = 0, boxDrop = 0;
    if (this.reloading) {
      const k = this.reloadT / RELOAD_TIME;
      pose = Math.sin(Math.min(1, k) * Math.PI);
      if (k > 0.2 && k < 0.62) boxDrop = Math.sin((k - 0.2) / 0.42 * Math.PI);
    }
    const shakeX = (Math.random() - 0.5) * this.recoil * 0.006;
    this.model.position.set(shakeX, -pose * 0.16, this.recoil * 0.045);
    this.model.rotation.set(this.recoil * 0.025 - pose * 0.08, 0, pose * 0.5);
    this.ammoBox.position.y = this.ammoBoxY - boxDrop * 0.55;
  }
}

function makeFlashTexture() {
  const size = 128, c = document.createElement('canvas');
  c.width = c.height = size;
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
