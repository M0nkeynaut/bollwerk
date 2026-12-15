// Effekte: Partikel (Feuer, Rauch, Funken, Staub), Leuchtspurgeschosse,
// umherfliegende Trümmer, Patronenhülsen, Explosionen und Kamerawackeln.
import * as THREE from 'three';
import { heightAt, PLATFORM_TOP, PLATFORM_HALF, HORIZON_COLOR } from './world.js';

const WIND = new THREE.Vector3(1.8, 0, 0.7);
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------------------
// Partikel als GPU-Punkte: eine Ebene leuchtend (additiv), eine deckend (Rauch)
// ---------------------------------------------------------------------------
const PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  uniform float uScale;
  uniform float uFogNear, uFogFar;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFog;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
    vColor = aColor;
    vAlpha = aAlpha;
    vFog = smoothstep(uFogNear, uFogFar, -mv.z);
  }`;

const PARTICLE_FRAG = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uAdditive;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFog;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = 1.0 - smoothstep(0.15, 1.0, d);
    if (a <= 0.001) discard;
    vec3 col = mix(vColor, uFogColor, vFog * (1.0 - uAdditive));
    float alpha = a * vAlpha * (1.0 - vFog * uAdditive);
    gl_FragColor = vec4(col, alpha);
  }`;

class ParticleLayer {
  constructor(scene, capacity, additive) {
    this.cap = capacity;
    this.count = 0;
    // Darstellungsdaten (gehen an die Grafikkarte)
    this.pos = new Float32Array(capacity * 3);
    this.color = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    // Simulationsdaten
    this.vel = new Float32Array(capacity * 3);
    this.c0 = new Float32Array(capacity * 3);
    this.c1 = new Float32Array(capacity * 3);
    this.s0 = new Float32Array(capacity);
    this.s1 = new Float32Array(capacity);
    this.a0 = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    this.fadeIn = new Float32Array(capacity);

    const geo = new THREE.BufferGeometry();
    const attr = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr(this.pos, 3));
    geo.setAttribute('aColor', attr(this.color, 3));
    geo.setAttribute('aSize', attr(this.size, 1));
    geo.setAttribute('aAlpha', attr(this.alpha, 1));
    geo.setDrawRange(0, 0);
    this.geo = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uScale: { value: 600 },
        uFogNear: { value: 200 },
        uFogFar: { value: 1150 },
        uFogColor: { value: new THREE.Color(HORIZON_COLOR) },
        uAdditive: { value: additive ? 1 : 0 },
      },
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  // o: { p: [x,y,z], v: [x,y,z], life, s0, s1, c0: [r,g,b], c1, a0, drag, grav, fadeIn }
  spawn(o) {
    if (this.count >= this.cap) return;
    const i = this.count++, i3 = i * 3;
    this.pos[i3] = o.p[0]; this.pos[i3 + 1] = o.p[1]; this.pos[i3 + 2] = o.p[2];
    this.vel[i3] = o.v[0]; this.vel[i3 + 1] = o.v[1]; this.vel[i3 + 2] = o.v[2];
    const c1 = o.c1 || o.c0;
    this.c0[i3] = o.c0[0]; this.c0[i3 + 1] = o.c0[1]; this.c0[i3 + 2] = o.c0[2];
    this.c1[i3] = c1[0]; this.c1[i3 + 1] = c1[1]; this.c1[i3 + 2] = c1[2];
    this.s0[i] = o.s0; this.s1[i] = o.s1 ?? o.s0;
    this.a0[i] = o.a0 ?? 1;
    this.age[i] = 0;
    this.life[i] = o.life;
    this.drag[i] = o.drag ?? 0;
    this.grav[i] = o.grav ?? 0;
    this.fadeIn[i] = o.fadeIn ?? 60;
    this.size[i] = 0; this.alpha[i] = 0;
  }

  update(dt) {
    for (let i = 0; i < this.count;) {
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      if (t >= 1) { this.removeAt(i); continue; }
      const i3 = i * 3;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= k; this.vel[i3 + 1] = this.vel[i3 + 1] * k - this.grav[i] * dt; this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      for (let c = 0; c < 3; c++) this.color[i3 + c] = this.c0[i3 + c] + (this.c1[i3 + c] - this.c0[i3 + c]) * t;
      this.alpha[i] = this.a0[i] * (1 - t) * Math.min(1, t * this.fadeIn[i]);
      i++;
    }
    this.geo.setDrawRange(0, this.count);
    for (const name of ['position', 'aColor', 'aSize', 'aAlpha']) this.geo.attributes[name].needsUpdate = true;
  }

  // Entfernt Partikel i, indem der letzte an seine Stelle kopiert wird
  removeAt(i) {
    const last = --this.count;
    if (i === last) return;
    const i3 = i * 3, l3 = last * 3;
    for (const arr of [this.pos, this.color, this.vel, this.c0, this.c1]) {
      arr[i3] = arr[l3]; arr[i3 + 1] = arr[l3 + 1]; arr[i3 + 2] = arr[l3 + 2];
    }
    for (const arr of [this.size, this.alpha, this.s0, this.s1, this.a0, this.age, this.life, this.drag, this.grav, this.fadeIn]) {
      arr[i] = arr[last];
    }
  }

  clear() { this.count = 0; this.geo.setDrawRange(0, 0); }
}

// ---------------------------------------------------------------------------
// Leuchtspuren: kurze Linien, die vom Start zum Ziel fliegen
// ---------------------------------------------------------------------------
class TracerSystem {
  constructor(scene, capacity) {
    this.cap = capacity;
    this.list = [];
    this.positions = new Float32Array(capacity * 6);
    this.colors = new Float32Array(capacity * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = geo;
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    this.lines.frustumCulled = false;
    scene.add(this.lines);
  }

  add(from, to, color, speed, length) {
    if (this.list.length >= this.cap) this.list.shift();
    const dir = to.clone().sub(from);
    const maxDist = dir.length();
    dir.divideScalar(maxDist || 1);
    this.list.push({ from: from.clone(), dir, maxDist, dist: 0, speed, length, color });
  }

  update(dt, glowLayer) {
    let n = 0;
    const head = new THREE.Vector3();
    this.list = this.list.filter(t => {
      t.dist += t.speed * dt;
      if (t.dist - t.length > t.maxDist) return false;
      const h = Math.min(t.dist, t.maxDist), tail = Math.max(0, t.dist - t.length);
      head.copy(t.from).addScaledVector(t.dir, h);
      const o = n * 6;
      this.positions[o] = head.x; this.positions[o + 1] = head.y; this.positions[o + 2] = head.z;
      this.positions[o + 3] = t.from.x + t.dir.x * tail;
      this.positions[o + 4] = t.from.y + t.dir.y * tail;
      this.positions[o + 5] = t.from.z + t.dir.z * tail;
      this.colors[o] = t.color[0]; this.colors[o + 1] = t.color[1]; this.colors[o + 2] = t.color[2];
      this.colors[o + 3] = t.color[0] * 0.15; this.colors[o + 4] = t.color[1] * 0.1; this.colors[o + 5] = 0;
      // leuchtender Kopf
      if (t.dist < t.maxDist) {
        glowLayer.spawn({ p: [head.x, head.y, head.z], v: [0, 0, 0], life: 0.04, s0: 0.5, c0: t.color, a0: 0.9 });
      }
      n++;
      return true;
    });
    this.geo.setDrawRange(0, n * 2);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  clear() { this.list.length = 0; this.geo.setDrawRange(0, 0); }
}

// ---------------------------------------------------------------------------
// Feste Kleinteile mit Physik: Trümmerbrocken und Patronenhülsen
// ---------------------------------------------------------------------------
class ChunkPool {
  constructor(scene, geometry, material, capacity, floorFn) {
    this.items = [];
    this.floorFn = floorFn;
    for (let i = 0; i < capacity; i++) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.visible = false;
      scene.add(mesh);
      this.items.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
    this.next = 0;
  }

  spawn(pos, vel, scale, life) {
    const it = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    it.mesh.position.copy(pos);
    it.mesh.scale.setScalar(scale);
    it.mesh.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
    it.mesh.visible = true;
    it.vel.copy(vel);
    it.spin.set(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12));
    it.life = life;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.mesh.visible) continue;
      it.life -= dt;
      if (it.life <= 0) { it.mesh.visible = false; continue; }
      const p = it.mesh.position;
      it.vel.y -= 22 * dt;
      p.addScaledVector(it.vel, dt);
      it.mesh.rotation.x += it.spin.x * dt;
      it.mesh.rotation.y += it.spin.y * dt;
      it.mesh.rotation.z += it.spin.z * dt;
      const floor = this.floorFn(p.x, p.z);
      if (p.y < floor) {
        p.y = floor;
        it.vel.y = Math.abs(it.vel.y) * 0.3;
        it.vel.x *= 0.5; it.vel.z *= 0.5;
        it.spin.multiplyScalar(0.5);
      }
    }
  }

  clear() { for (const it of this.items) it.mesh.visible = false; }
}

// Boden für Hülsen: Plattform oder Gelände
function casingFloor(x, z) {
  if (Math.abs(x) < PLATFORM_HALF && Math.abs(z) < PLATFORM_HALF) return PLATFORM_TOP + 0.08;
  return heightAt(x, z);
}

// ---------------------------------------------------------------------------
// Öffentliche Schnittstelle
// ---------------------------------------------------------------------------
const C = {
  white: [1, 0.95, 0.8], yellow: [1, 0.8, 0.35], orange: [1, 0.45, 0.08], red: [0.55, 0.1, 0.02],
  smokeDark: [0.12, 0.1, 0.09], smokeGrey: [0.35, 0.33, 0.31], smokeLight: [0.55, 0.52, 0.48],
  dust: [0.62, 0.5, 0.35], dirt: [0.3, 0.22, 0.14], blood: [0.35, 0.04, 0.03],
};

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new ParticleLayer(scene, 5000, false);
    this.glow = new ParticleLayer(scene, 5000, true);
    this.smoke.points.renderOrder = 1;
    this.glow.points.renderOrder = 2;
    this.tracers = new TracerSystem(scene, 300);

    const debrisMat = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 1, flatShading: true });
    this.debris = new ChunkPool(scene, new THREE.BoxGeometry(1, 1, 1), debrisMat, 160, heightAt);
    const brass = new THREE.MeshStandardMaterial({ color: 0xc8a04a, metalness: 0.6, roughness: 0.35 });
    const casingGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.1, 6).rotateX(Math.PI / 2);
    this.casings = new ChunkPool(scene, casingGeo, brass, 60, casingFloor);

    this.emitters = [];
    this.flash = new THREE.PointLight(0xffa060, 0, 260, 1.2);
    scene.add(this.flash);
    this.trauma = 0;
    this.time = 0;
  }

  setViewport(height, fovDeg) {
    const scale = height / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
    this.smoke.material.uniforms.uScale.value = scale;
    this.glow.material.uniforms.uScale.value = scale;
  }

  // --- Treffer ---------------------------------------------------------------
  impactGround(p) {
    for (let i = 0; i < 4; i++) {
      this.smoke.spawn({ p: [p.x, p.y + 0.2, p.z], v: [rnd(-1, 1), rnd(1.5, 4), rnd(-1, 1)], life: rnd(0.9, 1.6),
        s0: 0.6, s1: rnd(2.5, 3.5), c0: C.dust, a0: 0.55, drag: 2.5, fadeIn: 20 });
    }
    for (let i = 0; i < 5; i++) {
      this.smoke.spawn({ p: [p.x, p.y + 0.1, p.z], v: [rnd(-2, 2), rnd(4, 8), rnd(-2, 2)], life: 0.6,
        s0: 0.35, s1: 0.25, c0: C.dirt, a0: 0.9, grav: 18 });
    }
  }

  impactMetal(p) {
    this.glow.spawn({ p: [p.x, p.y, p.z], v: [0, 0, 0], life: 0.06, s0: 1.6, s1: 2.2, c0: C.white, a0: 1 });
    for (let i = 0; i < 6; i++) {
      this.glow.spawn({ p: [p.x, p.y, p.z], v: [rnd(-8, 8), rnd(0, 9), rnd(-8, 8)], life: rnd(0.2, 0.45),
        s0: 0.28, s1: 0.1, c0: C.yellow, c1: C.orange, a0: 1, grav: 14 });
    }
    this.smoke.spawn({ p: [p.x, p.y, p.z], v: [0, 1, 0], life: 0.8, s0: 0.5, s1: 2, c0: C.smokeGrey, a0: 0.4, fadeIn: 20 });
  }

  impactFlesh(p) {
    for (let i = 0; i < 4; i++) {
      this.smoke.spawn({ p: [p.x, p.y, p.z], v: [rnd(-1.5, 1.5), rnd(0, 2), rnd(-1.5, 1.5)], life: rnd(0.3, 0.5),
        s0: 0.3, s1: 1.0, c0: C.blood, a0: 0.8, drag: 4 });
    }
  }

  // --- Explosionen -----------------------------------------------------------
  explosion(p, size = 1) {
    const s = size;
    this.glow.spawn({ p: [p.x, p.y + 1, p.z], v: [0, 0, 0], life: 0.18, s0: 9 * s, s1: 16 * s, c0: C.white, c1: C.orange, a0: 1 });
    for (let i = 0; i < 22 * s; i++) {
      const v = randomDir().multiplyScalar(rnd(4, 12) * Math.sqrt(s));
      this.glow.spawn({ p: [p.x, p.y + 0.8, p.z], v: [v.x, Math.abs(v.y) + 2, v.z], life: rnd(0.45, 0.95),
        s0: 2.5 * s, s1: rnd(5, 8) * s, c0: C.yellow, c1: C.red, a0: 0.9, drag: 3.5, grav: -3 });
    }
    for (let i = 0; i < 16 * s; i++) {
      const v = randomDir().multiplyScalar(rnd(1, 4) * s);
      this.smoke.spawn({ p: [p.x + v.x * 0.3, p.y + 1, p.z + v.z * 0.3], v: [v.x + WIND.x, Math.abs(v.y) + 3, v.z + WIND.z],
        life: rnd(3, 5.5), s0: 3 * s, s1: rnd(12, 18) * s, c0: C.smokeDark, c1: C.smokeGrey, a0: 0.8, drag: 1.2, grav: -0.6, fadeIn: 5 });
    }
    for (let i = 0; i < 30 * s; i++) {
      const v = randomDir().multiplyScalar(rnd(10, 28) * Math.sqrt(s));
      this.glow.spawn({ p: [p.x, p.y + 0.5, p.z], v: [v.x, Math.abs(v.y) * 1.3, v.z], life: rnd(0.6, 1.4),
        s0: 0.45, s1: 0.15, c0: C.yellow, c1: C.orange, a0: 1, drag: 0.6, grav: 16 });
    }
    // Staubring am Boden
    for (let i = 0; i < 12 * s; i++) {
      const a = Math.random() * Math.PI * 2, sp = rnd(6, 12) * s;
      this.smoke.spawn({ p: [p.x, p.y + 0.4, p.z], v: [Math.cos(a) * sp, 0.5, Math.sin(a) * sp], life: rnd(1.5, 2.5),
        s0: 2 * s, s1: 7 * s, c0: C.dust, a0: 0.5, drag: 2.2, fadeIn: 10 });
    }
    for (let i = 0; i < 6 * s; i++) {
      const v = randomDir().multiplyScalar(rnd(8, 20));
      v.y = Math.abs(v.y) + 6;
      this.debris.spawn(new THREE.Vector3(p.x, p.y + 1, p.z), v, rnd(0.2, 0.6) * Math.sqrt(s), rnd(2.5, 4));
    }
    this.flash.position.set(p.x, p.y + 4, p.z);
    this.flash.intensity = Math.max(this.flash.intensity, 120 * s);
  }

  // kleiner Feuerstoss (Panzerkanone, Raketenstart)
  muzzleBlast(p, size = 1) {
    this.glow.spawn({ p: [p.x, p.y, p.z], v: [0, 0, 0], life: 0.1, s0: 3 * size, s1: 5 * size, c0: C.white, c1: C.orange });
    for (let i = 0; i < 8; i++) {
      const v = randomDir().multiplyScalar(2);
      this.smoke.spawn({ p: [p.x, p.y, p.z], v: [v.x, v.y + 1, v.z], life: rnd(1.5, 2.5), s0: 1.5 * size, s1: 6 * size,
        c0: C.smokeLight, a0: 0.45, drag: 1.5, fadeIn: 10 });
    }
  }

  muzzleSmoke(p) {
    this.smoke.spawn({ p: [p.x, p.y, p.z], v: [rnd(-0.3, 0.3), rnd(0.4, 1), rnd(-0.3, 0.3)], life: rnd(0.6, 1.0),
      s0: 0.15, s1: 0.9, c0: C.smokeLight, a0: 0.2, drag: 2, fadeIn: 15 });
  }

  trail(p, fire = true) {
    this.smoke.spawn({ p: [p.x, p.y, p.z], v: [rnd(-0.4, 0.4), rnd(0, 0.6), rnd(-0.4, 0.4)], life: rnd(1, 1.6),
      s0: 0.5, s1: 2.6, c0: C.smokeLight, c1: C.smokeGrey, a0: 0.5, drag: 1, fadeIn: 20 });
    if (fire) this.glow.spawn({ p: [p.x, p.y, p.z], v: [0, 0, 0], life: 0.08, s0: 0.9, s1: 0.4, c0: C.yellow, c1: C.orange });
  }

  casing(pos, vel) { this.casings.spawn(pos, vel, 1, 1.6); }

  tracer(from, to, color, speed = 700, length = 14) { this.tracers.add(from, to, color, speed, length); }

  // Brennendes Wrack: target ist ein Vector3, der live mitgelesen wird
  addFire(target, { life = 14, size = 1, height = 1.2 } = {}) {
    const em = { target, life, maxLife: life, size, height, acc: 0 };
    this.emitters.push(em);
    return em;
  }

  addTrauma(amount) { this.trauma = Math.min(1, this.trauma + amount); }

  // Wackeln der Kamera als kleine Winkel (Bogenmass)
  shake() {
    const a = this.trauma * this.trauma * 0.05, t = this.time;
    return {
      x: a * (Math.sin(t * 53) + Math.sin(t * 31.7)) * 0.5,
      y: a * (Math.sin(t * 47.3) + Math.sin(t * 23.1)) * 0.5,
      z: a * Math.sin(t * 39.9) * 0.6,
    };
  }

  update(dt) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.3);
    this.flash.intensity *= Math.exp(-9 * dt);

    this.emitters = this.emitters.filter(em => {
      em.life -= dt;
      if (em.life <= 0) return false;
      const strength = Math.min(1, em.life / (em.maxLife * 0.4));
      em.acc += dt * 30 * strength;
      while (em.acc >= 1) {
        em.acc -= 1;
        const p = em.target, s = em.size;
        const x = p.x + rnd(-1, 1) * s, y = p.y + em.height, z = p.z + rnd(-1, 1) * s;
        this.glow.spawn({ p: [x, y, z], v: [rnd(-0.5, 0.5), rnd(2, 4), rnd(-0.5, 0.5)], life: rnd(0.4, 0.8),
          s0: 1.6 * s, s1: 0.6 * s, c0: C.yellow, c1: C.red, a0: 0.8 });
        if (Math.random() < 0.5) {
          this.smoke.spawn({ p: [x, y + 1, z], v: [WIND.x + rnd(-0.5, 0.5), rnd(3, 5), WIND.z + rnd(-0.5, 0.5)], life: rnd(4, 6),
            s0: 2 * s, s1: rnd(9, 14) * s, c0: C.smokeDark, c1: C.smokeGrey, a0: 0.55, drag: 0.4, fadeIn: 6 });
        }
      }
      return true;
    });

    this.tracers.update(dt, this.glow);
    this.glow.update(dt);
    this.smoke.update(dt);
    this.debris.update(dt);
    this.casings.update(dt);
  }

  clear() {
    this.glow.clear(); this.smoke.clear(); this.tracers.clear();
    this.debris.clear(); this.casings.clear();
    this.emitters.length = 0;
    this.trauma = 0;
    this.flash.intensity = 0;
  }
}

export function randomDir() {
  const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
  return new THREE.Vector3(r * Math.cos(a), u, r * Math.sin(a));
}
