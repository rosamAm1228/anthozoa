import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Flower } from './flower.js';
import { initHandTracker, RECOGNIZER_ASSETS } from './handTracking.js';

/* -------------------------------------------------------------------------- */
/*  DOM                                                                       */
/* -------------------------------------------------------------------------- */

const dom = {
  app: document.getElementById('app'),
  canvas: document.getElementById('scene'),
  loadingVeil: document.getElementById('loadingVeil'),
  webglError: document.getElementById('webglError'),
  startDock: document.getElementById('startDock'),
  startBtn: document.getElementById('startBtn'),
  startBtnLabel: document.getElementById('startBtnLabel'),
  demoBtn: document.getElementById('demoBtn'),
  dockError: document.getElementById('dockError'),
  livePill: document.getElementById('livePill'),
  liveText: document.getElementById('liveText'),
  fullscreenBtn: document.getElementById('fullscreenBtn'),
  openNumber: document.getElementById('openNumber'),
  bloomFill: document.getElementById('bloomFill'),
  stateName: document.getElementById('stateName'),
  stateEn: document.getElementById('stateEn'),
  telemetry: document.getElementById('telemetry'),
  panelNote: document.getElementById('panelNote'),
  fingerGrid: document.getElementById('fingerGrid'),
  preview: document.getElementById('preview'),
  video: document.getElementById('video'),
  handCanvas: document.getElementById('handCanvas'),
  previewEmpty: document.getElementById('previewEmpty'),
  trackLabel: document.getElementById('trackLabel'),
  fpsLabel: document.getElementById('fpsLabel'),
  guide: document.getElementById('guide'),
  guideText: document.getElementById('guideText'),
  toast: document.getElementById('toast'),
  clockLabel: document.getElementById('clockLabel'),
  prewarm: document.getElementById('prewarm'),
  prewarmBtn: document.getElementById('prewarmBtn'),
  prewarmTitle: document.getElementById('prewarmTitle'),
  prewarmText: document.getElementById('prewarmText'),
  prewarmBar: document.getElementById('prewarmBar'),
  dockTitle: document.getElementById('dockTitle'),
  dockSub: document.getElementById('dockSub'),
  dockProgress: document.getElementById('dockProgress')
};

const fingerElements = Array.from(dom.fingerGrid.querySelectorAll('.finger'));

/* -------------------------------------------------------------------------- */
/*  Configuration                                                             */
/* -------------------------------------------------------------------------- */

const params = new URLSearchParams(window.location.search);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const forcedOpenParam = params.has('bloom') ? Number.parseFloat(params.get('bloom') || '1') : null;
const forcedOpen = Number.isFinite(forcedOpenParam) ? THREE.MathUtils.clamp(forcedOpenParam, 0, 1) : null;
const qualityParam = Number.parseFloat(params.get('quality') || '');
const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const quality = Number.isFinite(qualityParam)
  ? THREE.MathUtils.clamp(qualityParam, 0.25, 1.4)
  : coarsePointer
    ? 0.72
    : 1;

const state = {
  started: false,
  demo: false,
  cameraActive: false,
  modelReady: false,
  handPresent: false,
  handOpen: 0,
  handTarget: { x: 0.5, y: 0.5 },
  handNdc: new THREE.Vector2(0.1, 0.05),
  lastHandAt: -Infinity,
  open: forcedOpen ?? 0.07,
  target: forcedOpen ?? 0.07,
  velocity: 0,
  pulse: 0,
  displayOpen: forcedOpen ?? 0.07,
  fingers: [0.08, 0.08, 0.08, 0.08, 0.08],
  hudFingers: [0.08, 0.08, 0.08, 0.08, 0.08],
  demoTime: 0,
  pointer: new THREE.Vector2(0, 0),
  pointerActive: false,
  pointerLastMoved: -Infinity,
  lastHudUpdate: 0,
  lastUiState: '',
  manual: forcedOpen !== null,
  fps: 0
};

/* -------------------------------------------------------------------------- */
/*  Renderer                                                                  */
/* -------------------------------------------------------------------------- */

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: dom.canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.setClearColor(0x030308, 1);
} catch (error) {
  console.error('[Anthozoa] WebGL unavailable', error);
  dom.loadingVeil.dataset.visible = 'false';
  dom.webglError.hidden = false;
  throw error;
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 60);
const viewport = new THREE.Vector2(window.innerWidth, window.innerHeight);
let pixelRatio = Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.65 : 1.9);

/* -------------------------------------------------------------------------- */
/*  Backdrop                                                                  */
/* -------------------------------------------------------------------------- */

const backdropVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.999, 1.0);
  }
`;

const backdropFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uPointer;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      value += amplitude * noise(p);
      p = p * 2.03 + vec2(13.7, 7.1);
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
    p += uPointer * 0.018;

    vec3 color = vec3(0.0035, 0.0042, 0.0092);

    float warm = exp(-dot(p - vec2(0.2, 0.08), p - vec2(0.2, 0.08)) * 3.6);
    color += vec3(0.057, 0.016, 0.038) * warm;

    float cool = exp(-dot(p - vec2(-0.7, -0.36), p - vec2(-0.7, -0.36)) * 4.8);
    color += vec3(0.002, 0.036, 0.052) * cool;

    vec2 drift = vec2(uTime * 0.0038, -uTime * 0.0027);
    float cloudA = fbm(p * 2.15 + drift + vec2(4.3, 1.7));
    float cloudB = fbm(p * 3.4 - drift * 1.5 + vec2(-1.8, 9.2));
    float cloud = smoothstep(0.36, 0.84, cloudA * 0.72 + cloudB * 0.28);

    color += mix(vec3(0.018, 0.008, 0.038), vec3(0.004, 0.026, 0.036), cloudB) * cloud * 0.84;

    float lower = smoothstep(-0.58, -0.04, p.y);
    color += vec3(0.008, 0.013, 0.026) * lower * 0.65;

    float vignette = smoothstep(1.24, 0.24, length(p * vec2(0.88, 1.0)));
    color *= 0.52 + vignette * 0.62;

    float grain = hash21(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5;
    color += grain * 0.006;

    gl_FragColor = vec4(color, 1.0);
  }
`;

const backdropUniforms = {
  uTime: { value: 0 },
  uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
  uPointer: { value: new THREE.Vector2(0, 0) }
};

const backdrop = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: backdropUniforms,
    vertexShader: backdropVertexShader,
    fragmentShader: backdropFragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false
  })
);
backdrop.frustumCulled = false;
backdrop.renderOrder = -1000;
scene.add(backdrop);

/* -------------------------------------------------------------------------- */
/*  Flower + atmosphere                                                       */
/* -------------------------------------------------------------------------- */

const flower = new Flower({ quality });
flower.group.position.set(0.12, 0.14, 0);
scene.add(flower.group);

function createDust() {
  const group = new THREE.Group();
  const random = (() => {
    let seed = 0x1f3a91c;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  })();

  const layers = [
    { count: 950, color: 0xb7c8ff, size: 0.036, opacity: 0.48, depth: [-12, -3] },
    { count: 120, color: 0xff9fc4, size: 0.12, opacity: 0.2, depth: [-8, 1] },
    { count: 80, color: 0x7fe9ff, size: 0.09, opacity: 0.16, depth: [-6, 1] }
  ];

  layers.forEach((layer) => {
    const positions = new Float32Array(layer.count * 3);
    for (let i = 0; i < layer.count; i += 1) {
      positions[i * 3] = (random() - 0.5) * 18;
      positions[i * 3 + 1] = (random() - 0.5) * 11;
      positions[i * 3 + 2] = layer.depth[0] + random() * (layer.depth[1] - layer.depth[0]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: layer.color,
      size: layer.size,
      map: flower.glowTexture,
      transparent: true,
      opacity: layer.opacity,
      sizeAttenuation: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    group.add(points);
  });

  return group;
}

const dust = createDust();
scene.add(dust);

function createOrbitRings() {
  const group = new THREE.Group();
  const rings = [];
  const definitions = [
    { radius: 3.12, count: 360, color: 0x8eefff, size: 0.023, opacity: 0.13, tilt: 1.06, roll: 0.1 },
    { radius: 3.58, count: 270, color: 0xff91b9, size: 0.027, opacity: 0.09, tilt: 1.24, roll: -0.42 }
  ];

  definitions.forEach((definition, index) => {
    const positions = new Float32Array(definition.count * 3);
    for (let i = 0; i < definition.count; i += 1) {
      const angle = (i / definition.count) * Math.PI * 2 + Math.random() * 0.01;
      const radius = definition.radius * (0.995 + Math.random() * 0.01);
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = Math.sin(angle) * radius;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 0.06;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: definition.color,
      size: definition.size,
      map: flower.glowTexture,
      transparent: true,
      opacity: definition.opacity,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    });
    const points = new THREE.Points(geometry, material);
    points.rotation.x = definition.tilt;
    points.rotation.z = definition.roll + index * 0.1;
    points.userData.baseOpacity = definition.opacity;
    points.frustumCulled = false;
    group.add(points);
    rings.push(points);
  });

  flower.group.add(group);
  return { group, rings };
}

const orbitRings = createOrbitRings();

/* -------------------------------------------------------------------------- */
/*  Post-processing                                                           */
/* -------------------------------------------------------------------------- */

const composer = new EffectComposer(renderer);
composer.setPixelRatio(pixelRatio);
const renderPass = new RenderPass(scene, camera);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  reducedMotion ? 0.12 : 0.22,
  0.42,
  0.9
);
const outputPass = new OutputPass();
composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

if (params.get('bloomfx') === '0') {
  bloomPass.enabled = false;
}

/* -------------------------------------------------------------------------- */
/*  Sizing                                                                    */
/* -------------------------------------------------------------------------- */

let baseFlowerScale = 1;

function getCameraDistance(aspect) {
  if (aspect < 0.58) return 12.2;
  if (aspect < 0.78) return 10.8;
  if (aspect < 1.05) return 9.7;
  if (aspect < 1.35) return 9.1;
  return 8.8;
}

function getFlowerScale(aspect) {
  if (aspect < 0.58) return 0.53;
  if (aspect < 0.78) return 0.64;
  if (aspect < 1.05) return 0.78;
  if (aspect < 1.35) return 0.9;
  return 1;
}

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const aspect = width / height;
  pixelRatio = Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.65 : 1.9);

  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  camera.aspect = aspect;
  camera.position.set(0, 0.42, getCameraDistance(aspect));
  camera.lookAt(0, 0.12, 0);
  camera.updateProjectionMatrix();

  viewport.set(width, height);
  backdropUniforms.uResolution.value.set(width, height);
  baseFlowerScale = getFlowerScale(aspect);
  flower.setViewport(width, height, pixelRatio);
}

window.addEventListener('resize', resize, { passive: true });
resize();

/* -------------------------------------------------------------------------- */
/*  Interaction state                                                         */
/* -------------------------------------------------------------------------- */

let toastTimer = 0;
let guideTimer = 0;

function showToast(message, duration = 3200) {
  dom.toast.textContent = message;
  dom.toast.dataset.visible = 'true';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    dom.toast.dataset.visible = 'false';
  }, duration);
}

function setGuide(message, duration = 6500, mode = 'hint') {
  dom.guideText.textContent = message;
  dom.guide.dataset.mode = mode;
  dom.guide.dataset.visible = 'true';
  window.clearTimeout(guideTimer);
  if (duration > 0) {
    guideTimer = window.setTimeout(() => {
      dom.guide.dataset.visible = 'false';
    }, duration);
  }
}

function showGuide(message, duration = 6500) {
  setGuide(message, duration, 'hint');
}

function hideGuide() {
  window.clearTimeout(guideTimer);
  dom.guide.dataset.visible = 'false';
}

function setDockProgress(visible) {
  const dockProgress = document.getElementById('dockProgress');
  if (!dockProgress) return;
  dockProgress.dataset.visible = visible ? 'true' : 'false';
  dom.startDock.dataset.loading = visible ? 'true' : 'false';
}

function setLive(stateName, text) {
  dom.livePill.dataset.state = stateName;
  dom.liveText.textContent = text;
}

function setDockError(message = '') {
  dom.dockError.textContent = message;
  dom.dockError.dataset.visible = message ? 'true' : 'false';
}

function setBusy(busy, label = '') {
  dom.startBtn.disabled = busy;
  // "观看演示" stays available so a slow download never traps the visitor.
  dom.demoBtn.disabled = false;
  dom.startBtn.dataset.busy = busy ? 'true' : 'false';
  if (busy) {
    dom.startBtnLabel.textContent = label || '正在唤醒…';
  }
  setDockProgress(busy);
}

/* -------------------------------------------------------------------------- */
/*  Recogniser pre-download                                                   */
/* -------------------------------------------------------------------------- */

const PREWARM_CACHE = `anthozoa-recognizer@${RECOGNIZER_ASSETS.version}`;
const PREWARM_URLS = [...RECOGNIZER_ASSETS.urls];
const PREWARM_BYTES = RECOGNIZER_ASSETS.bytes;

let engineCached = false;
let prewarming = false;
let prewarmAbort = null;

function setPrewarmState(state, { title, text, action, percent, busy } = {}) {
  if (!dom.prewarm) return;
  dom.prewarm.dataset.state = state;
  if (title) dom.prewarmTitle.textContent = title;
  if (text) dom.prewarmText.textContent = text;
  if (action) dom.prewarmBtn.textContent = action;
  if (percent !== undefined && dom.prewarmBar) dom.prewarmBar.style.width = `${Math.round(percent * 100)}%`;
  dom.prewarmBtn.disabled = Boolean(busy);
}

function setEngineCached() {
  engineCached = true;
  setPrewarmState('done', {
    title: '识别引擎 · 已就绪',
    text: '缓存已保存，开启手势时会立即载入。',
    action: '已下载',
    percent: 1
  });
}

async function isEngineCached() {
  if (engineCached) return true;
  if (!('caches' in window)) return false;
  try {
    const cache = await caches.open(PREWARM_CACHE);
    const results = await Promise.all(PREWARM_URLS.map((url) => cache.match(url)));
    return results.every(Boolean);
  } catch (error) {
    return false;
  }
}

async function restorePrewarmState() {
  if (await isEngineCached()) setEngineCached();
}

/**
 * The recogniser runtime (~17 MB) is the slow part of the first camera start.
 * Download it into a versioned Cache Storage bucket in the background — or on
 * demand from the card — so a slow GitHub Pages link is paid only once.
 */
async function prewarmEngine({ silent = false } = {}) {
  if (prewarming || engineCached) return;
  prewarming = true;
  const controller = new AbortController();
  prewarmAbort = controller;
  if (!silent) {
    setPrewarmState('running', {
      title: '识别引擎 · 下载中',
      text: '约 17 MB，下载完成后会缓存到本机，下次开启速度更快。',
      action: '取消',
      percent: 0,
      busy: false
    });
  }

  try {
    if (!('caches' in window)) throw new Error('Cache Storage unavailable');
    const cache = await caches.open(PREWARM_CACHE);
    const present = await Promise.all(PREWARM_URLS.map((url) => cache.match(url)));
    const missing = PREWARM_URLS.filter((url, index) => !present[index]);
    let doneBytes = (PREWARM_URLS.length - missing.length) * (PREWARM_BYTES / PREWARM_URLS.length);

    await Promise.all(missing.map(async (url) => {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const reader = response.body?.getReader();
      const chunks = [];
      for (;;) {
        const { done, value } = reader ? await reader.read() : { done: true };
        if (done) break;
        chunks.push(value);
        doneBytes += value.byteLength / 1048576;
        if (!silent) {
          setPrewarmState('running', {
            percent: Math.min(0.98, doneBytes / PREWARM_BYTES),
            text: `已下载 ${doneBytes.toFixed(1)} / ${PREWARM_BYTES.toFixed(0)} MB，完成后会缓存到本机。`
          });
        }
      }
      const body = new Blob(chunks, { type: url.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' });
      await cache.put(url, new Response(body));
    }));

    setEngineCached();
    console.info('[Anthozoa] recogniser cached for the next visit');
  } catch (error) {
    console.warn('[Anthozoa] pre-download failed', error);
    if (error?.name === 'AbortError') {
      setPrewarmState('idle', {
        title: '识别引擎 · 未下载',
        text: '已取消下载。开启手势时会自动选择最快的线路。',
        action: '预先下载'
      });
      return null;
    }
    setPrewarmState('error', {
      title: '预先下载失败',
      text: '网络暂时不稳定。仍可直接点击「开启手势」，会自动切换备用线路。',
      action: '重试'
    });
    return null;
  } finally {
    prewarming = false;
    prewarmAbort = null;
  }
  return true;
}

/**
 * Give the page a moment to render before starting the background download
 * (about 17 MB); slow links should not delay the flower's first bloom.
 */
function scheduleBackgroundPrewarm() {
  const begin = async () => {
    if (await isEngineCached()) {
      setEngineCached();
      return;
    }
    if (navigator.connection?.saveData) return;
    if ((performance.getEntriesByType('resource') || []).some((entry) => entry.name.includes('vision_wasm_internal'))) {
      return;
    }
    prewarmEngine({ silent: true });
  };
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(() => begin(), { timeout: 4000 });
  } else {
    window.setTimeout(begin, 2000);
  }
}

function hideStartDock() {
  dom.startDock.dataset.leaving = 'true';
  dom.startDock.setAttribute('aria-hidden', 'true');
  window.setTimeout(() => {
    dom.startDock.style.display = 'none';
  }, 900);
}

function markStarted() {
  state.started = true;
  dom.app.classList.add('is-started');
}

function showPreview(visible) {
  dom.preview.dataset.visible = visible ? 'true' : 'false';
}

function setPreviewStream(streaming) {
  dom.preview.dataset.stream = streaming ? 'true' : 'false';
}

function setPreviewSearching(searching) {
  dom.preview.dataset.searching = searching ? 'true' : 'false';
}

/* -------------------------------------------------------------------------- */
/*  Hand tracking                                                             */
/* -------------------------------------------------------------------------- */

const tracker = initHandTracker({
  video: dom.video,
  canvas: dom.handCanvas,
  onStatus: handleTrackerStatus,
  onFrame: handleHandFrame
});

function handleHandFrame(frame) {
  state.handPresent = true;
  state.lastHandAt = frame.timestamp;
  state.handOpen = frame.openness;
  state.handTarget.x = frame.handTarget.x;
  state.handTarget.y = frame.handTarget.y;
  state.handNdc.set(frame.handNdc.x, frame.handNdc.y);
  state.fingers = frame.fingers;
  state.fps = frame.fps || state.fps;
}

function handleTrackerStatus(status) {
  switch (status.type) {
    case 'requesting-camera':
      setLive('standby', '请求镜头');
      setDockError('');
      break;

    case 'camera-ready':
      state.cameraActive = true;
      showPreview(true);
      setPreviewStream(true);
      setPreviewSearching(true);
      dom.previewEmpty.hidden = true;
      dom.trackLabel.textContent = 'LOADING MODEL';
      setLive('live', '镜头已连接');
      break;

    case 'loading-model':
      setBusy(true, '下载识别引擎…');
      dom.trackLabel.textContent = 'DOWNLOADING';
      setGuide('正在下载识别引擎（首次约 24 MB，之后会缓存，请稍候）…', 0, 'loading');
      break;

    case 'loading-progress':
      dom.startBtnLabel.textContent = status.message;
      dom.trackLabel.textContent = status.stage === 'model' ? 'MODEL' : 'ENGINE';
      setGuide(status.message, 0, 'loading');
      break;

    case 'ready':
      state.modelReady = true;
      dom.trackLabel.textContent = 'SEARCHING';
      setPreviewSearching(true);
      setLive('live', '寻找手掌');
      dom.panelNote.innerHTML = '将手掌放进画面，<br />等待识别。';
      hideGuide();
      break;

    case 'tracking':
      state.handPresent = true;
      dom.preview.dataset.searching = 'false';
      dom.trackLabel.textContent = 'HAND LOCKED';
      setLive('live', '手势已连接');
      dom.telemetry.dataset.connected = 'true';
      dom.panelNote.innerHTML = '手掌已锁定。<br />握拳收拢，张开绽放。';
      break;

    case 'lost':
      if (!state.demo) {
        state.handPresent = false;
        setPreviewSearching(true);
        dom.trackLabel.textContent = 'SEARCHING';
        setLive('live', '寻找手掌');
        dom.telemetry.dataset.connected = 'false';
        dom.panelNote.innerHTML = '将手掌放进画面，<br />等待识别。';
      }
      break;

    case 'fps':
      state.fps = status.fps;
      dom.fpsLabel.textContent = `${status.fps} FPS`;
      break;

    case 'error':
      if (status.recoverable) {
        showToast(status.message, 3500);
        break;
      }
      state.cameraActive = false;
      state.modelReady = false;
      state.handPresent = false;
      setBusy(false);
      resetStartButton('重新开启');
      setDockError(status.message);
      setLive('error', '未连接');
      // Keep the camera preview when only the model download failed.
      showPreview(Boolean(tracker.stream));
      setPreviewStream(Boolean(tracker.stream));
      dom.trackLabel.textContent = 'OFFLINE';
      dom.panelNote.innerHTML = '识别没有连接成功。<br />你可以重试，或观看自动演示。';
      hideGuide();
      showToast(status.message, 6500);
      // A failed start must leave the dock (and the retry button) reachable.
      state.started = false;
      dom.app.classList.remove('is-started');
      dom.startDock.dataset.leaving = 'false';
      dom.startDock.style.display = '';
      dom.startDock.removeAttribute('aria-hidden');
      break;

    default:
      break;
  }
}

async function startCameraExperience() {
  if (dom.startBtn.dataset.busy === 'true') return;
  if (tracker.running) return;

  setBusy(true, '请求镜头…');
  setDockError('');
  setLive('standby', '唤醒镜头');

  // An explicit start takes priority over the background download; aborting it
  // also frees bandwidth so the camera experience begins sooner.
  if (prewarming) {
    prewarmAbort?.abort();
    prewarming = false;
    prewarmAbort = null;
  }

  const started = await tracker.start();
  setBusy(false);
  setDockProgress(false);
  dom.startBtnLabel.textContent = '开启手势';

  if (!started) {
    // Let the visitor retry after a denied camera or a slow download. The dock
    // stays visible so the retry button is one click away.
    state.started = false;
    dom.app.classList.remove('is-started');
    dom.startDock.dataset.leaving = 'false';
    dom.startDock.style.display = '';
    dom.startDock.removeAttribute('aria-hidden');
    resetStartButton('重新开启');
    return;
  }

  markStarted();
  state.demo = false;
  hideStartDock();
  showPreview(true);
  setPreviewStream(true);
  setPreviewSearching(true);
  dom.trackLabel.textContent = 'SEARCHING';
  dom.panelNote.innerHTML = '将手掌放进画面，<br />等待识别。';
  setLive('live', '寻找手掌');
  showGuide('将手掌置于镜头前 · 握拳收拢，张开绽放', 8000);
  showToast('镜头已连接 · 将掌心交给花朵', 3000);
}

function resetStartButton(label) {
  dom.startBtn.dataset.busy = 'false';
  dom.startBtn.disabled = false;
  dom.demoBtn.disabled = false;
  dom.startBtnLabel.textContent = label;
}

/**
 * Switching to demo mode while the model is still downloading would leave a
 * loading indicator behind forever, so tell the tracker to stand down.
 */
function cancelTrackingLoad() {
  if (!tracker.running && tracker.loading) {
    tracker.cancelPending = true;
    tracker.stop();
  }
}

function startDemo({ silent = false } = {}) {
  if (state.demo) return;
  state.demo = true;
  state.manual = false;
  cancelTrackingLoad();
  state.cameraActive = false;
  state.modelReady = false;
  markStarted();
  hideStartDock();
  hideGuide();
  showPreview(false);
  setLive('demo', '自动演示');
  dom.trackLabel.textContent = 'DEMO MODE';
  dom.panelNote.innerHTML = '自动演示中。<br />握拳 / 张开正在循环。';
  dom.telemetry.dataset.connected = 'false';
  showGuide('自动演示中 · 想象一只手掌，正在收拢与绽放', 8000);
  if (!silent) showToast('演示模式 · 正在自动完成一次花期', 3200);
}

function enterStaticPreview(value) {
  state.manual = true;
  state.demo = false;
  state.open = value;
  state.target = value;
  state.displayOpen = value;
  markStarted();
  hideStartDock();
  showPreview(false);
  setLive('demo', '预览状态');
  dom.trackLabel.textContent = 'STATIC PREVIEW';
  dom.panelNote.innerHTML = '静态预览。<br />刷新页面回到互动模式。';
  hideGuide();
}

dom.startBtn.addEventListener('click', startCameraExperience);
dom.demoBtn.addEventListener('click', () => startDemo());
dom.prewarmBtn?.addEventListener('click', () => {
  if (prewarming) {
    prewarmAbort?.abort();
    prewarming = false;
    setPrewarmState('idle', {
      title: '识别引擎 · 未下载',
      text: '已取消下载。随时可以重试，或直接开启手势。',
      action: '预先下载'
    });
    return;
  }
  prewarmEngine();
});
window.addEventListener('online', () => {
  if (dom.prewarm?.dataset.state === 'error') setPrewarmState('idle', { action: '预先下载' });
});

dom.fullscreenBtn.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await dom.app.requestFullscreen();
      dom.fullscreenBtn.setAttribute('aria-label', '退出全屏');
      showToast('已进入全屏 · 按 Esc 退出', 2200);
    } else {
      await document.exitFullscreen();
      dom.fullscreenBtn.setAttribute('aria-label', '进入全屏');
    }
  } catch (error) {
    console.warn('[Anthozoa] fullscreen failed', error);
    showToast('当前浏览器不允许进入全屏。', 2600);
  }
});

document.addEventListener('fullscreenchange', () => {
  dom.fullscreenBtn.setAttribute('aria-label', document.fullscreenElement ? '退出全屏' : '进入全屏');
});

window.addEventListener('pointermove', (event) => {
  state.pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
  state.pointer.y = -((event.clientY / window.innerHeight) * 2 - 1);
  state.pointerActive = true;
  state.pointerLastMoved = performance.now();
}, { passive: true });

/* -------------------------------------------------------------------------- */
/*  UI update                                                                 */
/* -------------------------------------------------------------------------- */

function getStateCopy(open) {
  if (open < 0.2) return { name: '含苞', en: 'DORMANT' };
  if (open < 0.52) return { name: '初绽', en: 'AWAKENING' };
  if (open < 0.82) return { name: '盛放', en: 'BLOOMING' };
  if (open < 0.985) return { name: '将满', en: 'ALMOST THERE' };
  return { name: '满开', en: 'IN FULL BLOOM' };
}

function updateHud(now) {
  const open = state.manual ? state.open : state.displayOpen;
  const percent = Math.round(open * 100);
  dom.openNumber.textContent = String(percent).padStart(2, '0');
  dom.bloomFill.style.width = `${Math.max(3, percent)}%`;

  const copy = getStateCopy(open);
  if (dom.stateName.textContent !== copy.name) dom.stateName.textContent = copy.name;
  if (dom.stateEn.textContent !== copy.en) dom.stateEn.textContent = copy.en;

  const targetFingers = state.handPresent
    ? state.fingers
    : state.demo
      ? [open * 0.88, open * 0.94, open, open * 0.97, open * 0.82]
      : state.manual
        ? [open * 0.9, open, open, open, open * 0.86]
        : [0.06, 0.06, 0.06, 0.06, 0.06];

  state.hudFingers.forEach((current, index) => {
    const target = targetFingers[index] ?? 0.06;
    const next = current + (target - current) * 0.16;
    state.hudFingers[index] = next;
    fingerElements[index].style.setProperty('--v', String(Math.max(0.05, Math.min(1, next))));
  });

  if (state.handPresent && state.lastHandAt > 0) {
    const handOpen = state.handOpen;
    if (handOpen > 0.68) {
      dom.panelNote.innerHTML = '手掌张开 · 花朵正在回应。<br />保持片刻，让光完全展开。';
    } else if (handOpen < 0.28) {
      dom.panelNote.innerHTML = '手指收拢 · 花瓣正在合起。<br />松开拳头，再试一次。';
    } else {
      dom.panelNote.innerHTML = '再张开一点，<br />让光透进来。';
    }
  }
}

function updateClock() {
  const date = new Date();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  dom.clockLabel.textContent = `LOCAL ${hours}:${minutes}:${seconds}`;
}

updateClock();
window.setInterval(updateClock, 1000);

/* -------------------------------------------------------------------------- */
/*  Animation                                                                 */
/* -------------------------------------------------------------------------- */

let lastFrame = performance.now();
let hudAccumulator = 0;
let perfSamples = [];
let forced = false;

function updateSpring(dt) {
  // The flower has a little inertia. A semi-implicit spring gives the bloom
  // an overshoot that reads as breath rather than a mechanical animation.
  const steps = Math.max(1, Math.ceil(dt / 0.016));
  const step = dt / steps;
  const stiffness = 28;
  const damping = 8.4;

  for (let i = 0; i < steps; i += 1) {
    state.velocity += (state.target - state.open) * stiffness * step;
    state.velocity *= Math.exp(-damping * step);
    state.open += state.velocity * step;
  }

  if (state.open < 0) {
    state.open = 0;
    state.velocity = 0;
  } else if (state.open > 1) {
    state.open = 1;
    state.velocity *= 0.35;
  }

  const delta = Math.abs(state.open - state.displayOpen);
  state.pulse = Math.max(state.pulse * Math.exp(-dt * 2.5), Math.min(0.85, delta * 14));
  state.displayOpen += (state.open - state.displayOpen) * (1 - Math.exp(-dt * 18));
}

function getDemoOpen(time) {
  const cycle = (time * 0.115 + 0.18) % 1;
  const rise = THREE.MathUtils.smoothstep(cycle, 0.055, 0.34);
  const fall = 1 - THREE.MathUtils.smoothstep(cycle, 0.63, 0.91);
  return 0.055 + rise * fall * 0.945;
}

function updateTargets(now, time, dt, aspect) {
  if (forcedOpen !== null) {
    state.target = forcedOpen;
    state.open = forcedOpen;
    state.velocity = 0;
    return;
  }

  if (state.demo) {
    state.demoTime += dt;
    const demoOpen = getDemoOpen(state.demoTime);
    state.target = demoOpen;
    state.handPresent = false;
    state.handOpen = demoOpen;
    state.fingers = [demoOpen * 0.9, demoOpen * 0.95, demoOpen, demoOpen * 0.98, demoOpen * 0.84];
    const wave = state.demoTime;
    state.handTarget.x = 0.5 + Math.sin(wave * 0.17) * 0.09;
    state.handTarget.y = 0.5 + Math.cos(wave * 0.13) * 0.045;
    state.handNdc.set(Math.sin(wave * 0.25) * 0.15, Math.cos(wave * 0.19) * 0.12);
    return;
  }

  if (state.cameraActive && state.modelReady) {
    const timeSinceHand = now - state.lastHandAt;
    const hasHand = state.handPresent && timeSinceHand < 1250;

    if (!hasHand && state.handPresent) {
      state.handPresent = false;
    }

    if (hasHand) {
      // Fist ~0.12, open palm ~0.9. The shoulder of the curve makes a small
      // movement near either end feel deliberate instead of twitchy.
      const mapped = THREE.MathUtils.smoothstep(state.handOpen, 0.12, 0.76);
      state.target = mapped;
    } else {
      state.target = 0.055 + Math.sin(time * 0.55) * 0.012;
    }
    return;
  }

  // Idle: a sleeping bud, breathing just enough to look alive.
  state.target = 0.065 + Math.sin(time * 0.48) * 0.018;
}

function updateFlowerMotion(now, time, dt, aspect) {
  let desiredX = 0.12;
  let desiredY = 0.14;
  let moveStrength = 0.4;

  if (state.handPresent && now - state.lastHandAt < 1250) {
    const nx = THREE.MathUtils.clamp((state.handTarget.x - 0.5) * 2, -1, 1);
    const ny = THREE.MathUtils.clamp((0.5 - state.handTarget.y) * 2, -1, 1);
    const rangeX = aspect < 0.8 ? 0.72 : 1.48;
    const rangeY = aspect < 0.8 ? 0.58 : 0.92;
    desiredX = 0.14 + nx * rangeX;
    desiredY = 0.08 + ny * rangeY;
    moveStrength = 3.2;
  } else if (state.demo) {
    desiredX = 0.12 + Math.sin(time * 0.17) * 0.34;
    desiredY = 0.1 + Math.cos(time * 0.13) * 0.15;
    moveStrength = 1.4;
  } else if (state.pointerActive && now - state.pointerLastMoved < 2800) {
    desiredX = 0.12 + state.pointer.x * 0.18;
    desiredY = 0.14 + state.pointer.y * 0.12;
    moveStrength = 1.1;
  } else {
    desiredX = 0.12 + Math.sin(time * 0.21) * 0.1;
    desiredY = 0.14 + Math.sin(time * 0.33) * 0.06;
    moveStrength = 0.9;
  }

  const follow = 1 - Math.exp(-dt * moveStrength);
  flower.group.position.x += (desiredX - flower.group.position.x) * follow;
  flower.group.position.y += (desiredY - flower.group.position.y) * follow;

  const nx = THREE.MathUtils.clamp((state.handTarget.x - 0.5) * 2, -1, 1);
  const ny = THREE.MathUtils.clamp((0.5 - state.handTarget.y) * 2, -1, 1);
  const handTilt = state.handPresent ? 1 : 0.35;
  const targetRotationY = -nx * 0.2 * handTilt + Math.sin(time * 0.23) * 0.035;
  const targetRotationX = ny * 0.1 * handTilt + Math.sin(time * 0.31) * 0.028;
  const targetRotationZ = nx * 0.035 * handTilt + Math.sin(time * 0.17) * 0.026;

  flower.group.rotation.y += (targetRotationY - flower.group.rotation.y) * (1 - Math.exp(-dt * 2.4));
  flower.group.rotation.x += (targetRotationX - flower.group.rotation.x) * (1 - Math.exp(-dt * 2.4));
  flower.group.rotation.z += (targetRotationZ - flower.group.rotation.z) * (1 - Math.exp(-dt * 2.1));

  const budScale = 0.84 + state.open * 0.16;
  const breath = 1 + state.open * 0.045 + Math.sin(time * 0.5) * 0.004 + state.pulse * 0.012;
  flower.group.scale.setScalar(baseFlowerScale * budScale * breath);
}

function updateAtmosphere(time, dt) {
  const open = state.displayOpen;
  backdropUniforms.uTime.value = time;
  backdropUniforms.uPointer.value.lerp(state.pointer, 1 - Math.exp(-dt * 1.3));

  dust.rotation.y = time * 0.0035;
  dust.rotation.x = Math.sin(time * 0.04) * 0.025;

  orbitRings.rings.forEach((points, index) => {
    points.material.opacity = points.userData.baseOpacity * (0.2 + open * 0.9);
    points.rotation.z += dt * (0.006 + index * 0.003) * (index === 0 ? 1 : -1);
  });

  bloomPass.strength = (reducedMotion ? 0.1 : 0.17) + open * 0.13 + state.pulse * 0.05;
  renderer.toneMappingExposure = 0.9 + open * 0.04;
}

function loop() {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0.016);
  lastFrame = now;
  const time = now / 1000;
  const aspect = window.innerWidth / window.innerHeight;
  const elapsed = now / 1000;

  if (state.cameraActive) {
    tracker.update(now);
    if (state.handPresent && now - state.lastHandAt > 1250) {
      state.handPresent = false;
    }
  }

  updateTargets(now, time, dt, aspect);
  updateSpring(dt);
  updateFlowerMotion(now, time, dt, aspect);
  updateAtmosphere(time, dt);

  const pointerRecent = now - state.pointerLastMoved < 2400;
  const handActive = state.handPresent
    ? 1
    : pointerRecent && !state.cameraActive
      ? 0.32
      : 0;
  let handEnergy = 0.55 + state.displayOpen * 0.68 + state.pulse * 0.35;
  if (state.demo) handEnergy *= 0.75;

  const handNdcTarget = state.handPresent
    ? state.handNdc
    : pointerRecent
      ? state.pointer
      : new THREE.Vector2(Math.sin(time * 0.2) * 0.2, Math.cos(time * 0.17) * 0.16);

  flower.update({
    time,
    open: state.displayOpen,
    pulse: state.pulse,
    handNdc: handNdcTarget,
    handActive,
    handEnergy,
    viewport,
    pixelRatio
  });

  hudAccumulator += dt;
  if (hudAccumulator > 0.08) {
    hudAccumulator = 0;
    updateHud(now);
  }

  composer.render();

  // One gentle quality correction for slower GPUs. It only ever lowers the
  // internal resolution; the composition remains intact.
  perfSamples.push(dt);
  if (perfSamples.length > 90) perfSamples.shift();
  if (!forced && elapsed > 6 && perfSamples.length === 90) {
    const average = perfSamples.reduce((sum, value) => sum + value, 0) / perfSamples.length;
    if (average > 0.033 && pixelRatio > 1.15) {
      pixelRatio = Math.max(1.15, pixelRatio - 0.35);
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
      flower.setViewport(window.innerWidth, window.innerHeight, pixelRatio);
      forced = true;
    }
  }

  requestAnimationFrame(loop);
}

/* -------------------------------------------------------------------------- */
/*  Boot                                                                      */
/* -------------------------------------------------------------------------- */

function boot() {
  if (params.get('camera') === '1') {
    window.setTimeout(() => startCameraExperience(), 500);
  } else if (forcedOpen !== null) {
    enterStaticPreview(forcedOpen);
  } else if (params.get('demo') === '1') {
    startDemo({ silent: true });
  }

  window.setTimeout(() => {
    dom.loadingVeil.dataset.visible = 'false';
    dom.app.classList.add('is-ready');
  }, reducedMotion ? 150 : 750);

  if (params.has('bloom') || params.get('demo') === '1') return;

  // Warm the recogniser after the first paint. The helper checks Cache Storage,
  // respects Save-Data and never blocks the flower from blooming.
  scheduleBackgroundPrewarm();

  requestAnimationFrame(loop);
}

if (params.get('debug') === '1') {
  window.__ANTHOZOA__ = {
    scene,
    camera,
    renderer,
    composer,
    bloomPass,
    flower,
    state,
    tracker,
    dust,
    orbitRings
  };
}

window.addEventListener('beforeunload', () => {
  tracker.dispose();
  flower.dispose();
  renderer.dispose();
});

dom.canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  dom.webglError.hidden = false;
  dom.webglError.querySelector('strong').textContent = '花园暂时失去了光。';
  dom.webglError.querySelector('p').textContent = 'WebGL 上下文已丢失。请刷新页面重新进入。';
  dom.loadingVeil.dataset.visible = 'false';
});

window.setTimeout(boot, 60);
