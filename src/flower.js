import * as THREE from 'three';

const TAU = Math.PI * 2;

/* -------------------------------------------------------------------------- */
/*  Deterministic random                                                      */
/* -------------------------------------------------------------------------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function softTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.16, 'rgba(255,255,255,0.82)');
  gradient.addColorStop(0.42, 'rgba(255,255,255,0.24)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/* -------------------------------------------------------------------------- */
/*  Petal vocabulary                                                          */
/* -------------------------------------------------------------------------- */

const LAYERS = [
  { petals: 12, radius: 2.62, width: 0.68, cup: 0.18, points: 610, colorA: '#5144e8', colorB: '#72efff' },
  { petals: 11, radius: 2.45, width: 0.66, cup: 0.23, points: 590, colorA: '#7152f5', colorB: '#a9f7ff' },
  { petals: 11, radius: 2.22, width: 0.62, cup: 0.29, points: 560, colorA: '#a650f2', colorB: '#e4b1ff' },
  { petals: 10, radius: 1.98, width: 0.57, cup: 0.35, points: 530, colorA: '#ed4caa', colorB: '#ffd4e5' },
  { petals: 9, radius: 1.73, width: 0.51, cup: 0.42, points: 490, colorA: '#ff5b88', colorB: '#ffe0d7' },
  { petals: 8, radius: 1.48, width: 0.44, cup: 0.49, points: 440, colorA: '#ff8765', colorB: '#ffe8be' },
  { petals: 8, radius: 1.2, width: 0.36, cup: 0.56, points: 380, colorA: '#ffb36d', colorB: '#fff4d0' },
  { petals: 7, radius: 0.93, width: 0.28, cup: 0.63, points: 320, colorA: '#ffd08a', colorB: '#fffdf0' },
  { petals: 6, radius: 0.66, width: 0.21, cup: 0.7, points: 250, colorA: '#ffe3ad', colorB: '#ffffff' }
];

const BUD_BASE = -0.88;
const BUD_HEIGHT = 1.76;

/* -------------------------------------------------------------------------- */
/*  Geometry builders                                                         */
/* -------------------------------------------------------------------------- */

class FlowerGeometryBuilder {
  constructor(quality = 1) {
    this.quality = quality;
    this.random = mulberry32(0xa47f10c);
    this.positions = [];
    this.buds = [];
    this.colorA = [];
    this.colorB = [];
    this.sizes = [];
    this.seeds = [];
    this.edges = [];
    this.layers = [];
    this.delays = [];
    this.mixes = [];
    this.types = [];
    this.count = 0;
  }

  color(hex) {
    const color = new THREE.Color(hex);
    return [color.r, color.g, color.b];
  }

  add({ bloom, bud, colorA, colorB, size, seed, edge, layer, delay, mix, type = 0 }) {
    this.positions.push(bloom[0], bloom[1], bloom[2]);
    this.buds.push(bud[0], bud[1], bud[2]);
    this.colorA.push(colorA[0], colorA[1], colorA[2]);
    this.colorB.push(colorB[0], colorB[1], colorB[2]);
    this.sizes.push(size);
    this.seeds.push(seed);
    this.edges.push(edge);
    this.layers.push(layer);
    this.delays.push(delay);
    this.mixes.push(mix);
    this.types.push(type);
    this.count += 1;
  }

  addPetals() {
    const random = this.random;
    const layerCount = LAYERS.length;

    LAYERS.forEach((definition, layerIndex) => {
      const layerNorm = layerIndex / (layerCount - 1);
      const colorA = this.color(definition.colorA);
      const colorB = this.color(definition.colorB);
      const perPetal = Math.max(70, Math.round(definition.points * this.quality));
      const layerOffset = layerIndex * 2.399963229728653;
      const delay = layerNorm * 0.17;

      for (let petal = 0; petal < definition.petals; petal += 1) {
        const petalPhase = random() * TAU;
        const lengthScale = 0.88 + random() * 0.22;
        const widthScale = 0.88 + random() * 0.24;
        const angle = layerOffset + (petal / definition.petals) * TAU + (random() - 0.5) * 0.055;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const tanX = -sin;
        const tanY = cos;
        const curl = (random() < 0.5 ? -1 : 1) * (0.35 + random() * 0.75);
        const radius = definition.radius * lengthScale;
        const width = definition.width * widthScale;

        for (let index = 0; index < perPetal; index += 1) {
          const selector = random();
          let u;
          let v;
          let edge;

          if (selector < 0.25) {
            // A bright rim makes the silhouette legible in a cloud of points.
            u = 0.025 + random() * 0.955;
            v = (random() < 0.5 ? -1 : 1) * (0.89 + random() * 0.11);
            edge = 1;
          } else if (selector < 0.32) {
            // Fine veins catch the bloom light.
            u = 0.035 + random() * 0.93;
            v = (random() * 2 - 1) * 0.055;
            edge = 0.62;
          } else {
            u = 0.018 + Math.pow(random(), 0.92) * 0.968;
            v = (random() * 2 - 1) * 0.9;
            edge = 0.08 + random() * 0.16;
          }

          const profile = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.78);
          const ruffle = 1 + Math.sin(u * 17 + petalPhase * 2.4) * 0.1 * u;
          const lateral = v * width * profile * ruffle;
          const reach = radius * (0.055 + 0.945 * u);

          const bloomX = cos * reach + tanX * lateral;
          const bloomY = sin * reach + tanY * lateral;
          const cup = definition.cup * Math.sin(Math.PI * Math.min(1, u * 1.015)) * (0.7 + Math.abs(v) * 0.3);
          const edgeCurl = curl * Math.pow(Math.abs(v), 1.8) * (0.08 + u * 0.23);
          const centerLift = (1 - layerNorm) * 0.3 * Math.pow(u, 1.85);
          const bloomZ = cup + edgeCurl + centerLift + (random() - 0.5) * 0.028;

          // Closed state: the same petal is wrapped vertically around a soft
          // teardrop, like a rose that has not decided to open yet.
          const budY = BUD_BASE + Math.pow(u, 0.92) * BUD_HEIGHT;
          const budProfile = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.66)), 0.72);
          const tipSpread = Math.pow(u, 5.2) * (0.045 + 0.018 * Math.sin(petalPhase * 3.1));
          const budRadius = (0.34 + (1 - layerNorm) * 0.115) * budProfile + tipSpread;
          const budSpan = (TAU / definition.petals) * 0.83;
          const budAngle = angle + v * budSpan + (u - 0.42) * 0.28 * (0.4 + (1 - layerNorm) * 0.6);
          const budX = Math.cos(budAngle) * budRadius;
          const budZ = Math.sin(budAngle) * budRadius;
          const budYJitter = Math.sin(v * 4.2 + petalPhase) * 0.018 * budProfile;

          const seed = random();
          const size = 0.64 + random() * 1.3 + (edge === 1 ? 0.45 : 0);
          const particleDelay = Math.min(0.205, delay + random() * 0.03);

          this.add({
            bloom: [bloomX, bloomY, bloomZ],
            bud: [budX, budY + budYJitter, budZ],
            colorA,
            colorB,
            size,
            seed,
            edge,
            layer: layerNorm,
            delay: particleDelay,
            mix: u,
            type: 0
          });
        }
      }
    });
  }

  addStamens() {
    const random = this.random;
    const gold = this.color('#ffc46b');
    const cream = this.color('#fff7d9');
    const filamentCount = 44;

    for (let filament = 0; filament < filamentCount; filament += 1) {
      const angle = random() * TAU;
      const length = 0.22 + random() * 0.52;
      const lift = 0.15 + random() * 0.35;
      const points = Math.max(12, Math.round(27 * this.quality));
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const phase = random() * TAU;

      for (let index = 0; index < points; index += 1) {
        const t = index / (points - 1);
        const radius = 0.045 + length * t;
        const wobble = Math.sin(t * 8 + phase) * 0.012;
        const bloom = [
          cos * radius + wobble,
          sin * radius * 0.72 + 0.045 + Math.sin(t * Math.PI) * 0.04,
          0.13 + Math.sin(t * Math.PI * 0.82) * lift + random() * 0.012
        ];
        const bud = [cos * 0.025 * t, -0.18 + t * 0.2, 0.015 + sin * 0.012 * t];
        const anther = t > 0.88;
        this.add({
          bloom,
          bud,
          colorA: gold,
          colorB: cream,
          size: anther ? 1.7 + random() * 0.8 : 0.55 + random() * 0.46,
          seed: random(),
          edge: anther ? 1 : 0.55,
          layer: 0.9,
          delay: 0.13,
          mix: t,
          type: 1
        });
      }

      // A tiny constellation around each anther.
      const tipRadius = 0.045 + length;
      const tip = [cos * tipRadius, sin * tipRadius * 0.72 + 0.045, 0.13 + Math.sin(Math.PI * 0.82) * lift];
      for (let spark = 0; spark < 7; spark += 1) {
        this.add({
          bloom: [
            tip[0] + (random() - 0.5) * 0.075,
            tip[1] + (random() - 0.5) * 0.075,
            tip[2] + (random() - 0.5) * 0.075
          ],
          bud: [cos * 0.02, -0.14 + random() * 0.18, 0],
          colorA: cream,
          colorB: [1, 0.92, 0.68],
          size: 1.5 + random() * 0.9,
          seed: random(),
          edge: 1,
          layer: 0.95,
          delay: 0.15,
          mix: 1,
          type: 1
        });
      }
    }
  }

  addCore() {
    const random = this.random;
    const amber = this.color('#ff9b36');
    const ivory = this.color('#ffd77e');
    const count = Math.round(1050 * this.quality);

    for (let index = 0; index < count; index += 1) {
      const angle = random() * TAU;
      const radius = 0.48 * Math.pow(random(), 0.46);
      const dome = Math.sqrt(Math.max(0, 1 - Math.pow(radius / 0.6, 2)));
      const bloom = [
        Math.cos(angle) * radius,
        Math.sin(angle) * radius * 0.8,
        0.08 + dome * 0.18 + random() * 0.07
      ];
      const budRadius = random() * 0.075;
      const bud = [
        Math.cos(angle) * budRadius,
        -0.16 + (random() - 0.5) * 0.38,
        Math.sin(angle) * budRadius
      ];

      this.add({
        bloom,
        bud,
        colorA: amber,
        colorB: ivory,
        size: 0.34 + random() * 0.72,
        seed: random(),
        edge: 0.3 + random() * 0.48,
        layer: 0.85,
        delay: 0.09,
        mix: Math.min(1, radius / 0.55),
        type: 2
      });
    }
  }

  addSepals() {
    const random = this.random;
    const deep = this.color('#1b7d7e');
    const bright = this.color('#9bffe7');
    const count = 5;
    const perLeaf = Math.max(110, Math.round(380 * this.quality));

    for (let leaf = 0; leaf < count; leaf += 1) {
      const angle = (leaf / count) * TAU + 0.18;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const phase = random() * TAU;

      for (let index = 0; index < perLeaf; index += 1) {
        const u = 0.03 + random() * 0.94;
        const v = (random() * 2 - 1) * 0.9;
        const width = 0.32 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.7)), 0.8);
        const radial = 0.08 + u * 1.35;
        const lateral = v * width;
        const bloom = [
          cos * radial - sin * lateral,
          -0.55 - u * 0.58 + Math.sin(u * Math.PI) * 0.12,
          sin * radial + cos * lateral * 0.68 + 0.04
        ];

        const budProfile = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.7)), 0.62);
        const budRadius = 0.3 * budProfile + 0.12 + u * 0.3;
        const budAngle = angle + v * 0.68;
        const bud = [
          Math.cos(budAngle) * budRadius,
          -1.06 + u * 0.4,
          Math.sin(budAngle) * budRadius * 0.9
        ];

        this.add({
          bloom,
          bud,
          colorA: deep,
          colorB: bright,
          size: 0.55 + random() * 0.95,
          seed: random(),
          edge: 0.25 + random() * 0.7,
          layer: 0.15,
          delay: 0.02,
          mix: u,
          type: 3
        });
      }
    }
  }

  addBudSeams() {
    const random = this.random;
    const rose = this.color('#ff7aad');
    const gold = this.color('#ffd68f');
    const seamCount = 10;
    const pointsPerSeam = Math.max(35, Math.round(82 * this.quality));

    for (let seam = 0; seam < seamCount; seam += 1) {
      const baseAngle = (seam / seamCount) * TAU + 0.11;
      const twist = 1.65 + random() * 0.75;
      const wobble = random() * TAU;

      for (let index = 0; index < pointsPerSeam; index += 1) {
        const u = 0.015 + (index / (pointsPerSeam - 1)) * 0.965;
        const y = BUD_BASE + Math.pow(u, 0.92) * BUD_HEIGHT;
        const profile = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.66)), 0.72);
        const radius = (0.42 * profile + Math.pow(u, 5) * 0.035) * (1.01 + 0.015 * Math.sin(wobble + u * 8));
        const angle = baseAngle + u * twist + Math.sin(u * 6.5 + wobble) * 0.035;
        const position = [
          Math.cos(angle) * radius,
          y,
          Math.sin(angle) * radius
        ];

        this.add({
          bloom: position,
          bud: position,
          colorA: rose,
          colorB: gold,
          size: 0.32 + random() * 0.55,
          seed: random(),
          edge: 0.92,
          layer: 0.2,
          delay: 0,
          mix: u,
          type: 4
        });
      }
    }
  }

  build(quality) {
    this.addPetals();
    this.addStamens();
    this.addCore();
    this.addSepals();
    this.addBudSeams();

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('aBud', new THREE.Float32BufferAttribute(this.buds, 3));
    geometry.setAttribute('aColorA', new THREE.Float32BufferAttribute(this.colorA, 3));
    geometry.setAttribute('aColorB', new THREE.Float32BufferAttribute(this.colorB, 3));
    geometry.setAttribute('aSize', new THREE.Float32BufferAttribute(this.sizes, 1));
    geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(this.seeds, 1));
    geometry.setAttribute('aEdge', new THREE.Float32BufferAttribute(this.edges, 1));
    geometry.setAttribute('aLayer', new THREE.Float32BufferAttribute(this.layers, 1));
    geometry.setAttribute('aDelay', new THREE.Float32BufferAttribute(this.delays, 1));
    geometry.setAttribute('aMix', new THREE.Float32BufferAttribute(this.mixes, 1));
    geometry.setAttribute('aType', new THREE.Float32BufferAttribute(this.types, 1));

    // The flower is animated far beyond its rest bounds.
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 5);
    geometry.boundingBox = new THREE.Box3(
      new THREE.Vector3(-3.2, -1.9, -1.2),
      new THREE.Vector3(3.2, 2.6, 1.6)
    );

    return geometry;
  }
}

/* -------------------------------------------------------------------------- */
/*  Shaders                                                                   */
/* -------------------------------------------------------------------------- */

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uOpen;
  uniform float uPulse;
  uniform float uPixelRatio;
  uniform float uSizeScale;
  uniform float uHandActive;
  uniform float uHandEnergy;
  uniform vec2 uViewport;
  uniform vec2 uHandNdc;

  attribute vec3 aBud;
  attribute vec3 aColorA;
  attribute vec3 aColorB;
  attribute float aSize;
  attribute float aSeed;
  attribute float aEdge;
  attribute float aLayer;
  attribute float aDelay;
  attribute float aMix;
  attribute float aType;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlow;
  varying float vType;

  #define PI 3.14159265359
  #define TAU 6.28318530718

  mat2 rotate2d(float a) {
    float s = sin(a);
    float c = cos(a);
    return mat2(c, -s, s, c);
  }

  void main() {
    float open = clamp(uOpen, 0.0, 1.0);

    // Outer petals wake first; the heart of the flower follows.
    float unfurl = smoothstep(aDelay, 1.0, open);
    unfurl = smoothstep(0.0, 1.0, unfurl);

    vec3 bloom = position;
    vec3 bud = aBud;
    vec3 p = mix(bud, bloom, unfurl);

    // A small forward arc keeps the unfurling volumetric instead of linear.
    float arc = sin(unfurl * PI);
    p.z += arc * (0.09 + 0.27 * (1.0 - aLayer)) * (0.55 + aSeed * 0.45);
    p.y += arc * (aSeed - 0.5) * 0.055;

    // The whole bloom breathes, more visibly while it is still a bud.
    float sway = mix(0.032, 0.015, open);
    p.x += sin(uTime * 0.5 + aSeed * TAU + aLayer * 2.2) * sway * (0.35 + aLayer * 0.8);
    p.y += cos(uTime * 0.41 + aSeed * 4.7 + aLayer * 1.7) * sway * 0.7;
    p.z += sin(uTime * 0.63 + aSeed * 3.1) * sway * 0.5;

    // A field of attention around the middle fingertip. It is evaluated in
    // screen space, so it feels tied to the viewer's hand rather than the mesh.
    vec4 clipA = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    vec2 ndc = clipA.xy / max(clipA.w, 0.0001);
    vec2 handSpace = (ndc - uHandNdc) * vec2(uViewport.x / max(uViewport.y, 0.0001), 1.0);
    float handDistance = length(handSpace);
    float handField = exp(-handDistance * handDistance * 8.5) * uHandActive * uHandEnergy;
    float handWave = sin(uTime * 2.1 + handDistance * 10.0 - aSeed * 7.0);
    p.z += handField * (0.08 + aSeed * 0.17) * (0.55 + handWave * 0.45);
    p.xy = rotate2d(handField * 0.055 * handWave) * p.xy;
    p.xy *= 1.0 + handField * 0.024 * handWave;

    vec4 mvPosition = viewMatrix * modelMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float twinkle = 0.74 + 0.26 * sin(uTime * (0.75 + aSeed * 2.2) + aSeed * 43.0);
    float size = aSize * mix(0.78, 1.16, open) * (1.0 + uPulse * 0.3 + handField * 0.4);

    if (aType < 0.5) size *= mix(0.82, 1.42, aEdge);
    if (aType > 0.5 && aType < 1.5) size *= 1.12;
    if (aType > 1.5 && aType < 2.5) size *= 0.74;
    if (aType > 2.5 && aType < 3.5) size *= 0.9;
    if (aType > 3.5) size *= 1.08;

    gl_PointSize = clamp(size * uSizeScale / max(0.8, -mvPosition.z), 1.0, 11.0 * uPixelRatio);
    gl_PointSize *= 0.9 + twinkle * 0.1;

    float mixAmount = smoothstep(0.02, 0.98, aMix) * 0.62 + aEdge * 0.22 + aLayer * 0.12;
    vec3 color = mix(aColorA, aColorB, clamp(mixAmount, 0.0, 1.0));
    color = mix(color, color * 1.42 + vec3(0.03, 0.018, 0.005), open * 0.35);
    color = mix(color, vec3(0.07, 0.36, 0.38), (1.0 - open) * aEdge * 0.15);
    color += vec3(1.0, 0.32, 0.12) * handField * 0.72;
    color += vec3(0.98, 0.7, 0.34) * uPulse * 0.2 * (0.4 + aEdge);
    color *= 0.82 + aEdge * 0.28 + 0.06 * sin(aSeed * 19.0);
    color *= mix(0.56, 1.0, open);

    vColor = color;
    vAlpha = (0.115 + aEdge * 0.47) * mix(0.3, 0.94, open) * twinkle;
    vAlpha *= 1.0 + handField * 0.3;
    vGlow = 0.38 + aEdge * 0.5 + handField * 0.55 + uPulse * 0.22;
    vType = aType;

    // The heart of the bloom would otherwise become an opaque knot of points.
    // Fading the first stretch of every petal lets the golden stamens read.
    if (aType < 0.5 || (aType > 2.5 && aType < 3.5)) {
      vAlpha *= mix(0.18, 1.0, smoothstep(0.015, 0.34, aMix));
    }
    if (aType > 0.5 && aType < 1.5) {
      vAlpha *= mix(0.22, 1.0, open);
      vGlow *= 0.9;
    }
    if (aType > 1.5 && aType < 2.5) {
      vAlpha *= mix(0.015, 0.3, open);
      vGlow *= 0.6;
    }
    if (aType > 2.5 && aType < 3.5) {
      vAlpha *= 1.22;
    }
    if (aType > 3.5) {
      // Delicate spiral seams exist only while the flower is asleep.
      vAlpha *= 1.65 * pow(1.0 - open, 1.7);
      vGlow *= 0.8;
    }
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlow;
  varying float vType;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float distanceToCenter = length(uv);
    if (distanceToCenter > 0.5) discard;

    float soft = smoothstep(0.5, 0.0, distanceToCenter);
    float core = pow(soft, 3.1);
    float halo = pow(soft, 1.35);

    vec3 color = vColor * (0.58 + core * 1.24);
    color += vec3(0.14, 0.045, 0.06) * core;

    float alpha = vAlpha * (halo * 0.34 + core * 0.76);
    alpha *= 0.72 + vGlow * 0.26;

    gl_FragColor = vec4(color, alpha);
  }
`;

/* -------------------------------------------------------------------------- */
/*  Flower                                                                    */
/* -------------------------------------------------------------------------- */

export class Flower {
  constructor({ quality = 1 } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'flower';

    const builder = new FlowerGeometryBuilder(quality);
    this.geometry = builder.build();
    this.particleCount = builder.count;

    this.uniforms = {
      uTime: { value: 0 },
      uOpen: { value: 0.08 },
      uPulse: { value: 0 },
      uPixelRatio: { value: 1 },
      uSizeScale: { value: 34 },
      uViewport: { value: new THREE.Vector2(1, 1) },
      uHandNdc: { value: new THREE.Vector2(0.15, 0.1) },
      uHandActive: { value: 0 },
      uHandEnergy: { value: 0 }
    };

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      toneMapped: false
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.group.add(this.points);

    this.glowTexture = softTexture();
    this.auras = [];
    this.createAuras();
    this.createMotes(quality);
    this.createStem(quality);
  }

  createStem(quality) {
    const random = mulberry32(0x71c0ffee);
    const positions = [];
    const colors = [];
    const deep = new THREE.Color('#0a3f4a');
    const mid = new THREE.Color('#208d81');
    const bright = new THREE.Color('#8ef5cf');
    const gold = new THREE.Color('#ffcf83');

    const push = (position, color) => {
      positions.push(position[0], position[1], position[2]);
      colors.push(color.r, color.g, color.b);
    };

    // The stem is a bundle of faint fibres instead of a solid cylinder.
    const strandCount = 12;
    const perStrand = Math.max(48, Math.round(78 * quality));
    for (let strand = 0; strand < strandCount; strand += 1) {
      const phase = random() * TAU;
      const offset = 0.01 + random() * 0.015;
      for (let index = 0; index < perStrand; index += 1) {
        const t = index / (perStrand - 1);
        const y = -0.9 - t * 2.0;
        const centerX = Math.sin(t * 2.5 + 0.3) * 0.1 - t * 0.055;
        const centerZ = Math.cos(t * 2.1) * 0.035;
        const angle = phase + t * 2.6;
        const x = centerX + Math.cos(angle) * offset;
        const z = centerZ + Math.sin(angle) * offset;
        const color = deep.clone().lerp(mid, 0.35 + t * 0.55);
        if (random() > 0.965) color.lerp(gold, 0.5);
        push([x, y, z], color);
      }
    }

    // Two leaf fans make the silhouette instantly read as a cut flower.
    const leaves = [
      { baseY: -1.42, side: -1, direction: [-0.92, 0.22], length: 0.9, width: 0.22, tilt: 0.1 },
      { baseY: -1.86, side: 1, direction: [0.84, 0.3], length: 0.78, width: 0.19, tilt: -0.08 }
    ];

    leaves.forEach((leaf) => {
      const length = Math.hypot(leaf.direction[0], leaf.direction[1]);
      const dx = leaf.direction[0] / length;
      const dy = leaf.direction[1] / length;
      const tx = -dy;
      const ty = dx;
      const leafPoints = Math.max(160, Math.round(600 * quality));

      for (let index = 0; index < leafPoints; index += 1) {
        const u = 0.015 + Math.pow(random(), 0.82) * 0.97;
        let v = (random() * 2 - 1) * 0.94;
        let edge = random() * 0.2;

        if (index < leafPoints * 0.18) {
          v = (random() < 0.5 ? -1 : 1) * (0.92 + random() * 0.08);
          edge = 1;
        } else if (index < leafPoints * 0.25) {
          v *= 0.04;
          edge = 0.7;
        }

        const profile = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.68)), 0.82);
        const lateral = v * leaf.width * profile;
        const x = leaf.side * 0.035 + dx * u * leaf.length + tx * lateral;
        const y = leaf.baseY + dy * u * leaf.length + ty * lateral + Math.sin(u * Math.PI) * leaf.tilt;
        const z = 0.04 + Math.sin(u * Math.PI) * 0.06 + (random() - 0.5) * 0.012;
        const color = deep.clone().lerp(mid, 0.4 + u * 0.4);
        color.lerp(bright, edge * 0.72 + u * 0.15);
        push([x, y, z], color);
      }
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.046,
      map: this.glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      sizeAttenuation: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      toneMapped: false
    });

    this.stem = new THREE.Points(geometry, material);
    this.stem.frustumCulled = false;
    this.stem.renderOrder = 1;
    this.group.add(this.stem);
  }

  createAuras() {
    const auraDefinitions = [
      { color: 0xff5c99, opacity: 0.028, scale: 3.9, z: -0.9 },
      { color: 0x5fe6ff, opacity: 0.017, scale: 2.5, z: -0.7 },
      { color: 0xffd292, opacity: 0.026, scale: 1.2, z: 0.05 }
    ];

    auraDefinitions.forEach((definition, index) => {
      const material = new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: definition.color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        toneMapped: false
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.set(0, 0.08, definition.z);
      sprite.scale.setScalar(definition.scale);
      sprite.renderOrder = -10 + index;
      sprite.userData.baseOpacity = definition.opacity;
      sprite.userData.baseScale = definition.scale;
      this.group.add(sprite);
      this.auras.push(sprite);
    });
  }

  createMotes(quality) {
    this.moteGroups = [];
    const random = mulberry32(0x0831ab);
    const palettes = [
      { color: 0xffbdd5, count: Math.round(560 * quality), size: 0.045, opacity: 0.44, radius: [2.2, 5.2] },
      { color: 0x8feaff, count: Math.round(230 * quality), size: 0.055, opacity: 0.3, radius: [2.8, 6.0] }
    ];

    palettes.forEach((palette, index) => {
      const positions = new Float32Array(palette.count * 3);
      for (let i = 0; i < palette.count; i += 1) {
        const angle = random() * TAU;
        const radius = palette.radius[0] + Math.pow(random(), 0.6) * (palette.radius[1] - palette.radius[0]);
        positions[i * 3] = Math.cos(angle) * radius;
        positions[i * 3 + 1] = (random() - 0.5) * 4.8;
        positions[i * 3 + 2] = Math.sin(angle) * radius * 0.45 + (random() - 0.5) * 1.3;
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

      const material = new THREE.PointsMaterial({
        color: palette.color,
        size: palette.size,
        map: this.glowTexture,
        transparent: true,
        opacity: 0,
        sizeAttenuation: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      });

      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      points.renderOrder = 0;
      points.userData = {
        baseOpacity: palette.opacity,
        speed: 0.018 + index * 0.011,
        direction: index % 2 === 0 ? 1 : -1
      };
      this.group.add(points);
      this.moteGroups.push(points);
    });
  }

  setViewport(width, height, pixelRatio) {
    this.uniforms.uViewport.value.set(width, height);
    this.uniforms.uPixelRatio.value = pixelRatio;
    // gl_PointSize is measured in device pixels.
    this.uniforms.uSizeScale.value = height * pixelRatio * 0.038;
  }

  update({ time, open, pulse, handNdc, handActive, handEnergy, viewport, pixelRatio }) {
    this.uniforms.uTime.value = time;
    this.uniforms.uOpen.value = open;
    this.uniforms.uPulse.value = pulse;
    this.uniforms.uHandActive.value = handActive;
    this.uniforms.uHandEnergy.value = handEnergy;
    this.uniforms.uHandNdc.value.copy(handNdc);

    if (viewport) {
      this.uniforms.uViewport.value.copy(viewport);
    }
    if (pixelRatio) {
      this.uniforms.uPixelRatio.value = pixelRatio;
    }

    const bloomAmount = THREE.MathUtils.smoothstep(open, 0.04, 0.98);
    this.auras.forEach((sprite, index) => {
      const baseOpacity = sprite.userData.baseOpacity;
      const baseScale = sprite.userData.baseScale;
      const pulseScale = 1 + pulse * 0.08 + Math.sin(time * 0.55 + index * 1.8) * 0.018;
      sprite.material.opacity = baseOpacity * (0.18 + bloomAmount * 0.82);
      sprite.scale.setScalar(baseScale * (0.82 + bloomAmount * 0.2) * pulseScale);
    });

    this.moteGroups.forEach((points, index) => {
      points.rotation.y += 0.0015 * points.userData.speed * 60 * points.userData.direction;
      points.rotation.z = Math.sin(time * 0.08 + index) * 0.04;
      points.material.opacity = points.userData.baseOpacity * (0.34 + bloomAmount * 0.66);
      points.position.y = Math.sin(time * 0.23 + index * 2.1) * 0.08;
    });
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.glowTexture.dispose();
    this.auras.forEach((sprite) => sprite.material.dispose());
    this.moteGroups.forEach((points) => {
      points.geometry.dispose();
      points.material.dispose();
    });
    if (this.stem) {
      this.stem.geometry.dispose();
      this.stem.material.dispose();
    }
  }
}
