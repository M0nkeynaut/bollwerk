// 3D-Modelle aus Meshy (models/*.glb). Sie stecken in der fertigen HTML-Datei,
// es wird nichts nachgeladen. Beim Laden werden sie ausgerichtet (vorne = +z),
// auf eine feste Grösse gebracht und, wo nötig, in bewegliche Teile zerlegt.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

import tankGlb from '../models/tank.glb';
import heliGlb from '../models/heli.glb';
import jeepGlb from '../models/jeep.glb';
import truckGlb from '../models/truck.glb';
import planeGlb from '../models/plane.glb';
import soldierGlb from '../models/soldier.glb';
import gatlingGlb from '../models/gatling.glb';

// length: Länge in Metern (vor der Vergrösserung im Spiel)
// yaw: Drehung, damit die Front nach +z zeigt (Meshy-Modelle schauen nach -x)
// ground: true = Unterkante auf y=0, sonst mittig um den Ursprung
const CONFIG = {
  tank: { data: tankGlb, length: 7.2, yaw: Math.PI / 2, ground: true },
  jeep: { data: jeepGlb, length: 4.4, yaw: Math.PI / 2, ground: true },
  truck: { data: truckGlb, length: 7.0, yaw: Math.PI / 2, ground: true },
  heli: { data: heliGlb, length: 12.5, yaw: Math.PI / 2, ground: false, split: 'rotor' },
  plane: { data: planeGlb, length: 13, yaw: Math.PI / 2, ground: false },
  soldier: { data: soldierGlb, height: 1.8, yaw: 0, ground: true, skinned: true },
  gatling: { data: gatlingGlb, length: 1.75, yaw: -Math.PI / 2, ground: false, split: 'barrels' },
};

const templates = {};
let walkClip = null;

export const modelsReady = () => Object.keys(templates).length > 0;

export async function loadModels() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  for (const [kind, cfg] of Object.entries(CONFIG)) {
    const bytes = cfg.data;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const gltf = await loader.parseAsync(buffer, '');
    if (kind === 'soldier') walkClip = gltf.animations[0] || null;
    templates[kind] = prepare(gltf.scene, cfg);
  }
}

function prepare(scene, cfg) {
  scene.updateMatrixWorld(true);
  if (cfg.split === 'rotor') splitOff(scene, 'rotor', 'y', (c, box) => c.y > box.max.y - (box.max.y - box.min.y) * 0.07);
  if (cfg.split === 'barrels') splitOff(scene, 'barrels', 'x', (c, box) => c.x < box.min.x + (box.max.x - box.min.x) * 0.45);

  scene.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = !o.isSkinnedMesh; // gehäutete Figuren haben ungenaue Hüllkörper
    if (o.material) o.material.side = THREE.FrontSide;
  });

  // Ausrichten und skalieren
  const wrapper = new THREE.Group();
  wrapper.add(scene);
  scene.rotation.y = cfg.yaw;
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const s = cfg.height ? cfg.height / size.y : cfg.length / size.z;
  scene.scale.multiplyScalar(s);
  wrapper.updateMatrixWorld(true);
  box.setFromObject(scene);
  const center = box.getCenter(new THREE.Vector3());
  scene.position.x -= center.x;
  scene.position.z -= center.z;
  scene.position.y -= cfg.ground ? box.min.y : center.y;
  return wrapper;
}

// Schneidet die Dreiecke, deren Mittelpunkt test() erfüllt, als eigenes Teil heraus.
// Das Teil hängt an einem Drehpunkt mit dem Namen name, der sich um axis drehen lässt.
function splitOff(scene, name, axis, test) {
  const meshes = [];
  scene.traverse(o => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  const box = new THREE.Box3().setFromObject(scene);
  const partBox = new THREE.Box3();
  const parts = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();

  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const vtx = (t, v) => (geo.index ? geo.index.getX(t * 3 + v) : t * 3 + v);
    const triCount = (geo.index ? geo.index.count : pos.count) / 3;
    const keep = [], take = [];
    for (let t = 0; t < triCount; t++) {
      a.fromBufferAttribute(pos, vtx(t, 0)).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(pos, vtx(t, 1)).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(pos, vtx(t, 2)).applyMatrix4(mesh.matrixWorld);
      const centroid = a.clone().add(b).add(c).divideScalar(3);
      if (test(centroid, box)) {
        take.push(t);
        partBox.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      } else {
        keep.push(t);
      }
    }
    if (!take.length) continue;
    mesh.geometry = pickTriangles(geo, keep);
    parts.push({ mesh, geometry: pickTriangles(geo, take) });
  }
  if (!parts.length) return;

  // Drehpunkt in die Mitte des Teils quer zur Drehachse
  const hub = partBox.getCenter(new THREE.Vector3());
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.userData.axis = axis;
  pivot.position.copy(hub);
  scene.add(pivot);
  scene.updateMatrixWorld(true);
  const inv = pivot.matrixWorld.clone().invert();
  for (const { mesh, geometry } of parts) {
    const piece = new THREE.Mesh(geometry, mesh.material);
    piece.matrix.copy(inv).multiply(mesh.matrixWorld);
    piece.matrix.decompose(piece.position, piece.quaternion, piece.scale);
    pivot.add(piece);
  }
}

// Neue Geometrie nur aus den angegebenen Dreiecken. Werte werden als Gleitkommazahlen
// übernommen, damit auch komprimierte (quantisierte, verschachtelte) Daten passen.
function pickTriangles(geo, triangles) {
  const out = new THREE.BufferGeometry();
  const vtx = (t, v) => (geo.index ? geo.index.getX(t * 3 + v) : t * 3 + v);
  for (const [key, attr] of Object.entries(geo.attributes)) {
    const n = attr.itemSize;
    const arr = new Float32Array(triangles.length * 3 * n);
    triangles.forEach((t, i) => {
      for (let v = 0; v < 3; v++) {
        const src = vtx(t, v);
        for (let k = 0; k < n; k++) arr[(i * 3 + v) * n + k] = attr.getComponent(src, k);
      }
    });
    out.setAttribute(key, new THREE.BufferAttribute(arr, n));
  }
  out.computeBoundingSphere();
  return out;
}

// Eine neue Instanz des Modells. Geometrie und Texturen werden geteilt.
// Rückgabe: { object, spin(name, angle), mixer } oder null, wenn kein Modell geladen ist.
export function createModel(kind) {
  const tpl = templates[kind];
  if (!tpl) return null;
  const cfg = CONFIG[kind];
  const object = cfg.skinned ? SkeletonUtils.clone(tpl) : tpl.clone(true);
  const instance = { object, mixer: null, action: null };
  if (cfg.skinned && walkClip) {
    instance.mixer = new THREE.AnimationMixer(object);
    instance.action = instance.mixer.clipAction(walkClip);
    instance.action.play();
  }
  instance.spin = (name, delta) => {
    const p = object.getObjectByName(name);
    if (p) p.rotation[p.userData.axis] += delta;
  };
  return instance;
}

// Knochen einer Figur über einen Namensteil finden (z. B. "RightHand")
export function findBone(object, part) {
  let found = null;
  object.traverse(o => { if (!found && o.isBone && o.name.toLowerCase().includes(part.toLowerCase())) found = o; });
  return found;
}
