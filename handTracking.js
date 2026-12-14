let mediaPipeModulePromise = null;

/**
 * The tracking runtime is ~150 KB of JavaScript and is only needed after the
 * visitor grants camera access. Loading it on demand keeps the first paint fast.
 */
function loadMediaPipe() {
  if (!mediaPipeModulePromise) {
    // Keep the import specifier as a variable so bundlers don't hoist it.
    const specifier = '@mediapipe/tasks-vision';
    mediaPipeModulePromise = import(/* @vite-ignore */ specifier).catch((error) => {
      mediaPipeModulePromise = null;
      throw error;
    });
  }
  return mediaPipeModulePromise;
}

const TAU = Math.PI * 2;

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const FINGERS = [
  { name: 'thumb', chain: [2, 3, 4], tip: 4, reach: [0.98, 1.3], straight: [0.78, 0.96], weight: 0.75 },
  { name: 'index', chain: [5, 6, 7, 8], tip: 8, reach: [1.06, 1.52], straight: [0.72, 0.93], weight: 1.05 },
  { name: 'middle', chain: [9, 10, 11, 12], tip: 12, reach: [1.14, 1.66], straight: [0.72, 0.94], weight: 1.15 },
  { name: 'ring', chain: [13, 14, 15, 16], tip: 16, reach: [1.08, 1.57], straight: [0.72, 0.94], weight: 1.0 },
  { name: 'pinky', chain: [17, 18, 19, 20], tip: 20, reach: [0.98, 1.45], straight: [0.7, 0.93], weight: 0.85 }
];

/**
 * Hand-landmark assets are hosted in several places. Overseas visitors get the
 * best speed from GitHub Pages / jsDelivr; visitors in mainland China usually
 * get the best speed from the npmmirror CDN. Every source is tried in order.
 */
const HAND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const TRACKING_ASSETS = [
  {
    label: '本地资源（GitHub Pages / localhost）',
    wasm: '../vendor/mediapipe/wasm'
  },
  {
    // npmmirror does not publish the hand model inside the npm package, so this
    // source only replaces the 14 MB WASM runtime; the model is fetched above.
    label: '国内镜像 CDN',
    wasm: 'https://registry.npmmirror.com/@mediapipe/tasks-vision/1.2.0/files/wasm'
  },
  {
    label: 'jsDelivr CDN',
    wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0/wasm'
  },
  {
    label: 'unpkg CDN',
    wasm: 'https://unpkg.com/@mediapipe/tasks-vision@1.2.0/wasm'
  }
];

const MODEL_SOURCES = [
  { label: '本地资源', url: '../vendor/mediapipe/models/hand_landmarker.task' },
  { label: '官方模型仓库', url: HAND_MODEL_URL }
];

/**
 * Files the recogniser needs at runtime. `main.js` downloads these in the
 * background and stores them in Cache Storage, so this module can prefer the
 * cached copies instead of waiting for a slow network when the camera starts.
 */
export const RECOGNIZER_ASSETS = {
  version: 'tasks-vision-1.2.0',
  urls: [
    'https://registry.npmmirror.com/@mediapipe/tasks-vision/1.2.0/files/wasm/vision_wasm_internal.js',
    'https://registry.npmmirror.com/@mediapipe/tasks-vision/1.2.0/files/wasm/vision_wasm_internal.wasm',
    HAND_MODEL_URL
  ],
  bytes: (334128 + 14466654 + 7819105) / 1048576
};

const CACHE_NAME = `anthozoa-recognizer@${RECOGNIZER_ASSETS.version}`;

async function fromCache(url) {
  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const response = await cache.match(url);
    return response ? new Uint8Array(await response.arrayBuffer()) : null;
  } catch (error) {
    return null;
  }
}



export function initHandTracker(options) {
  return new HandTracker(options);
}

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0, edge1, value) {
  const x = clamp((value - edge0) / (edge1 - edge0));
  return x * x * (3 - 2 * x);
}

function distance3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

function mapCameraError(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '摄像头权限被拒绝。请在地址栏的网站权限中允许摄像头，然后点击「重新开启」。';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '没有找到可用的摄像头，请连接摄像头后重试。';
    case 'NotReadableError':
      return '摄像头正被其他程序占用。关闭会议软件或相机应用后再试。';
    case 'AbortError':
      return '摄像头启动被中断，请再试一次。';
    default:
      return '无法启动摄像头。请检查设备与浏览器权限后重试。';
  }
}

export class HandTracker {
  constructor({ video, canvas, onStatus, onFrame }) {
    this.video = video;
    this.canvas = canvas;
    this.context = canvas?.getContext('2d') || null;
    this.onStatus = onStatus || (() => {});
    this.onFrame = onFrame || (() => {});

    this.stream = null;
    this.landmarker = null;
    this.running = false;
    this.loading = false;
    this.assetSource = null;

    this.rawLandmarks = null;
    this.rawWorldLandmarks = null;
    this.lastResultAt = 0;
    this.lastDetectAt = 0;
    this.lastVideoTime = -1;
    this.lastSeenAt = 0;
    this.present = false;

    this.smoothFingers = [0, 0, 0, 0, 0];
    this.openness = 0;
    this.handTarget = { x: 0, y: 0 };
    this.handNdc = { x: 0.12, y: 0.08 };
    this.fingertipNdc = { x: 0.12, y: 0.15 };

    this.detectionFrames = 0;
    this.fpsWindowStart = 0;
    this.fps = 0;
    this.lastStatus = 'standby';
    this.overlayDpr = 1;
    this.overlayWidth = 0;
    this.overlayHeight = 0;
    this.resizeObserver = null;

    this.bindResize();
  }

  bindResize() {
    if (!this.canvas) return;
    const resize = () => this.resizeOverlay();
    resize();
    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(resize);
      this.resizeObserver.observe(this.canvas);
    } else {
      window.addEventListener('resize', resize);
    }
  }

  resizeOverlay() {
    if (!this.canvas) return;
    const bounds = this.canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.overlayDpr = dpr;
    this.overlayWidth = bounds.width;
    this.overlayHeight = bounds.height;
    this.canvas.width = Math.round(bounds.width * dpr);
    this.canvas.height = Math.round(bounds.height * dpr);
    if (this.rawLandmarks) this.drawOverlay();
  }

  emit(type, payload = {}) {
    this.onStatus({ type, ...payload });
  }

  async start() {
    if (this.running) return true;
    if (this.loading) return false;
    this.loading = true;
    this.cancelPending = false;

    try {
      this.emit('requesting-camera', { message: '正在请求摄像头权限…' });
      await this.startCamera();
      if (this.cancelPending) throw new Error('Cancelled');
      this.emit('camera-ready', { message: '镜头已连接' });

      // The model is small compared with the WASM runtime, so fetch it while the
      // runtime downloads. If this fails, createLandmarker still tries the CDN.
      const modelPromise = this.fetchModel((loaded) => {
        this.emit('loading-progress', {
          message: `手部识别模型加载中 · ${(loaded / 1048576).toFixed(1)} MB`,
          stage: 'model',
          megabytes: loaded / 1048576
        });
      }).catch((error) => {
        // If the model download fails here, createLandmarker still tries the
        // official model host before reporting an error.
        console.warn('[HandTracker] model fetch failed, will retry later', error);
        return this.fetchModel();
      });

      this.emit('loading-model', { message: '正在加载手部识别模型…' });
      const landmarker = await this.createLandmarker(modelPromise);
      const cancelled = this.cancelPending;
      this.cancelPending = false;
      if (cancelled) {
        try {
          landmarker.close();
        } catch (error) {
          console.warn('[HandTracker] unable to close cancelled landmarker', error);
        }
        return false;
      }
      this.landmarker = landmarker;
      this.running = true;
      this.lastStatus = 'ready';
      this.emit('ready', { message: '模型就绪', source: this.assetSource });
      return true;
    } catch (error) {
      console.error('[HandTracker]', error);
      this.stop();
      if (this.cancelPending) {
        this.cancelPending = false;
        return false;
      }
      const message = error?.userMessage || mapCameraError(error);
      this.emit('error', { message, error });
      return false;
    } finally {
      this.loading = false;
    }
  }

  async startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      const error = new Error('MediaDevices unavailable');
      error.userMessage = '当前页面无法访问摄像头。请使用 HTTPS 地址（如 GitHub Pages）打开页面。';
      throw error;
    }

    const constraints = {
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 }
      }
    };

    try {
      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      // Some cameras dislike strict constraints. Try once with a relaxed request.
      if (error?.name === 'OverconstrainedError' || error?.name === 'NotFoundError') {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      } else {
        throw error;
      }
    }

    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;

    await new Promise((resolve, reject) => {
      const ready = () => {
        cleanup();
        resolve();
      };
      const failed = () => {
        cleanup();
        reject(new Error('Video metadata failed'));
      };
      const cleanup = () => {
        this.video.removeEventListener('loadedmetadata', ready);
        this.video.removeEventListener('error', failed);
      };
      if (this.video.readyState >= 1) {
        ready();
      } else {
        this.video.addEventListener('loadedmetadata', ready, { once: true });
        this.video.addEventListener('error', failed, { once: true });
      }
    });

    try {
      await this.video.play();
    } catch (error) {
      // Autoplay is normally allowed because the video is muted. If it is not,
      // the next user click can still start it.
      console.warn('[HandTracker] video.play() was delayed', error);
    }

    this.lastDetectAt = 0;
    this.lastVideoTime = -1;
  }

  resolveUrl(path) {
    if (/^https?:\/\//.test(path)) return path;
    return new URL(path, import.meta.url).href;
  }

  async fetchWithTimeout(url, timeoutMs, onProgress) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: 'force-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      const total = Number(response.headers.get('content-length') || 0);
      if (!response.body || !onProgress) {
        const buffer = await response.arrayBuffer();
        onProgress?.(buffer.byteLength, buffer.byteLength);
        return new Uint8Array(buffer);
      }
      const reader = response.body.getReader();
      const chunks = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        onProgress(loaded, total || loaded);
      }
      const merged = new Uint8Array(loaded);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return merged;
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchModel(onProgress) {
    // The background pre-download usually has the official model cached already.
    const warmed = await fromCache(HAND_MODEL_URL);
    if (warmed) {
      onProgress?.(warmed.byteLength, warmed.byteLength);
      return warmed;
    }
    let lastError = null;
    for (const source of MODEL_SOURCES) {
      const url = this.resolveUrl(source.url);
      try {
        return await this.fetchWithTimeout(url, 45000, onProgress);
      } catch (error) {
        lastError = error;
        console.warn('[HandTracker] model source failed', source.label, error);
      }
    }
    throw lastError || new Error('model unavailable');
  }

  async createLandmarker(modelPromise) {
    const options = {
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55
    };

    this.emit('loading-progress', { message: '正在准备识别组件…', stage: 'module' });
    const { FilesetResolver, HandLandmarker } = await loadMediaPipe();

    const errors = [];
    for (const source of TRACKING_ASSETS) {
      const filesetUrl = this.resolveUrl(source.wasm);
      try {
        this.emit('loading-progress', { message: `正在准备识别引擎（约 14 MB）· ${source.label}`, stage: 'wasm' });
        const fileset = await FilesetResolver.forVisionTasks(filesetUrl);
        const modelBuffer = await modelPromise;
        for (const delegate of ['GPU', 'CPU']) {
          try {
            const landmarker = await HandLandmarker.createFromOptions(fileset, {
              ...options,
              baseOptions: { modelAssetBuffer: modelBuffer, delegate }
            });
            this.assetSource = source.label;
            return landmarker;
          } catch (error) {
            errors.push({ source: source.label, delegate, error });
            console.warn('[HandTracker] createFromOptions failed', source.label, delegate, error);
            if (delegate === 'GPU') {
              this.emit('loading-progress', {
                message: '显卡加速不可用，正在切换 CPU 模式…',
                stage: 'fallback'
              });
            }
          }
        }
      } catch (error) {
        errors.push({ source: source.label, error });
        console.warn('[HandTracker] asset source failed', source.label, error);
      }
      this.emit('loading-progress', { message: `${source.label} 不可用，正在切换备用线路…`, stage: 'fallback' });
    }

    console.error('[HandTracker] every asset source failed', errors);
    const error = new Error('Model assets unavailable');
    error.userMessage =
      '手部识别模型下载失败。请检查网络连接后点击「重新开启」；也可以先点「观看演示」查看花朵动画。';
    throw error;
  }

  update(now) {
    if (!this.running || !this.landmarker) return;
    if (!this.video.videoWidth || this.video.readyState < 2) return;

    // Inference is intentionally capped near 30fps; rendering stays at 60.
    if (now - this.lastDetectAt < 30) return;
    if (this.video.currentTime === this.lastVideoTime) return;

    this.lastDetectAt = now;
    this.lastVideoTime = this.video.currentTime;

    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, now);
    } catch (error) {
      console.error('[HandTracker] detection failed', error);
      this.emit('error', {
        message: '手部识别暂时中断，正在尝试恢复。',
        recoverable: true
      });
      return;
    }

    this.countFps(now);

    const landmarks = result?.landmarks?.[0];
    if (!landmarks) {
      this.rawLandmarks = null;
      this.rawWorldLandmarks = null;
      this.clearOverlay();
      // Allow a little slack for slower machines: a single delayed inference
      // should not make the flower think the hand has vanished.
      if (now - this.lastSeenAt > 1000 && this.lastStatus !== 'lost') {
        this.present = false;
        this.lastStatus = 'lost';
        this.emit('lost', { message: '正在寻找手…' });
      }
      return;
    }

    const world = result?.worldLandmarks?.[0] || landmarks;
    const handedness = result?.handedness?.[0]?.[0]?.categoryName || '—';

    this.rawLandmarks = landmarks;
    this.rawWorldLandmarks = world;
    this.lastSeenAt = now;
    this.present = true;

    const metrics = this.computeMetrics(landmarks, world, now);
    const palm = this.averagePoints(landmarks, [0, 5, 9, 13, 17]);
    const middleTip = landmarks[12];
    const wrist = landmarks[0];

    // Mirror x, because the camera preview is mirrored and the gesture should
    // feel like a reflection rather than a remote control.
    this.handTarget.x = 1 - palm.x;
    this.handTarget.y = palm.y;
    this.handNdc.x = (1 - middleTip.x) * 2 - 1;
    this.handNdc.y = (1 - middleTip.y) * 2 - 1;
    this.fingertipNdc.x = this.handNdc.x;
    this.fingertipNdc.y = this.handNdc.y;

    const palmNdc = {
      x: (1 - palm.x) * 2 - 1,
      y: (1 - palm.y) * 2 - 1
    };

    this.drawOverlay(metrics, palm, handedness);

    this.onFrame({
      present: true,
      landmarks,
      worldLandmarks: world,
      handedness,
      openness: metrics.openness,
      fingers: metrics.fingers,
      extended: metrics.extended,
      extendedCount: metrics.extendedCount,
      gesture: metrics.gesture,
      palm,
      wrist,
      palmNdc,
      handNdc: this.handNdc,
      handTarget: this.handTarget,
      timestamp: now,
      fps: this.fps
    });

    if (this.lastStatus !== 'tracking') {
      this.lastStatus = 'tracking';
      this.emit('tracking', { message: '手势已连接', handedness });
    }
  }

  computeMetrics(landmarks, world, now) {
    const palmSpan = Math.max(distance3(world[0], world[9]), 0.0001);
    const dt = this.lastResultAt ? clamp((now - this.lastResultAt) / 1000, 0.001, 0.1) : 0.033;
    this.lastResultAt = now;
    const smoothing = 1 - Math.exp(-dt * 18);

    const fingers = [];
    const extended = [];
    let weighted = 0;
    let totalWeight = 0;

    FINGERS.forEach((definition, index) => {
      const chain = definition.chain;
      let pathLength = 0;
      for (let i = 1; i < chain.length; i += 1) {
        pathLength += distance3(world[chain[i - 1]], world[chain[i]]);
      }

      const chord = distance3(world[chain[0]], world[chain[chain.length - 1]]);
      const straightness = pathLength > 0 ? chord / pathLength : 0;
      const reach = distance3(world[definition.tip], world[0]) / palmSpan;

      const straightScore = smoothstep(definition.straight[0], definition.straight[1], straightness);
      const reachScore = smoothstep(definition.reach[0], definition.reach[1], reach);
      // Finger straightness is the clearest signal; reach disambiguates a
      // straight but folded thumb from an extended one.
      const rawScore = clamp(straightScore * 0.62 + reachScore * 0.38);

      const previous = this.smoothFingers[index];
      const score = previous + (rawScore - previous) * smoothing;
      this.smoothFingers[index] = score;
      fingers.push(score);
      extended.push(score > 0.53);
      weighted += score * definition.weight;
      totalWeight += definition.weight;
    });

    let openness = weighted / totalWeight;

    // A confident open palm shouldn't be held back by a slightly bent thumb.
    if (extended[1] && extended[2] && extended[3]) {
      openness = Math.max(openness, 0.78);
    }
    if (!extended[1] && !extended[2] && !extended[3] && !extended[4]) {
      openness = Math.min(openness, 0.16);
    }

    this.openness = openness;
    const extendedCount = extended.filter(Boolean).length;
    let gesture = 'half';
    if (extendedCount <= 1) gesture = 'fist';
    else if (extendedCount >= 4) gesture = 'open';

    return {
      openness,
      fingers,
      extended,
      extendedCount,
      gesture
    };
  }

  countFps(now) {
    this.detectionFrames += 1;
    if (!this.fpsWindowStart) this.fpsWindowStart = now;
    if (now - this.fpsWindowStart >= 700) {
      this.fps = Math.round((this.detectionFrames * 1000) / (now - this.fpsWindowStart));
      this.detectionFrames = 0;
      this.fpsWindowStart = now;
      this.emit('fps', { fps: this.fps });
    }
  }

  averagePoints(points, indices) {
    const total = { x: 0, y: 0, z: 0 };
    indices.forEach((index) => {
      total.x += points[index].x;
      total.y += points[index].y;
      total.z += points[index].z || 0;
    });
    return {
      x: total.x / indices.length,
      y: total.y / indices.length,
      z: total.z / indices.length
    };
  }

  /* ---------------------------------------------------------------------- */
  /*  Hand skeleton overlay                                                 */
  /* ---------------------------------------------------------------------- */

  clearOverlay() {
    if (!this.context || !this.canvas) return;
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  drawOverlay(metrics = null, palm = null, handedness = '') {
    if (!this.context || !this.rawLandmarks) return;
    const ctx = this.context;
    const canvas = this.canvas;
    const width = canvas.width;
    const height = canvas.height;
    const dpr = this.overlayDpr;

    ctx.clearRect(0, 0, width, height);
    const videoWidth = this.video.videoWidth || 1280;
    const videoHeight = this.video.videoHeight || 720;
    const scale = Math.max(width / videoWidth, height / videoHeight);
    const drawWidth = videoWidth * scale;
    const drawHeight = videoHeight * scale;
    const offsetX = (width - drawWidth) / 2;
    const offsetY = (height - drawHeight) / 2;

    const project = (landmark) => ({
      x: offsetX + (1 - landmark.x) * drawWidth,
      y: offsetY + landmark.y * drawHeight
    });

    const points = this.rawLandmarks.map(project);
    const open = metrics?.openness ?? this.openness;
    const accent = open > 0.65 ? '140, 239, 255' : '255, 140, 175';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // A soft double-stroke keeps the skeleton legible over a real video feed.
    CONNECTIONS.forEach(([from, to]) => {
      const a = points[from];
      const b = points[to];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = `rgba(${accent}, 0.22)`;
      ctx.lineWidth = 4.4 * dpr;
      ctx.shadowColor = `rgba(${accent}, 0.6)`;
      ctx.shadowBlur = 8 * dpr;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = `rgba(${accent}, 0.72)`;
      ctx.lineWidth = 1.1 * dpr;
      ctx.shadowBlur = 0;
      ctx.stroke();
    });

    points.forEach((point, index) => {
      const isTip = [4, 8, 12, 16, 20].includes(index);
      const isPalm = [0, 5, 9, 13, 17].includes(index);
      const radius = (isTip ? 2.6 : isPalm ? 2.0 : 1.35) * dpr;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, TAU);
      ctx.fillStyle = isTip ? `rgba(255, 244, 236, 0.95)` : `rgba(${accent}, 0.88)`;
      ctx.shadowColor = `rgba(${accent}, 0.85)`;
      ctx.shadowBlur = isTip ? 9 * dpr : 4 * dpr;
      ctx.fill();
    });

    if (palm && metrics) {
      const palmPoint = project(palm);
      const arcRadius = 18 * dpr;
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(palmPoint.x, palmPoint.y, arcRadius, -Math.PI / 2, -Math.PI / 2 + TAU);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1 * dpr;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(palmPoint.x, palmPoint.y, arcRadius, -Math.PI / 2, -Math.PI / 2 + TAU * open);
      ctx.strokeStyle = `rgba(${accent}, 0.9)`;
      ctx.lineWidth = 1.6 * dpr;
      ctx.shadowColor = `rgba(${accent}, 0.75)`;
      ctx.shadowBlur = 6 * dpr;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(palmPoint.x, palmPoint.y, 1.6 * dpr, 0, TAU);
      ctx.fillStyle = 'rgba(255, 244, 236, 0.95)';
      ctx.fill();
    }

    if (handedness) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(240, 235, 230, 0.55)';
      ctx.font = `${6.5 * dpr}px "SFMono-Regular", Consolas, monospace`;
      ctx.letterSpacing = `${1 * dpr}px`;
      ctx.fillText(`${handedness.toUpperCase()} HAND`, 8 * dpr, height - 7 * dpr);
    }

    ctx.restore();
  }

  stop() {
    this.running = false;
    this.present = false;
    this.rawLandmarks = null;
    this.clearOverlay();
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch (error) {
        console.warn('[HandTracker] unable to close landmarker', error);
      }
      this.landmarker = null;
    }
  }

  dispose() {
    this.stop();
    this.resizeObserver?.disconnect();
  }
}
