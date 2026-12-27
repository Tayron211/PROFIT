// PROFIT 3D Gym Machines — Usa el MISMO maniquí anatómico esculpido (MakeHuman / OpenGym3D)
// descargado localmente en assets/3d/squat.glb, repintando dinámicamente sus músculos por pesos (skin weights)
// y animando sus 163 huesos reales sobre las 9 máquinas y poleas 3D.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function normName(str) {
  return String(str || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

let baseGltfPromise = null;
function loadBaseHuman() {
  if (!baseGltfPromise) {
    baseGltfPromise = new GLTFLoader().loadAsync('assets/3d/squat.glb');
  }
  return baseGltfPromise;
}

// Territorios musculares por nombre de hueso en el rig MakeHuman (exactamente igual que OpenGym3D)
const MUSCLE_TERRITORIES = {
  'lat-pulldown':           { primary: ['spine02', 'spine01', 'clavicle', 'shoulder01', 'upperarm01'], secondary: ['lowerarm01'] },
  'cable-row':              { primary: ['spine03', 'spine02', 'spine01', 'clavicle', 'shoulder01'], secondary: ['upperarm01', 'lowerarm01'] },
  'machine-chest-press':    { primary: ['breast', 'spine01', 'clavicle', 'shoulder01'], secondary: ['upperarm01'] },
  'machine-shoulder-press': { primary: ['shoulder01', 'clavicle', 'upperarm01'], secondary: ['spine01', 'lowerarm01'] },
  'leg-extension':          { primary: ['upperleg01', 'upperleg02'], secondary: ['lowerleg01'] },
  'seated-leg-curl':        { primary: ['upperleg01', 'upperleg02', 'pelvis'], secondary: ['lowerleg01'] },
  'cable-pushdown':         { primary: ['upperarm01', 'upperarm02'], secondary: ['lowerarm01'] },
  'cable-curl':             { primary: ['upperarm01', 'upperarm02', 'lowerarm01'], secondary: ['shoulder01'] },
  'face-pull':              { primary: ['shoulder01', 'clavicle', 'spine01'], secondary: ['upperarm01', 'spine02'] }
};

function paintMusclesBySkinWeights(skinnedMesh, machineId) {
  const geo = skinnedMesh.geometry;
  if (!geo || !geo.attributes.skinIndex || !geo.attributes.skinWeight) return;
  const spec = MUSCLE_TERRITORIES[machineId] || { primary: ['spine01'], secondary: [] };
  const bones = skinnedMesh.skeleton.bones;

  const isPrimaryBone = (name) => spec.primary.some((p) => normName(name).includes(p));
  const isSecondaryBone = (name) => spec.secondary.some((p) => normName(name).includes(p));

  const primarySet = bones.map((b) => isPrimaryBone(b.name || ''));
  const secondarySet = bones.map((b) => isSecondaryBone(b.name || ''));

  const baseColor = new THREE.Color(0xbac0c6);
  const primColor = new THREE.Color(0xd94f26);
  const secColor = new THREE.Color(0xd97f36);
  const temp = new THREE.Color();

  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;

  for (let i = 0; i < count; i++) {
    let pW = 0;
    let sW = 0;
    for (let k = 0; k < 4; k++) {
      const idx = si.getComponent(i, k);
      const w = sw.getComponent(i, k);
      if (primarySet[idx]) pW += w;
      else if (secondarySet[idx]) sW += w;
    }
    const pFactor = THREE.MathUtils.smoothstep(pW, 0.14, 0.62);
    const sFactor = THREE.MathUtils.smoothstep(sW, 0.18, 0.68) * 0.65;
    temp.copy(baseColor);
    if (sFactor > 0) temp.lerp(secColor, sFactor);
    if (pFactor > 0) temp.lerp(primColor, pFactor);
    colors[i * 3] = temp.r;
    colors[i * 3 + 1] = temp.g;
    colors[i * 3 + 2] = temp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (skinnedMesh.material) {
    skinnedMesh.material = skinnedMesh.material.clone();
    skinnedMesh.material.vertexColors = true;
    skinnedMesh.material.roughness = 0.56;
    skinnedMesh.material.metalness = 0.02;
    skinnedMesh.material.needsUpdate = true;
  }
}

function linkMesh(mesh, a, b) {
  const dist = a.distanceTo(b);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.scale.y = Math.max(dist, 0.001);
  if (dist > 0.0001) {
    mesh.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  }
}

// Apunta un hueso real en espacio mundo hacia una dirección objetivo
function aimBoneWorld(bone, childBone, targetWorldPos) {
  if (!bone || !childBone || !bone.parent) return;
  bone.parent.updateWorldMatrix(true, false);
  bone.updateWorldMatrix(true, false);
  childBone.updateWorldMatrix(true, false);

  const startW = new THREE.Vector3();
  const childW = new THREE.Vector3();
  bone.getWorldPosition(startW);
  childBone.getWorldPosition(childW);

  const curDir = childW.sub(startW);
  const tgtDir = targetWorldPos.clone().sub(startW);
  if (curDir.lengthSq() < 1e-6 || tgtDir.lengthSq() < 1e-6) return;
  curDir.normalize();
  tgtDir.normalize();

  const deltaW = new THREE.Quaternion().setFromUnitVectors(curDir, tgtDir);
  const curQuatW = new THREE.Quaternion();
  bone.getWorldQuaternion(curQuatW);
  const desiredW = deltaW.multiply(curQuatW);

  const parentQuatW = new THREE.Quaternion();
  bone.parent.getWorldQuaternion(parentQuatW);
  bone.quaternion.copy(parentQuatW.invert().multiply(desiredW));
  bone.updateMatrixWorld(true);
}

function getMachineState(id, k) {
  const standing = ['cable-pushdown', 'cable-curl', 'face-pull'].includes(id);
  const state = { grips: [], ankles: [], knees: [] };

  // En el rig MakeHuman (mirando a +Z): L es +X (s = +1), R es -X (s = -1)
  for (const s of [-1, 1]) {
    let ankle = V(s * 0.13, 0.12, 0.44);
    let knee = V(s * 0.14, 0.50, 0.40);

    if (standing) {
      ankle = V(s * 0.13, 0.05, 0.02);
      knee = V(s * 0.13, 0.48, 0.04);
    } else if (id === 'cable-row') {
      ankle = V(s * 0.14, 0.16, 0.68);
      knee = V(s * 0.15, 0.48, 0.40);
    } else if (id === 'leg-extension' || id === 'seated-leg-curl') {
      knee = V(s * 0.14, 0.60, 0.40);
      const angle = 1.28 * (id === 'seated-leg-curl' ? k : 1 - k);
      ankle = knee.clone().add(V(0, -0.40 * Math.cos(angle), 0.40 * Math.sin(angle)));
    }

    let elbow;
    let wrist;

    if (id === 'lat-pulldown') {
      wrist = V(s * 0.36, 1.12 + 0.48 * k, 0.16);
      elbow = V(s * 0.48, 0.94 + 0.34 * k, 0.06);
    } else if (id === 'cable-row') {
      wrist = V(s * 0.20, 0.88, 0.20 + 0.34 * k);
      elbow = V(s * 0.34, 0.86, 0.02 + 0.22 * k);
    } else if (id === 'machine-chest-press') {
      wrist = V(s * 0.28, 0.96, 0.18 + 0.32 * (1 - k));
      elbow = V(s * 0.46, 0.92, 0.04 + 0.20 * (1 - k));
    } else if (id === 'machine-shoulder-press') {
      wrist = V(s * (0.32 - 0.08 * (1 - k)), 1.16 + 0.40 * (1 - k), 0.12);
      elbow = V(s * 0.44, 0.98 + 0.26 * (1 - k), 0.05);
    } else if (id === 'leg-extension' || id === 'seated-leg-curl') {
      wrist = V(s * 0.29, 0.62, 0.00);
      elbow = V(s * 0.34, 0.86, -0.06);
    } else if (id === 'cable-pushdown') {
      elbow = V(s * 0.23, 1.12, 0.02);
      const angle = 0.18 + 1.32 * k;
      wrist = elbow.clone().add(V(0, -0.28 * Math.cos(angle), 0.28 * Math.sin(angle)));
    } else if (id === 'cable-curl') {
      elbow = V(s * 0.23, 1.12, 0.02);
      const angle = 0.22 + 1.92 * (1 - k);
      wrist = elbow.clone().add(V(0, -0.28 * Math.cos(angle), 0.28 * Math.sin(angle)));
    } else if (id === 'face-pull') {
      wrist = V(s * 0.24, 1.36, 0.16 + 0.32 * k);
      elbow = V(s * 0.48, 1.32, 0.02 + 0.18 * k);
    }

    state.grips.push(wrist);
    state.ankles.push(ankle);
    state.knees.push(knee);
    // FIX CRÍTICO: +X (s === 1) corresponde al lado IZQUIERDO (L) en MakeHuman
    state[s === 1 ? 'L' : 'R'] = { wrist, elbow, ankle, knee };
  }
  return state;
}

export async function buildMachineScene(id) {
  const baseGltf = await loadBaseHuman();
  const group = new THREE.Group();
  group.name = `machine-${id}`;

  // Clonar el MISMO esqueleto anatómico esculpido MakeHuman de OpenGym3D
  const human = SkeletonUtils.clone(baseGltf.scene);
  const boneMap = {};
  let skinned = null;
  human.traverse((n) => {
    if (n.isBone && n.name) {
      boneMap[normName(n.name)] = n;
    }
    if (n.isSkinnedMesh) {
      n.frustumCulled = false;
      n.geometry = n.geometry.clone();
      paintMusclesBySkinWeights(n, id);
      skinned = n;
    }
  });
  group.add(human);

  const findBone = (...candidates) => {
    for (const c of candidates) {
      const key = normName(c);
      if (boneMap[key]) return boneMap[key];
    }
    return null;
  };

  // Nombres exactos del rig MakeHuman sin importar si Three.js eliminó el punto "."
  const bones = {
    L: {
      thigh: findBone('upperleg01.L', 'upperleg01L'),
      shin: findBone('lowerleg01.L', 'lowerleg01L'),
      foot: findBone('foot.L', 'footL'),
      arm: findBone('upperarm01.L', 'upperarm01L'),
      forearm: findBone('lowerarm01.L', 'lowerarm01L'),
      wrist: findBone('wrist.L', 'wristL', 'hand.L', 'handL', 'lowerarm02.L', 'lowerarm02L'),
      gripPoint: findBone('finger3-2.L', 'finger32L', 'finger3-1.L', 'finger31L', 'finger2-2.L', 'finger22L')
    },
    R: {
      thigh: findBone('upperleg01.R', 'upperleg01R'),
      shin: findBone('lowerleg01.R', 'lowerleg01R'),
      foot: findBone('foot.R', 'footR'),
      arm: findBone('upperarm01.R', 'upperarm01R'),
      forearm: findBone('lowerarm01.R', 'lowerarm01R'),
      wrist: findBone('wrist.R', 'wristR', 'hand.R', 'handR', 'lowerarm02.R', 'lowerarm02R'),
      gripPoint: findBone('finger3-2.R', 'finger32R', 'finger3-1.R', 'finger31R', 'finger2-2.R', 'finger22R')
    }
  };

  // Paleta PROFIT Obsidian / Steel / Volt Lime para la estructura (con contraste limpio en fondo oscuro)
  const frame = new THREE.MeshStandardMaterial({ color: 0x4b535d, metalness: 0.68, roughness: 0.34 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.72, metalness: 0.10 });
  const grip = new THREE.MeshStandardMaterial({ color: 0xe86a3a, roughness: 0.38, metalness: 0.14 });
  const weight = new THREE.MeshStandardMaterial({ color: 0x2a3037, metalness: 0.55, roughness: 0.40 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0xe3e8ee, metalness: 0.75, roughness: 0.24 });

  const box = (size, pos, mat = frame, parent = group) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
    m.position.set(...pos);
    parent.add(m);
    return m;
  };
  const segment = (radius = 0.025, mat = frame, parent = group) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, 14), mat);
    parent.add(m);
    return m;
  };
  const rod = (a, b, r = 0.025, mat = frame) => {
    const m = segment(r, mat);
    linkMesh(m, V(...a), V(...b));
    return m;
  };

  const standing = ['cable-pushdown', 'cable-curl', 'face-pull'].includes(id);
  const isRow = id === 'cable-row';
  const isLeg = ['leg-extension', 'seated-leg-curl'].includes(id);
  const isChest = ['machine-chest-press', 'machine-shoulder-press'].includes(id);
  const isCurl = id === 'cable-curl';
  const isFace = id === 'face-pull';
  const towerZ = isRow ? 1.05 : standing ? 0.82 : -0.44;

  // Estructura de la máquina y torre de placas
  box([1.45, standing ? 0.07 : 0.09, standing ? 0.65 : isRow ? 1.7 : 1.2], [0.15, standing ? 0.035 : 0.045, standing ? 0.82 : isRow ? 0.35 : 0.15]);
  for (const x of [0.50, 0.82]) box([0.045, 1.9, 0.045], [x, 0.98, towerZ]);
  box([0.43, 0.07, 0.24], [0.66, 1.94, towerZ]);

  const stack = new THREE.Group();
  group.add(stack);
  for (let i = 0; i < 10; i++) box([0.27, 0.045, 0.20], [0.66, 0.13 + i * 0.05, towerZ], weight, stack);
  box([0.04, 0.025, 0.24], [0.80, 0.36, towerZ], grip, stack);

  // Asiento colocado exactamente debajo de la cadera sentada (más alto en máquinas de pierna para que los pies no toquen la base)
  if (!standing) {
    const seatY = isLeg ? 0.52 : 0.42;
    box([0.43, 0.08, 0.40], [0, seatY, 0.12], pad);
    box([0.07, seatY - 0.04, 0.08], [0, (seatY - 0.04) * 0.5, 0.06]);
    if (!isRow) {
      box([0.40, 0.65, 0.08], [0, seatY + 0.40, -0.14], pad);
      box([0.07, 0.70, 0.07], [0, seatY + 0.35, -0.22]);
    }
  }
  if (id === 'lat-pulldown') {
    rod([0.66, 1.95, towerZ], [0, 1.95, 0.20]);
    rod([0, 0.05, -0.25], [0, 1.95, -0.25]);
    rod([-0.28, 0.66, 0.28], [0.28, 0.66, 0.28], 0.06, pad);
  }
  if (isRow) {
    for (const s of [-1, 1]) {
      const fp = box([0.22, 0.05, 0.30], [s * 0.15, 0.09, 0.72], pad);
      fp.rotation.x = -0.45;
    }
    rod([0.66, 0.45, towerZ], [0, 0.45, towerZ]);
    rod([0.66, 1.92, towerZ], [0.66, 0.45, towerZ], 0.008, cableMat);
  }
  if (standing) {
    const py = isCurl ? 0.25 : isFace ? 1.48 : 1.95;
    rod([0.66, py, towerZ], [0, py, 0.48]);
  }
  if (id === 'seated-leg-curl') rod([-0.28, 0.72, 0.30], [0.28, 0.72, 0.30], 0.06, pad);

  const movingHandles = [];
  const levers = [];
  if (isChest) {
    for (const s of [-1, 1]) {
      rod([s * 0.46, 0.06, -0.22], [s * 0.46, id === 'machine-shoulder-press' ? 1.75 : 1.43, -0.22]);
      levers.push(segment(0.023));
      movingHandles.push(segment(0.017, grip));
    }
  } else if (isLeg) {
    for (const s of [-1, 1]) {
      rod([s * 0.29, 0.52, -0.08], [s * 0.29, 0.62, 0.04], 0.018, grip);
      levers.push(segment(0.024));
    }
    movingHandles.push(segment(0.065, pad));
  } else if (isRow || isFace) {
    for (let i = 0; i < 2; i++) movingHandles.push(segment(0.018, grip));
    if (isFace) {
      levers.push(segment(0.008, cableMat));
      levers.push(segment(0.008, cableMat));
    } else {
      levers.push(segment(0.013));
    }
  } else {
    movingHandles.push(segment(0.017, grip));
  }

  const cable = segment(0.007, cableMat);
  const anchor = isRow
    ? V(0, 0.45, towerZ)
    : standing
      ? V(0, isCurl ? 0.25 : isFace ? 1.48 : 1.95, 0.48)
      : V(0, 1.95, 0.20);

  if (!isLeg && !isChest) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.013, 8, 24), weight);
    wheel.position.copy(anchor);
    wheel.rotation.y = Math.PI / 2;
    group.add(wheel);
  }

  const baseHipOffset = standing ? 0 : isLeg ? -0.24 : -0.34;
  human.position.set(0, baseHipOffset, standing ? 0.0 : -0.02);

  // Cerrar ligeramente los dedos para agarrar las asas de forma natural
  const gripQuat = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.85);
  human.traverse((n) => {
    if (n.isBone && /^finger[1-5]-[1-3]/.test(n.name || '')) {
      n.quaternion.multiply(gripQuat);
    }
  });

  return {
    group,
    duration: 2.6,
    update(k) {
      const state = getMachineState(id, k);
      human.updateMatrixWorld(true);

      // Apuntar piernas y brazos reales del esqueleto esculpido MakeHuman
      for (const side of ['L', 'R']) {
        const b = bones[side];
        const t = state[side];
        aimBoneWorld(b.thigh, b.shin, t.knee);
        aimBoneWorld(b.shin, b.foot, t.ankle);
        aimBoneWorld(b.arm, b.forearm, t.elbow);
        aimBoneWorld(b.forearm, b.wrist, t.wrist);
      }

      if (skinned) skinned.skeleton.update();

      // Leer posiciones REALES en mundo de muñecas, rodillas y tobillos para unión perfecta sin clipping
      const wL = new THREE.Vector3();
      const wR = new THREE.Vector3();
      const kL = new THREE.Vector3();
      const kR = new THREE.Vector3();
      const fL = new THREE.Vector3();
      const fR = new THREE.Vector3();

      if (bones.L.wrist) bones.L.wrist.getWorldPosition(wL);
      else wL.copy(state.L.wrist);
      if (bones.R.wrist) bones.R.wrist.getWorldPosition(wR);
      else wR.copy(state.R.wrist);

      if (bones.L.shin) bones.L.shin.getWorldPosition(kL);
      else kL.copy(state.L.knee);
      if (bones.R.shin) bones.R.shin.getWorldPosition(kR);
      else kR.copy(state.R.knee);

      if (bones.L.foot) bones.L.foot.getWorldPosition(fL);
      else fL.copy(state.L.ankle);
      if (bones.R.foot) bones.R.foot.getWorldPosition(fR);
      else fR.copy(state.R.ankle);

      // Usa directamente el hueso medio de los dedos flexionados (finger3-2) para que el asa quede DENTRO del puño
      const palmOffset = (w, e) => {
        const dir = w.clone().sub(e);
        if (dir.lengthSq() > 1e-6) dir.normalize();
        else dir.set(0, 0, 1);
        return w.clone().addScaledVector(dir, 0.095);
      };
      const eL = new THREE.Vector3();
      const eR = new THREE.Vector3();
      if (bones.L.forearm) bones.L.forearm.getWorldPosition(eL);
      else eL.copy(state.L.elbow);
      if (bones.R.forearm) bones.R.forearm.getWorldPosition(eR);
      else eR.copy(state.R.elbow);

      const gL = new THREE.Vector3();
      const gR = new THREE.Vector3();
      if (bones.L.gripPoint) bones.L.gripPoint.getWorldPosition(gL);
      else gL.copy(palmOffset(wL, eL));
      if (bones.R.gripPoint) bones.R.gripPoint.getWorldPosition(gR);
      else gR.copy(palmOffset(wR, eR));

      const realGrips = [gR, gL];

      // Actualizar placas de peso, poleas, palancas y cables pegados exactamente al centro de las palmas/espinillas
      stack.position.y = 0.12 * (1 - k);
      const center = realGrips[0].clone().add(realGrips[1]).multiplyScalar(0.5);

      if (isChest) {
        const pivotY = id === 'machine-shoulder-press' ? 1.75 : 1.43;
        for (let i = 0; i < 2; i++) {
          const p = realGrips[i];
          const s = i === 0 ? -1 : 1;
          const innerGrip = p.clone().add(V(-s * 0.065, 0, 0));
          const outerGrip = p.clone().add(V(s * 0.085, 0, 0));
          linkMesh(movingHandles[i], innerGrip, outerGrip);
          linkMesh(levers[i], V(s * 0.46, pivotY, -0.22), outerGrip);
        }
        linkMesh(cable, V(0.66, 1.92, towerZ), V(0.66, 0.64 + 0.12 * (1 - k), towerZ));
      } else if (isLeg) {
        // Coloca el rodillo por delante/encima de las espinillas en ambas máquinas de pierna
        const shinDirL = fL.clone().sub(kL).normalize();
        const shinDirR = fR.clone().sub(kR).normalize();
        const avgDir = shinDirL.add(shinDirR).normalize();
        // Normal perpendicular: si la espinilla baja (0,-1,0), normal frontal es (0,0,+1)
        const surfNormal = V(0, avgDir.z, -avgDir.y).normalize();
        const ankleMid = fL.clone().add(fR).multiplyScalar(0.5);
        const kneeMid = kL.clone().add(kR).multiplyScalar(0.5);
        const roller = kneeMid.clone().lerp(ankleMid, 0.80).addScaledVector(surfNormal, 0.118);

        linkMesh(movingHandles[0], roller.clone().add(V(-0.29, 0, 0)), roller.clone().add(V(0.29, 0, 0)));
        linkMesh(levers[0], V(-0.30, 0.60, 0.40), roller.clone().setX(-0.30));
        linkMesh(levers[1], V(0.30, 0.60, 0.40), roller.clone().setX(0.30));
        linkMesh(cable, V(0.66, 1.92, towerZ), V(0.66, 0.64 + 0.12 * (1 - k), towerZ));
      } else if (isRow || isFace) {
        for (let i = 0; i < 2; i++) {
          const p = realGrips[i];
          linkMesh(movingHandles[i], p.clone().add(V(0, -0.065, 0)), p.clone().add(V(0, 0.065, 0)));
        }
        if (isFace) {
          center.z += 0.14;
          linkMesh(levers[0], center, realGrips[0]);
          linkMesh(levers[1], center, realGrips[1]);
        } else {
          linkMesh(levers[0], realGrips[0], realGrips[1]);
        }
        linkMesh(cable, anchor, center);
      } else {
        // Barra recta extendida 10 cm más allá de cada mano para agarre natural dentro de la barra
        const barDir = realGrips[1].clone().sub(realGrips[0]);
        if (barDir.lengthSq() > 1e-6) barDir.normalize();
        else barDir.set(1, 0, 0);
        const barA = realGrips[0].clone().addScaledVector(barDir, -0.10);
        const barB = realGrips[1].clone().addScaledVector(barDir, 0.10);
        linkMesh(movingHandles[0], barA, barB);
        linkMesh(cable, anchor, center);
      }
    }
  };
}

// Generador de miniaturas 3D REALES (WebP compacto + caché persistente en localStorage)
const MACHINE_THUMB_STORE = 'profit_mthumb_v1_';
const thumbCache = {};
let thumbRenderer = null;
let thumbQueue = [];
let thumbBusy = false;

function readStoredMachineThumb(id) {
  if (thumbCache[id]) return thumbCache[id];
  try {
    const raw = localStorage.getItem(MACHINE_THUMB_STORE + id);
    if (raw) {
      thumbCache[id] = raw;
      return raw;
    }
  } catch (_) {}
  return '';
}

function writeStoredMachineThumb(id, dataUrl) {
  thumbCache[id] = dataUrl;
  try {
    localStorage.setItem(MACHINE_THUMB_STORE + id, dataUrl);
  } catch (_) {}
}

async function processThumbQueue() {
  if (thumbBusy || !thumbQueue.length) return;
  thumbBusy = true;

  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    thumbRenderer.setSize(480, 480);
    thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
    thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    thumbRenderer.toneMappingExposure = 1.05;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbfc5cb);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6f757c, 1.55));
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(2.5, 4.2, 2.8);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xe86a3a, 0.55);
  rim.position.set(-2.5, 2.2, -2.0);
  scene.add(rim);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 20);
  camera.position.set(-1.95, 1.52, 2.35);
  camera.lookAt(0.12, 0.90, 0.15);

  while (thumbQueue.length) {
    const machineId = thumbQueue.shift();
    if (!readStoredMachineThumb(machineId)) {
      try {
        const built = await buildMachineScene(machineId);
        built.update(0.35);
        scene.add(built.group);
        thumbRenderer.render(scene, camera);
        const dataUrl = thumbRenderer.domElement.toDataURL('image/webp', 0.86);
        writeStoredMachineThumb(machineId, dataUrl);
        scene.remove(built.group);
      } catch (err) {
        console.warn('No se pudo renderizar miniatura 3D:', machineId, err);
      }
    }
    const ready = readStoredMachineThumb(machineId);
    if (ready) {
      document.querySelectorAll(`img[data-machine-thumb="${machineId}"]`).forEach((img) => {
        img.src = ready;
      });
    }
  }

  thumbBusy = false;
}

window.ProfitMachineThumbs = {
  get(machineId) {
    return readStoredMachineThumb(machineId);
  },
  hydrate() {
    document.querySelectorAll('img[data-machine-thumb]').forEach((img) => {
      const id = img.dataset.machineThumb;
      if (!id) return;
      const ready = readStoredMachineThumb(id);
      if (ready) {
        img.src = ready;
      } else if (!thumbQueue.includes(id)) {
        thumbQueue.push(id);
      }
    });
    processThumbQueue();
  }
};
