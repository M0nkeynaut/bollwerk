// Spielwelt: Himmel, Licht, Gelände, Turm und Dekoration.
import * as THREE from 'three';

export const EYE_HEIGHT = 9.2;    // Augenhöhe des Spielers auf dem Turm
export const PLATFORM_TOP = 7.8;  // Boden der Turmplattform
export const PLATFORM_HALF = 2.8; // halbe Kantenlänge der Plattform
export const HORIZON_COLOR = 0xd9a273;

// ---------------------------------------------------------------------------
// Geländehöhe (deterministisches Rauschen, gleich für Darstellung und Logik)
// ---------------------------------------------------------------------------
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smoothNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function heightAt(x, z) {
  const dist = Math.hypot(x, z);
  const nearFlat = THREE.MathUtils.smoothstep(dist, 40, 140); // rund um den Turm flach
  const hills = smoothNoise(x * 0.008, z * 0.008) * 7 + smoothNoise(x * 0.025, z * 0.025) * 2 - 4.5;
  const mountains = THREE.MathUtils.smoothstep(dist, 520, 950) * 70 * smoothNoise(x * 0.004 + 3, z * 0.004 - 7);
  return hills * nearFlat + mountains;
}

// ---------------------------------------------------------------------------
// Aufbau
// ---------------------------------------------------------------------------
const SUN_DIR = new THREE.Vector3(0.55, 0.16, -0.82).normalize();

export function createWorld(scene) {
  const horizon = new THREE.Color(HORIZON_COLOR);
  scene.background = horizon;
  scene.fog = new THREE.Fog(horizon, 200, 1150);

  createSky(scene, horizon);
  createLights(scene);
  createGround(scene);
  createTower(scene);
  createProps(scene);
}

function createSky(scene, horizon) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2a3a66) },
      horizonColor: { value: horizon },
      sunDir: { value: SUN_DIR },
      sunColor: { value: new THREE.Color(0xffd29a) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor, horizonColor, sunDir, sunColor;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        vec3 col = mix(horizonColor, topColor, smoothstep(0.0, 0.55, h));
        float s = max(dot(dir, sunDir), 0.0);
        col += sunColor * (pow(s, 900.0) * 4.0 + pow(s, 12.0) * 0.45);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), material);
  sky.renderOrder = -1;
  scene.add(sky);
}

function createLights(scene) {
  scene.add(new THREE.HemisphereLight(0xa8bddc, 0x6b4f33, 1.1));
  const sun = new THREE.DirectionalLight(0xffc996, 2.4);
  sun.position.copy(SUN_DIR).multiplyScalar(500);
  scene.add(sun);
}

function createGround(scene) {
  const geo = new THREE.PlaneGeometry(2600, 2600, 230, 230).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const sand = new THREE.Color(0xb18e5f), dark = new THREE.Color(0x8b6a45);
  const scrub = new THREE.Color(0x77733f), rock = new THREE.Color(0x7d7468);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = heightAt(x, z);
    pos.setY(i, y);
    c.copy(sand).lerp(dark, smoothNoise(x * 0.02 + 5, z * 0.02));
    c.lerp(scrub, Math.max(0, smoothNoise(x * 0.05, z * 0.05 + 9) - 0.6) * 1.6);
    c.lerp(rock, THREE.MathUtils.clamp((y - 15) / 40, 0, 0.8));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 1, metalness: 0,
  }));
  scene.add(ground);
}

function createTower(scene) {
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8f8b84, roughness: 0.95, flatShading: true });
  const concreteDark = new THREE.MeshStandardMaterial({ color: 0x6a6660, roughness: 1, flatShading: true });
  const sandbag = new THREE.MeshStandardMaterial({ color: 0xa48d62, roughness: 1, flatShading: true });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5e4a30, roughness: 1, flatShading: true });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const add = (mat, sx, sy, sz, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(box, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    scene.add(m);
    return m;
  };

  // Pfeiler, Streben und Plattform
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    add(concrete, 0.7, PLATFORM_TOP, 0.7, sx * 2.2, PLATFORM_TOP / 2, sz * 2.2);
  }
  for (const y of [2.6, 5.2]) {
    add(concreteDark, 4.4, 0.35, 0.35, 0, y, 2.2);
    add(concreteDark, 4.4, 0.35, 0.35, 0, y, -2.2);
    add(concreteDark, 0.35, 0.35, 4.4, 2.2, y, 0);
    add(concreteDark, 0.35, 0.35, 4.4, -2.2, y, 0);
  }
  add(concrete, PLATFORM_HALF * 2, 0.4, PLATFORM_HALF * 2, 0, PLATFORM_TOP - 0.2, 0);
  add(wood, 5.2, 0.06, 5.2, 0, PLATFORM_TOP + 0.03, 0);

  // Sandsackring auf der Plattform
  const bagGeo = new THREE.BoxGeometry(0.75, 0.26, 0.42);
  const bags = new THREE.InstancedMesh(bagGeo, sandbag, 2 * 30);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
  let n = 0;
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 30; i++) {
      const a = (i + (row % 2) * 0.5) / 30 * Math.PI * 2;
      const r = 2.5;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a);
      s.set(1 + Math.sin(i * 7.3) * 0.08, 1, 1);
      m.compose(new THREE.Vector3(Math.sin(a) * r, PLATFORM_TOP + 0.13 + row * 0.25, Math.cos(a) * r), q, s);
      bags.setMatrixAt(n++, m);
    }
  }
  scene.add(bags);

  // Munitionskisten hinter dem Spieler
  const crate = new THREE.MeshStandardMaterial({ color: 0x4d5530, roughness: 0.9, flatShading: true });
  add(crate, 0.7, 0.4, 0.4, -1.2, PLATFORM_TOP + 0.2, 1.4, 0.3);
  add(crate, 0.7, 0.4, 0.4, -1.1, PLATFORM_TOP + 0.6, 1.35, 0.1);
  add(crate, 0.7, 0.4, 0.4, 1.3, PLATFORM_TOP + 0.2, 1.2, -0.4);

  // Sockel der Lafette
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.0, 10), concreteDark);
  post.position.set(0, PLATFORM_TOP + 0.5, -0.4);
  scene.add(post);

  // Sandsackwall am Fuss des Turms
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2;
    add(sandbag, 3.2, 1.1, 0.9, Math.sin(a) * 9, 0.5, Math.cos(a) * 9, a);
  }
}

function createProps(scene) {
  const rand = mulberry32(1337);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x81776a, roughness: 1, flatShading: true });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x6a6b36, roughness: 1, flatShading: true });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4f3d29, roughness: 1, flatShading: true });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xa39478, roughness: 1, flatShading: true });
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const bushGeo = new THREE.IcosahedronGeometry(1, 0);
  const box = new THREE.BoxGeometry(1, 1, 1);

  const place = (minR, maxR) => {
    const a = rand() * Math.PI * 2, r = minR + rand() * (maxR - minR);
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    return [x, heightAt(x, z), z];
  };

  for (let i = 0; i < 160; i++) {
    const [x, y, z] = place(45, 950);
    const rock = new THREE.Mesh(rockGeo, rockMat);
    const sc = 0.8 + rand() * 3.5;
    rock.scale.set(sc * (0.8 + rand() * 0.6), sc * (0.5 + rand() * 0.5), sc);
    rock.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    rock.position.set(x, y + sc * 0.2, z);
    scene.add(rock);
  }

  for (let i = 0; i < 140; i++) {
    const [x, y, z] = place(30, 700);
    const bush = new THREE.Mesh(bushGeo, bushMat);
    const sc = 0.6 + rand() * 1.1;
    bush.scale.set(sc, sc * 0.6, sc);
    bush.position.set(x, y + sc * 0.3, z);
    scene.add(bush);
  }

  // Abgestorbene Bäume
  for (let i = 0; i < 40; i++) {
    const [x, y, z] = place(60, 700);
    const h = 3 + rand() * 4;
    const trunk = new THREE.Mesh(box, woodMat);
    trunk.scale.set(0.3, h, 0.3);
    trunk.position.set(x, y + h / 2, z);
    trunk.rotation.z = (rand() - 0.5) * 0.2;
    scene.add(trunk);
    for (let b = 0; b < 3; b++) {
      const branch = new THREE.Mesh(box, woodMat);
      branch.scale.set(0.14, h * 0.4, 0.14);
      branch.position.set(x, y + h * (0.55 + b * 0.13), z);
      branch.rotation.set((rand() - 0.5) * 1.6, rand() * 6, (rand() - 0.5) * 1.6);
      scene.add(branch);
    }
  }

  // Ruinen
  for (let i = 0; i < 9; i++) {
    const [x, y, z] = place(150, 600);
    const ry = rand() * Math.PI;
    for (let w = 0; w < 3; w++) {
      const wall = new THREE.Mesh(box, wallMat);
      const len = 3 + rand() * 6, h = 1 + rand() * 3.5;
      wall.scale.set(len, h, 0.5);
      wall.rotation.y = ry + w * Math.PI / 2;
      wall.position.set(x + Math.sin(ry + w) * 3, y + h / 2 - 0.3, z + Math.cos(ry + w) * 3);
      scene.add(wall);
    }
  }
}

// Kleiner Zufallsgenerator mit festem Startwert, damit die Welt immer gleich aussieht
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
