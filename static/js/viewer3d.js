// PROFIT 3D Exercise Viewer — Soporta modelos .GLB/.GLTF y .FBX (Mixamo / Blender)
// Usa Three.js con OrbitControls, AnimationMixer y auto-encuadre para cualquier escala.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildMachineScene } from './machine3d.js?v=27';

let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let mixer = null;
let action = null;
let clip = null;
let activeModel = null;
let activeMachine = null;
let machineTime = 0;
let floorGrid = null;
let playing = true;
let speed = 1;
let mountedContainer = null;
let onProgressCb = null;
let onStatusCb = null;
let resizeObserver = null;
const clock = new THREE.Clock();

function isLightMode() {
  return document.documentElement.getAttribute('data-theme') === 'light';
}

function getThemeColors() {
  if (isLightMode()) {
    return {
      bg: 0xf1f3ef,
      gridMain: 0xc9cec4,
      gridSub: 0xdde1d8,
      hemiSky: 0xffffff,
      hemiGround: 0xbfc6ba
    };
  }
  return {
    bg: 0x0b0d10,
    gridMain: 0x262d22,
    gridSub: 0x171a1c,
    hemiSky: 0xe6eeff,
    hemiGround: 0x222624
  };
}

function ensureScene(container) {
  const colors = getThemeColors();

  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
  }

  if (!scene) {
    scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(colors.hemiSky, colors.hemiGround, 1.6);
    hemi.name = 'hemi';
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(2.8, 4.6, 2.4);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0xc97b3a, 0.75);
    rim.position.set(-2.6, 2.4, -2.5);
    scene.add(rim);

    floorGrid = new THREE.GridHelper(6, 20, colors.gridMain, colors.gridSub);
    scene.add(floorGrid);

    camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
    camera.position.set(1.9, 1.45, 2.75);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 0.9;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.target.set(0, 0.9, 0);
  }

  scene.background = new THREE.Color(colors.bg);
  const hemi = scene.getObjectByName('hemi');
  if (hemi) {
    hemi.color.setHex(colors.hemiSky);
    hemi.groundColor.setHex(colors.hemiGround);
  }
  if (floorGrid) {
    scene.remove(floorGrid);
    floorGrid.geometry.dispose();
    floorGrid = new THREE.GridHelper(6, 20, colors.gridMain, colors.gridSub);
    scene.add(floorGrid);
  }

  mountedContainer = container;
  container.innerHTML = '';
  container.appendChild(renderer.domElement);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';

  resize();
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(container);

  clock.getDelta();
  renderer.setAnimationLoop(tick);
}

function resize() {
  if (!renderer || !mountedContainer) return;
  const w = mountedContainer.clientWidth || 640;
  const h = mountedContainer.clientHeight || 360;
  if (w < 10 || h < 10) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

function tick() {
  const dt = clock.getDelta();
  if (activeMachine) {
    if (playing) {
      machineTime = (machineTime + dt * speed) % activeMachine.duration;
      const ratio = machineTime / activeMachine.duration;
      const k = 0.5 - 0.5 * Math.cos(ratio * Math.PI * 2);
      activeMachine.update(k);
      if (onProgressCb) onProgressCb(ratio);
    }
  } else if (mixer && playing && clip) {
    mixer.update(dt * speed);
    if (onProgressCb && action) {
      const ratio = clip.duration > 0 ? (action.time % clip.duration) / clip.duration : 0;
      onProgressCb(ratio);
    }
  }
  if (controls) controls.update();
  if (renderer && scene && camera) renderer.render(scene, camera);
}

function clearModel() {
  if (mixer) {
    mixer.stopAllAction();
    mixer = null;
  }
  action = null;
  clip = null;
  activeMachine = null;
  machineTime = 0;
  if (activeModel && scene) {
    scene.remove(activeModel);
    activeModel.traverse((node) => {
      if (node.isMesh) {
        if (node.geometry) node.geometry.dispose();
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        mats.forEach((m) => {
          if (!m) return;
          if (m.map) m.map.dispose();
          if (m.normalMap) m.normalMap.dispose();
          m.dispose();
        });
      }
    });
    activeModel = null;
  }
}

function setNoFrustumCull(model) {
  model.traverse((node) => {
    if (node.isMesh || node.isSkinnedMesh) {
      node.frustumCulled = false;
    }
  });
}

function frameDefault() {
  controls.target.set(0, 0.9, 0);
  camera.position.set(1.85, 1.48, 2.75);
  controls.update();
}

function normalizeAndFrame(model, isFbx = false) {
  setNoFrustumCull(model);

  // Los modelos GLB de OpenGym3D ya están en metros, centrados en (0,0,0) y con pies en Y=0
  if (!isFbx) {
    frameDefault();
    return;
  }

  // Para archivos .FBX externos (ej. Mixamo en cm), normalizamos escala a ~1.75m
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (size.y > 0.001 && Number.isFinite(size.y)) {
    const scaleFactor = size.y > 4 || size.y < 0.4 ? 1.75 / size.y : 1;
    if (scaleFactor !== 1) {
      model.scale.multiplyScalar(scaleFactor);
      model.updateMatrixWorld(true);
      box.setFromObject(model);
      box.getSize(size);
      box.getCenter(center);
    }
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;
    model.updateMatrixWorld(true);
  }

  frameDefault();
}

function attachAnimations(model, animations) {
  if (!animations || !animations.length) {
    if (onStatusCb) onStatusCb('ready-static');
    return;
  }
  mixer = new THREE.AnimationMixer(model);
  clip = animations.reduce((a, b) => (b.duration > a.duration ? b : a), animations[0]);
  let mainAction = null;
  for (const c of animations) {
    const a = mixer.clipAction(c);
    a.setLoop(THREE.LoopRepeat).play();
    if (c === clip) mainAction = a;
  }
  action = mainAction;
  playing = true;
  if (onStatusCb) onStatusCb('ready');
}

const MODEL_CACHE_NAME = 'profit-3d-models-v1';
const inflightFetches = new Map();

async function fetchModelArrayBuffer(url) {
  if (inflightFetches.has(url)) return inflightFetches.get(url);
  const task = (async () => {
    try {
      if ('caches' in window) {
        const cache = await caches.open(MODEL_CACHE_NAME);
        const hit = await cache.match(url);
        if (hit) return await hit.arrayBuffer();
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        cache.put(url, res.clone()).catch(() => {});
        return await res.arrayBuffer();
      }
    } catch (_) {}
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.arrayBuffer();
  })();
  inflightFetches.set(url, task);
  try {
    return await task;
  } finally {
    inflightFetches.delete(url);
  }
}

async function preload(url) {
  if (!url || typeof url !== 'string' || url.startsWith('machine:')) return;
  try { await fetchModelArrayBuffer(url); } catch (_) {}
}

async function loadUrl(url, explicitExt) {
  if (!scene) return;
  clearModel();
  if (onStatusCb) onStatusCb('loading');

  // Soporte nativo para las 9 máquinas 3D animadas (machine:<id>)
  if (typeof url === 'string' && url.startsWith('machine:')) {
    const machineId = url.slice('machine:'.length);
    try {
      const built = await buildMachineScene(machineId);
      activeMachine = built;
      activeModel = built.group;
      machineTime = 0;
      built.update(0.5);
      scene.add(built.group);
      controls.target.set(0.12, 0.92, 0.15);
      camera.position.set(-1.95, 1.55, 2.35);
      controls.update();
      playing = true;
      if (onStatusCb) onStatusCb('ready');
    } catch (err) {
      console.error('Error cargando máquina 3D:', err);
      if (onStatusCb) onStatusCb('error', err?.message || 'Error al cargar la máquina 3D');
    }
    return;
  }

  const ext = (explicitExt || url.split('?')[0].split('.').pop() || '').toLowerCase();

  try {
    if (ext === 'fbx') {
      const buf = await fetchModelArrayBuffer(url);
      const fbx = new FBXLoader().parse(buf, '');
      activeModel = fbx;
      scene.add(fbx);
      normalizeAndFrame(fbx, true);
      attachAnimations(fbx, fbx.animations);
    } else {
      const buf = await fetchModelArrayBuffer(url);
      const gltf = await new Promise((resolve, reject) => {
        new GLTFLoader().parse(buf, '', resolve, reject);
      });
      activeModel = gltf.scene;
      scene.add(gltf.scene);
      normalizeAndFrame(gltf.scene, false);
      attachAnimations(gltf.scene, gltf.animations);
    }
  } catch (err) {
    console.error('Error cargando animación 3D:', err);
    if (onStatusCb) onStatusCb('error', err?.message || 'No se pudo cargar el archivo 3D');
  }
}

window.Profit3D = {
  async mount(container, url, options = {}) {
    onProgressCb = options.onProgress || null;
    onStatusCb = options.onStatus || null;
    speed = options.speed || 1;
    playing = true;
    ensureScene(container);
    if (url) {
      await loadUrl(url, options.ext);
    }
  },
  async loadFile(file) {
    if (!file || !mountedContainer) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const objUrl = URL.createObjectURL(file);
    try {
      await loadUrl(objUrl, ext);
    } finally {
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    }
  },
  togglePlay() {
    playing = !playing;
    return playing;
  },
  setPlaying(val) {
    playing = !!val;
    return playing;
  },
  setSpeed(val) {
    speed = Number(val) || 1;
  },
  seek(ratio) {
    const clamped = Math.max(0, Math.min(1, Number(ratio)));
    playing = false;
    if (activeMachine) {
      machineTime = clamped * activeMachine.duration;
      const k = 0.5 - 0.5 * Math.cos(clamped * Math.PI * 2);
      activeMachine.update(k);
      return;
    }
    if (!mixer || !action || !clip) return;
    action.time = clamped * clip.duration;
    mixer.update(0);
  },
  resetCamera() {
    if (activeMachine) {
      controls.target.set(0.12, 0.92, 0.15);
      camera.position.set(-1.95, 1.55, 2.35);
      controls.update();
      return;
    }
    frameDefault();
  },
  unmount() {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (renderer) renderer.setAnimationLoop(null);
    clearModel();
    mountedContainer = null;
    onProgressCb = null;
    onStatusCb = null;
  }
};

// Generador de miniaturas 640x640 limpias desde los .glb reales (fondo estudio uniforme #bfc5cb, sin paredes curvas ni sombras)
const GLB_SEAM_FIX = new Set([
  'assets/3d/bear_crawl.glb',
  'assets/3d/clean_and_jerk.glb',
  'assets/3d/kettlebell_swing.glb',
  'assets/3d/lunge_video.glb',
  'assets/3d/push_up.glb',
  'assets/3d/snatch.glb',
  'assets/3d/squat_video.glb'
]);
const GLB_THUMB_STORE = 'profit_gthumb_v2_';
const glbThumbCache = {};
const glbThumbQueue = [];
let glbThumbBusy = false;
let glbThumbRenderer = null;

function readStoredGlbThumb(path) {
  if (glbThumbCache[path]) return glbThumbCache[path];
  try {
    const raw = localStorage.getItem(GLB_THUMB_STORE + path);
    if (raw) {
      glbThumbCache[path] = raw;
      return raw;
    }
  } catch (_) {}
  return '';
}

function writeStoredGlbThumb(path, dataUrl) {
  glbThumbCache[path] = dataUrl;
  try {
    localStorage.setItem(GLB_THUMB_STORE + path, dataUrl);
  } catch (_) {}
}

async function processGlbThumbQueue() {
  if (glbThumbBusy || !glbThumbQueue.length) return;
  glbThumbBusy = true;

  if (!glbThumbRenderer) {
    glbThumbRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    glbThumbRenderer.setSize(480, 480);
    glbThumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
    glbThumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    glbThumbRenderer.toneMappingExposure = 1.05;
  }

  const tScene = new THREE.Scene();
  tScene.background = new THREE.Color(0xbfc5cb);
  tScene.add(new THREE.HemisphereLight(0xffffff, 0x6f757c, 1.55));
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(2.5, 4.2, 2.8);
  tScene.add(key);
  const rim = new THREE.DirectionalLight(0xe86a3a, 0.50);
  rim.position.set(-2.5, 2.2, -2.0);
  tScene.add(rim);

  const tCam = new THREE.PerspectiveCamera(40, 1, 0.1, 30);
  const loader = new GLTFLoader();

  while (glbThumbQueue.length) {
    const modelPath = glbThumbQueue.shift();
    if (!glbThumbCache[modelPath]) {
      try {
        const gltf = await loader.loadAsync(modelPath);
        const root = gltf.scene;
        root.traverse((obj) => {
          if (obj.isMesh || obj.isSkinnedMesh) obj.frustumCulled = false;
        });
        tScene.add(root);

        if (gltf.animations && gltf.animations.length) {
          const m = new THREE.AnimationMixer(root);
          let mainDur = gltf.animations[0].duration || 1;
          for (const c of gltf.animations) {
            if (c.duration > mainDur) mainDur = c.duration;
            m.clipAction(c).play();
          }
          // Sample at dynamic peak pose with BOTH body & barbell synced
          m.update(mainDur * 0.45);
        }

        // Frame cleanly matching OpenGym3D studio framing
        if (modelPath.includes('push_up') || modelPath.includes('bear_crawl')) {
          tCam.position.set(-2.25, 1.18, 2.55);
          tCam.lookAt(0, 0.36, 0);
        } else if (modelPath.includes('clean_and_jerk') || modelPath.includes('snatch')) {
          tCam.position.set(-2.45, 1.42, 3.35);
          tCam.lookAt(0, 0.96, 0);
        } else {
          tCam.position.set(-2.35, 1.38, 3.05);
          tCam.lookAt(0, 0.94, 0);
        }

        glbThumbRenderer.render(tScene, tCam);
        writeStoredGlbThumb(modelPath, glbThumbRenderer.domElement.toDataURL('image/webp', 0.86));
        tScene.remove(root);
      } catch (err) {
        console.warn('No se pudo renderizar miniatura GLB:', modelPath, err);
      }
    }
    const ready = readStoredGlbThumb(modelPath);
    if (ready) {
      document.querySelectorAll(`img[data-glb-thumb="${modelPath}"]`).forEach((img) => {
        img.src = ready;
      });
    }
  }

  glbThumbBusy = false;
}

window.ProfitGlbThumbs = {
  needsCleanThumb(modelPath) {
    return Boolean(modelPath && GLB_SEAM_FIX.has(modelPath));
  },
  get(modelPath) {
    return readStoredGlbThumb(modelPath);
  },
  hydrate() {
    document.querySelectorAll('img[data-glb-thumb]').forEach((img) => {
      const path = img.dataset.glbThumb;
      if (!path) return;
      const ready = readStoredGlbThumb(path);
      if (ready) {
        img.src = ready;
      } else if (!glbThumbQueue.includes(path)) {
        glbThumbQueue.push(path);
      }
    });
    processGlbThumbQueue();
  }
};
