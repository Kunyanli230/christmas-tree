import * as THREE from 'three';
import { burstFrom, easeIO, makeOrnaments } from './tree-ornaments.js';
import { GLOW_LAYER, makeSelectiveBloom, makeStudioEnvironment, supportsHDR } from './tree-lighting.js';

const TAU = Math.PI * 2;
const TREE_BASE = -8.75;
const TREE_HEIGHT = 18.9;
const CROWN_RADIUS = 8.92;
const ORBIT_Y = 0.85;
const palettes = {
  pine: [0x0b3925, 0x1c5c3b, 0x2f8056, 0x48966c, 0x77b190],
  scatter: [0x8bb997, 0x438762, 0x65ad77, 0xf2ca7b, 0xe7ac63, 0xbb5940],
};

function createRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Rear photo slots keep their original radius even when the crown is reshaped.
function photoAnchorRadius(height, angle) {
  const tier = (height * 8.15 + 0.12 + 0.10 * Math.sin(angle * 3 + height * 14)) % 1;
  const branch = 0.86 + 0.14 * (1 - tier) ** 0.65;
  const edge = 0.965 + 0.038 * Math.sin(angle * 5 + height * 14)
    + 0.018 * Math.sin(angle * 13 - height * 31);
  return (0.055 + 6.96 * (1 - height) ** 0.92) * branch * edge;
}

function crownRadius(height, angle) {
  const tier = (height * 7 + 0.12 + 0.085 * Math.sin(3 * angle + height * 22)) % 1;
  const skirt = 0.79 + 0.25 * (1 - tier) ** 0.78;
  const scallop = 0.99 + 0.056 * Math.sin(5 * angle + height * 18)
    + 0.024 * Math.sin(11 * angle - height * 31);
  const roundedFoot = 0.81 + 0.19 * THREE.MathUtils.smoothstep(height, 0, 0.17);
  return (0.070 + CROWN_RADIUS * (1 - height) ** 0.82) * skirt * scallop * roundedFoot;
}

const SWIRL_SHADER_HELPERS = `
  float easeIO(float x) {
    return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) * 0.5;
  }

  vec3 swirlPoint(vec3 home, vec3 burst, float mixVal, float orbitAng, float heightNorm) {
    if (mixVal <= 0.0001) return home;
    float d = 0.55 * (1.0 - heightNorm);
    float p = easeIO(clamp(mixVal * 1.55 - d, 0.0, 1.0));
    float rr = max(0.5, length(burst.xz));
    float w = orbitAng * clamp(14.0 / rr, 0.55, 1.7);
    float co = cos(w);
    float so = sin(w);
    vec3 rotBurst = vec3(burst.x * co + burst.z * so, burst.y, -burst.x * so + burst.z * co);
    vec3 mixed = mix(home, rotBurst, p);
    float sw = sin(3.14159265 * p);
    float ang = sw * 1.1;
    float c = cos(ang);
    float sn = sin(ang);
    return vec3(mixed.x * c + mixed.z * sn, mixed.y + sw * 0.85, -mixed.x * sn + mixed.z * c);
  }
`;

function makeCloud(random, compact, cardBounds) {
  const position = [];
  const scatterPosition = [];
  const colors = [];
  const scatterColors = [];
  const sizes = [];
  const phases = [];
  const heightNorms = [];
  const color = new THREE.Color();
  const point = new THREE.Vector3();

  function pick(palette) {
    return palette[Math.floor(random() * palette.length)];
  }

  const foliageCount = compact ? 11800 : 19100;
  let idx = 0;
  for (let i = 0; i < foliageCount; i += 1) {
    const height = random() ** 1.56;
    const angle = random() * TAU;
    const radial = 0.26 + random() ** 0.52 * 0.73;
    const radius = crownRadius(height, angle) * radial;
    const branchSag = 0.37 * (1 - height) ** 1.75 * radial ** 2;
    const y = TREE_BASE + height * TREE_HEIGHT - branchSag + (random() - 0.5) * 0.20 * (1 - height);
    point.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    if (cardBounds.some(box => box.containsPoint(point))) continue;

    position.push(point.x, point.y, point.z);
    const b = burstFrom(idx, 1.0);
    scatterPosition.push(b.x, b.y, b.z);
    color.setHex(pick(palettes.pine)).toArray(colors, colors.length);
    color.setHex(pick(palettes.scatter)).toArray(scatterColors, scatterColors.length);
    sizes.push(1.23 + random() * 1.06);
    phases.push(random());
    heightNorms.push(THREE.MathUtils.clamp((point.y - TREE_BASE) / TREE_HEIGHT, 0, 1));
    idx += 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('scatterPosition', new THREE.Float32BufferAttribute(scatterPosition, 3));
  geometry.setAttribute('treeColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('scatterColor', new THREE.Float32BufferAttribute(scatterColors, 3));
  geometry.setAttribute('pointSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('heightNorm', new THREE.Float32BufferAttribute(heightNorms, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMix: { value: 0 },
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uSpread: { value: 1 },
      uOrbitAng: { value: 0 },
      uDim: { value: 0 },
      uFovScale: { value: 1 },
    },
    vertexShader: `
      attribute vec3 scatterPosition;
      attribute vec3 treeColor;
      attribute vec3 scatterColor;
      attribute float pointSize;
      attribute float phase;
      attribute float heightNorm;
      uniform float uMix;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSpread;
      uniform float uOrbitAng;
      uniform float uDim;
      uniform float uFovScale;
      varying vec3 vColor;
      varying float vLight;

      ${SWIRL_SHADER_HELPERS}

      void main() {
        float mixAmount = easeIO(clamp(uMix, 0.0, 1.0));
        vec3 outPosition = scatterPosition * vec3(uSpread, 1.0, uSpread);
        vec3 point = swirlPoint(position, outPosition, uMix, uOrbitAng, heightNorm);
        point += vec3(sin(uTime * 0.62 + phase * 31.4), cos(uTime * 0.8 + phase * 39.0), 0.0)
          * (0.12 + 0.78 * sin(mixAmount * 3.14159)) * mixAmount;
        vec4 view = modelViewMatrix * vec4(point, 1.0);
        gl_Position = projectionMatrix * view;
        float twinkle = 0.66 + 0.34 * sin(uTime * (1.25 + phase * 2.5) + phase * 100.0);
        float rr = length(outPosition.xz);
        float rimShrink = 1.0 - 0.32 * clamp((rr - 14.0) / 12.0, 0.0, 1.0) * mixAmount;
        float scale = mix(1.0, 0.90, mixAmount) * rimShrink * uFovScale;
        gl_PointSize = pointSize * uPixelRatio * scale * clamp(95.0 / -view.z, 0.89, 1.15);
        float starLight = pow(smoothstep(-8.3, 10.5, position.y), 2.0)
          * (1.0 - 0.40 * smoothstep(0.2, 6.0, length(position.xz)));
        float tipLight = 1.0 - 0.59 * smoothstep(5.2, 10.15, position.y);
        vec3 litPine = treeColor * (1.0 + starLight * 0.48) + vec3(0.115, 0.067, 0.019) * starLight;
        vColor = mix(litPine, scatterColor, mixAmount) * (1.0 - uDim * 0.65);
        vLight = (0.59 + twinkle * 0.22) * mix(tipLight + 0.12 * starLight, 0.56, mixAmount) * (1.0 - uDim * 0.62);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vLight;

      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vColor, vLight * (1.0 - smoothstep(0.14, 0.48, d)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

function createLightsShaderMaterial({ isGarland = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: 1 },
      uFade: { value: 1 },
      uTime: { value: 0 },
      uMix: { value: 0 },
      uOrbitAng: { value: 0 },
      uDim: { value: 0 },
      uFovScale: { value: 1 },
    },
    vertexShader: `
      attribute vec3 scatterPosition;
      attribute vec3 beadColor;
      attribute float beadSize;
      attribute float intensity;
      attribute float heightNorm;
      attribute float phase;
      uniform float uPixelRatio;
      uniform float uTime;
      uniform float uMix;
      uniform float uOrbitAng;
      uniform float uDim;
      uniform float uFovScale;
      varying vec3 vColor;

      ${SWIRL_SHADER_HELPERS}

      void main() {
        vec3 point = swirlPoint(position, scatterPosition, uMix, uOrbitAng, heightNorm);
        vec4 worldPos = modelMatrix * vec4(point, 1.0);
        vec4 view = viewMatrix * worldPos;
        vec3 outward = normalize(mat3(modelMatrix) * vec3(point.x, 0.0, point.z) + vec3(0.0, 0.001, 0.0));
        vec3 toCamera = normalize(cameraPosition - worldPos.xyz);
        float facing = mix(0.5 + 0.5 * dot(outward, toCamera), 1.0, smoothstep(0.15, 0.85, uMix));
        float shimmer = ${isGarland
          ? '0.94 + 0.06 * sin(uTime * 1.45 + position.y * 5.5 + position.z)'
          : 'mix(0.94 + 0.06 * sin(uTime * 1.45 + position.y * 5.5 + position.z), 0.35 + 1.15 * pow(0.5 + 0.5 * sin(uTime * (1.2 + phase * 1.4) + phase * 6.283), 2.5), smoothstep(0.05, 0.75, uMix))'};
        float starLight = pow(smoothstep(-8.3, 10.5, position.y), 2.0);
        vColor = beadColor * intensity * shimmer * mix(0.31, 1.07, facing) * (1.0 + 0.21 * starLight) * (1.0 - uDim * 0.68);
        gl_PointSize = beadSize * uPixelRatio * uFovScale * clamp(95.0 / -view.z, 0.91, 1.15);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform float uFade;
      varying vec3 vColor;

      void main() {
        float distance = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vColor, uFade * (1.0 - smoothstep(0.18, 0.49, distance)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

function makeBranchLights(random, compact, cardBounds) {
  const positions = [];
  const scatterPositions = [];
  const colors = [];
  const sizes = [];
  const intensities = [];
  const heightNorms = [];
  const phases = [];
  const count = compact ? 1520 : 2660;
  const pale = new THREE.Color(0xffe9b0);
  const amber = new THREE.Color(0xe2a040);
  const pearl = new THREE.Color(0xe1f4cf);
  const color = new THREE.Color();
  const point = new THREE.Vector3();

  let idx = 0;
  for (let i = 0; i < count; i += 1) {
    const level = random() ** 1.36 * 0.985;
    const angle = random() * TAU;
    const onBranch = random() < 0.64;
    const radial = onBranch ? 0.77 + random() * 0.25 : 0.35 + random() * 0.43;
    const radius = crownRadius(level, angle) * radial;
    const y = TREE_BASE + level * TREE_HEIGHT - 0.35 * (1 - level) ** 2 * radial;
    point.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    if (cardBounds.some(box => box.containsPoint(point))) continue;

    positions.push(point.x, point.y, point.z);
    const b = burstFrom(idx + 15000, 1.0);
    scatterPositions.push(b.x, b.y, b.z);
    color.copy(pale).lerp(random() < 0.41 ? amber : pearl, random()).toArray(colors, colors.length);
    sizes.push(1.10 + random() * 1.26);
    intensities.push(random() < 0.12 ? 1.20 + random() * 0.60 : 0.49 + random() * 0.56);
    heightNorms.push(THREE.MathUtils.clamp((point.y - TREE_BASE) / TREE_HEIGHT, 0, 1));
    phases.push(random());
    idx += 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('scatterPosition', new THREE.Float32BufferAttribute(scatterPositions, 3));
  geometry.setAttribute('beadColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('beadSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('intensity', new THREE.Float32BufferAttribute(intensities, 1));
  geometry.setAttribute('heightNorm', new THREE.Float32BufferAttribute(heightNorms, 1));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));

  const material = createLightsShaderMaterial({ isGarland: false });
  const lights = new THREE.Points(geometry, material);
  lights.frustumCulled = false;
  lights.layers.enable(GLOW_LAYER);
  return lights;
}

function makeGarlands() {
  const positions = [];
  const scatterPositions = [];
  const colors = [];
  const sizes = [];
  const intensities = [];
  const heightNorms = [];
  const phases = [];
  const gold = new THREE.Color(0xffd18a);

  let idx = 0;
  for (let band = 0; band < 6; band += 1) {
    const count = 210 - band * 20;
    for (let index = 0; index < count; index += 1) {
      const progress = index / count;
      const angle = progress * TAU + band * 0.48;
      const height = 0.064 + band * 0.136 + progress * 0.037 + 0.005 * Math.sin(angle * 2);
      const foot = 0.81 + 0.19 * THREE.MathUtils.smoothstep(height, 0, 0.17);
      const radius = (0.070 + CROWN_RADIUS * (1 - height) ** 0.82) * foot * 1.07 + 0.08;
      const y = TREE_BASE + height * TREE_HEIGHT;
      positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      const b = burstFrom(idx + 12000, 0.92);
      scatterPositions.push(b.x, b.y, b.z);
      gold.toArray(colors, colors.length);
      sizes.push(1.17 + 0.21 * (0.5 + 0.5 * Math.sin(index * 2.37)));
      intensities.push(0.31 + 0.13 * (0.5 + 0.5 * Math.sin(angle * 3 + band)));
      heightNorms.push(THREE.MathUtils.clamp(height, 0, 1));
      phases.push((idx % 20) / 20);
      idx += 1;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('scatterPosition', new THREE.Float32BufferAttribute(scatterPositions, 3));
  geometry.setAttribute('beadColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('beadSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('intensity', new THREE.Float32BufferAttribute(intensities, 1));
  geometry.setAttribute('heightNorm', new THREE.Float32BufferAttribute(heightNorms, 1));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));

  const material = createLightsShaderMaterial({ isGarland: true });
  const mesh = new THREE.Points(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

function makeGlow(hue) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, `rgba(${hue},.94)`);
  gradient.addColorStop(0.26, `rgba(${hue},.76)`);
  gradient.addColorStop(0.56, `rgba(${hue},.16)`);
  gradient.addColorStop(1, `rgba(${hue},0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function makeGround() {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(4.60, 0.050, 10, 240),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xf4a228).multiplyScalar(1.95),
      transparent: true,
      opacity: 0.97,
    }),
  );
  ring.rotation.x = -Math.PI / 2 + 0.16;
  ring.position.y = TREE_BASE - 0.90;
  ring.layers.enable(GLOW_LAYER);
  return ring;
}

function makeAtmosphere(random, map) {
  const sky = new THREE.Group();
  [0.59, 0.83, 1.11].forEach((size, group) => {
    const positions = [];
    for (let i = 0; i < [126, 74, 23][group]; i += 1) {
      positions.push((random() - 0.5) * 70, (random() - 0.5) * 44, -14 - random() * 20);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    sky.add(new THREE.Points(geometry, new THREE.PointsMaterial({
      map, size, transparent: true, opacity: 0.56, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
  });
  return sky;
}

function makeSnow(random, map) {
  const count = 320;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (random() - 0.5) * 48;
    positions[i * 3 + 1] = (random() - 0.5) * 32 + 1;
    positions[i * 3 + 2] = (random() - 0.5) * 32;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map,
    color: 0xf4f0e8,
    size: 0.36,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const snow = new THREE.Points(geometry, material);
  snow.frustumCulled = false;
  return snow;
}

function lightTree(scene) {
  scene.add(new THREE.HemisphereLight(0xe4eee5, 0x06140e, 0.11));
  const key = new THREE.DirectionalLight(0xffedd8, 1.75);
  key.position.set(-6, 9, 7);
  const rim = new THREE.DirectionalLight(0xa8dfe4, 0.30);
  rim.position.set(7, 3.5, -7);
  for (const light of [key, rim]) {
    light.layers.enable(GLOW_LAYER);
    scene.add(light);
  }
}

export function createTree(container, onAvailabilityChange) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  } catch {
    onAvailabilityChange(false);
    return {
      setPhotos() {},
      updatePhoto() {},
      setState() {},
      getState: () => 0,
      selectPhoto() {},
      getSelected: () => -1,
      setPointer() {},
      drag() {},
      endDrag() {},
      zoom() {},
      hitPhoto: () => -1,
      nearestProjectedPhoto: () => -1,
      setHandRotation() {},
      markStarted() {},
      prepareOpening() {},
      setAutoMode() {},
      triggerCue() {},
    };
  }
  container.append(renderer.domElement);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;

  const scene = new THREE.Scene();
  const focusScene = new THREE.Scene();
  focusScene.add(new THREE.AmbientLight(0xffffff, 1.45));
  const focusDir = new THREE.DirectionalLight(0xfff1dc, 0.9);
  focusDir.position.set(3, 6, 8);
  focusScene.add(focusDir);

  const camera = new THREE.PerspectiveCamera(14.44, 1.6, 0.1, 320);
  camera.position.set(0, 3.5, 95);
  camera.lookAt(0, ORBIT_Y, 0);
  camera.updateMatrixWorld();

  const tree = new THREE.Group();
  const random = createRandom(120525);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const compact = window.matchMedia('(max-width: 850px)').matches;
  const supportsInstancing = renderer.capabilities.isWebGL2 || renderer.extensions.has('ANGLE_instanced_arrays');
  const ornaments = makeOrnaments(createRandom(51423), {
    crownRadius, photoAnchorRadius, baseY: TREE_BASE, height: TREE_HEIGHT, supportsInstancing,
  });
  const cloud = makeCloud(random, compact, ornaments.cardBounds);
  const branchLights = makeBranchLights(createRandom(91423), compact, ornaments.cardBounds);
  const garlands = makeGarlands();
  const ground = makeGround();
  const atmosphere = makeAtmosphere(createRandom(87717), makeGlow('165,176,144'));
  const snow = makeSnow(createRandom(33117), makeGlow('255,248,236'));
  const starLight = new THREE.SpotLight(0xffca80, 5.5, TREE_HEIGHT + 3, 0.68, 0.96, 2);
  starLight.position.copy(ornaments.star.position);
  starLight.target.position.y = TREE_BASE;
  starLight.layers.enable(GLOW_LAYER);
  tree.add(cloud, branchLights, garlands, ornaments.group, starLight, starLight.target);
  scene.add(tree, ground, atmosphere, snow);
  lightTree(scene);

  const hdr = supportsHDR(renderer);
  const bloom = hdr ? makeSelectiveBloom(renderer, scene, camera, ornaments.occluders) : null;

  let environmentMap;
  function updateReflections() {
    if (!hdr) return;
    environmentMap?.dispose();
    environmentMap = makeStudioEnvironment(renderer);
    scene.environment = environmentMap.texture;
  }
  updateReflections();

  // State & interactive dynamics
  let stateTarget = 0;
  let stateMix = 0;
  let stateSpan = 2.4;
  let selected = -1;
  let hovered = -1;
  let autoRot = 0;
  let dragRot = 0;
  let dragVel = 0;
  let handRot = 0;
  let handRotTarget = 0;
  let tilt = 0;
  let pxT = 0;
  let pyT = 0;
  let px = 0;
  let py = 0;
  let zoomT = 0;
  let zoomCur = 0;
  let dim = 0;
  let focS = 0;
  let pulse = 0;
  let camKick = 0;
  let autoDolly = 0;
  let autoDollyS = 0;
  let camSide = 1;
  let orbitAng = 0;
  let fovCur = 14.44;
  let startedAt = null;
  let autoMode = false;
  let clock = 0;
  let previous = performance.now();
  let renderId;
  let unavailable = false;
  let prevRotY = 0;
  const washColor = new THREE.Color(0x001711);

  const STAGGER = 0.55;
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const pv = new THREE.Vector3();
  const focusW = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const worldHomePos = new THREE.Vector3();
  const worldHomeQuat = new THREE.Quaternion();
  const lookMatrix = new THREE.Matrix4();
  const targetLookQuat = new THREE.Quaternion();
  const treeLookQuat = new THREE.Quaternion();
  const treeDummy = new THREE.Object3D();
  const focusTintEuler = new THREE.Euler();
  const focusTintQuat = new THREE.Quaternion();
  const localVec = new THREE.Vector3();
  const treeWorldQuat = new THREE.Quaternion();
  const invTreeWorldQuat = new THREE.Quaternion();

  function resize() {
    const { clientWidth: width, clientHeight: height } = renderer.domElement;
    if (!width || !height || unavailable) return;
    const pixelRatio = Math.min(devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    cloud.material.uniforms.uPixelRatio.value = pixelRatio;
    branchLights.material.uniforms.uPixelRatio.value = pixelRatio;
    garlands.material.uniforms.uPixelRatio.value = pixelRatio;
    bloom?.setSize(renderer.domElement.width, renderer.domElement.height);
    const visibleAspect = width / height;
    const viewWidth = 2 * 95 * visibleAspect / camera.projectionMatrix.elements[5];
    cloud.material.uniforms.uSpread.value = THREE.MathUtils.clamp(viewWidth / 38, 0.65, 1.12);
  }

  function updateCardPositions(dt, t, em) {
    const cO2 = Math.cos(orbitAng);
    const sO2 = Math.sin(orbitAng);
    const rv = (tree.rotation.y - prevRotY) / Math.max(dt, 0.001);
    prevRotY = tree.rotation.y;

    tree.updateMatrixWorld(true);
    tree.getWorldQuaternion(treeWorldQuat);
    invTreeWorldQuat.copy(treeWorldQuat).invert();
    camera.getWorldDirection(camDir);
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);

    const wide = window.innerWidth > 720;
    const focusDist = 24;
    const halfH = Math.tan(THREE.MathUtils.degToRad(fovCur) * 0.5) * focusDist;
    const halfW = halfH * camera.aspect;
    const targetCardH = halfH * (wide ? 0.86 : 0.76);

    focusW
      .copy(camera.position)
      .addScaledVector(camDir, focusDist)
      .addScaledVector(camUp, wide ? halfH * 0.04 : halfH * 0.25)
      .addScaledVector(camRight, wide ? -halfW * 0.55 : 0);

    ornaments.cards.forEach((card, i) => {
      const ud = card.userData;
      const d = STAGGER * (1 - ud.heightNorm);
      const mp = easeIO(THREE.MathUtils.clamp(stateMix * (1 + STAGGER) - d, 0, 1));
      const away = ud.burstPos;
      const ax = away.x * cO2 + away.z * sO2;
      const az = -away.x * sO2 + away.z * cO2;
      const x = THREE.MathUtils.lerp(ud.homePos.x, ax, mp);
      const y = THREE.MathUtils.lerp(ud.homePos.y, away.y, mp);
      const z = THREE.MathUtils.lerp(ud.homePos.z, az, mp);
      const sw = Math.sin(Math.PI * mp);
      const ang = sw * 0.72;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      pv.set(x * c + z * sn, y + sw * 0.9, -x * sn + z * c);

      // Sway physics in orbit
      const tgtSw = THREE.MathUtils.clamp(-rv * 0.14, -0.35, 0.35);
      ud.swV += ((tgtSw - ud.sw) * 38 - ud.swV * 4.5) * dt;
      ud.sw += ud.swV * dt;

      // Tree-local orientation facing camera when unfolded
      localVec.copy(pv).applyMatrix4(tree.matrixWorld);
      lookMatrix.lookAt(camera.position, localVec, camUp);
      targetLookQuat.setFromRotationMatrix(lookMatrix);
      targetLookQuat.premultiply(invTreeWorldQuat);

      treeDummy.quaternion.copy(targetLookQuat);
      const orbitTilt = (ud.tilt + Math.sin(t * 0.72 + i * 1.7) * 0.015 + ud.sw) * mp;
      treeDummy.rotateZ(orbitTilt);
      treeLookQuat.copy(ud.homeQuat).slerp(treeDummy.quaternion, mp);

      const isSel = selected === i;
      const hide = selected >= 0 && !isSel;
      ud.fw = THREE.MathUtils.lerp(ud.fw, isSel ? 1 : 0, 1 - Math.pow(0.0025, dt));
      if (!isSel && ud.fw < 0.002) ud.fw = 0;

      const hoverBoost = hovered === i ? 1.08 : 1;
      const baseScale = THREE.MathUtils.lerp(1, ud.orbitScale, mp) * hoverBoost;
      const focusScale = targetCardH / ud.homeHeight;

      if (ud.fw > 0.002) {
        if (!ud.inFocus) {
          ud.inFocus = true;
          ornaments.frames.remove(card);
          focusScene.add(card);
        }
        worldHomePos.copy(pv).applyMatrix4(tree.matrixWorld);
        worldHomeQuat.copy(treeLookQuat).premultiply(treeWorldQuat);

        const fwEase = easeIO(ud.fw);
        card.position.copy(worldHomePos).lerp(focusW, fwEase);

        lookMatrix.lookAt(camera.position, card.position, camUp);
        targetLookQuat.setFromRotationMatrix(lookMatrix);
        focusTintEuler.set(py * 0.10 * ud.fw, px * 0.14 * ud.fw, 0);
        focusTintQuat.setFromEuler(focusTintEuler);
        targetLookQuat.multiply(focusTintQuat);

        card.quaternion.copy(worldHomeQuat).slerp(targetLookQuat, fwEase);
        ud.s = THREE.MathUtils.lerp(ud.s, THREE.MathUtils.lerp(baseScale, focusScale, fwEase), 1 - Math.pow(0.003, dt));
        card.scale.setScalar(Math.max(ud.s, 0.001));
        ud.f = THREE.MathUtils.lerp(ud.f, 1, 1 - Math.pow(0.01, dt));
        ud.vis = THREE.MathUtils.lerp(ud.vis, 1, 1 - Math.pow(0.01, dt));
      } else {
        if (ud.inFocus) {
          ud.inFocus = false;
          focusScene.remove(card);
          ornaments.frames.add(card);
        }
        card.position.copy(pv);
        card.quaternion.copy(treeLookQuat);
        const tgtS = hide ? Math.max(0.001, baseScale * 0.65) : baseScale;
        ud.s = THREE.MathUtils.lerp(ud.s, tgtS, 1 - Math.pow(hide ? 0.0015 : 0.005, dt));
        card.scale.setScalar(Math.max(ud.s, 0.001));
        ud.f = THREE.MathUtils.lerp(ud.f, hide ? 0.25 : 1, 1 - Math.pow(0.01, dt));
        ud.vis = THREE.MathUtils.lerp(ud.vis, hide ? 0.22 : 1, 1 - Math.pow(0.01, dt));
      }

      card.visible = ud.s > 0.02 && ud.vis > 0.02;
      ud.faceMat.color.setScalar(ud.f);
      ud.faceMat.opacity = ud.vis;
      ud.sideMat.color.copy(ud.sideBaseColor).multiplyScalar(ud.f);
      ud.sideMat.opacity = ud.vis;
    });
  }

  function render(now) {
    const dt = Math.min((now - previous) / 1000, 0.05);
    previous = now;
    const motion = !reduced.matches;
    if (motion) clock += dt;
    const t = clock;

    const step = dt / Math.max(stateSpan, 0.2);
    if (motion) {
      stateMix += THREE.MathUtils.clamp(stateTarget - stateMix, -step, step);
    } else {
      stateMix = stateTarget;
    }
    const em = easeIO(THREE.MathUtils.clamp(stateMix, 0, 1));

    // Focus & dim smoothing
    if (selected >= 0) camSide = selected % 2 ? -1 : 1;
    focS = THREE.MathUtils.lerp(focS, selected >= 0 ? 1 : 0, 1 - Math.pow(0.08, dt));
    dim = THREE.MathUtils.lerp(dim, selected >= 0 ? 1 : 0, 1 - Math.pow(0.004, dt));

    // Camera choreography: keeps the exact original tree composition at rest,
    // sweeps overhead into the 3D galaxy orbit when unfolded, and frames the selected card.
    const introK = startedAt == null ? 0 : THREE.MathUtils.clamp((t - startedAt) / 3.8, 0, 1);
    const dollyI = startedAt == null ? 0 : 1 - Math.pow(1 - introK, 3);
    px = THREE.MathUtils.lerp(px, pxT, 1 - Math.pow(0.03, dt));
    py = THREE.MathUtils.lerp(py, pyT, 1 - Math.pow(0.03, dt));
    zoomCur = THREE.MathUtils.lerp(zoomCur, zoomT, 1 - Math.pow(0.015, dt));
    camKick *= Math.pow(0.04, dt);
    autoDollyS = THREE.MathUtils.lerp(autoDollyS, autoDolly, 1 - Math.pow(0.25, dt));
    pulse = THREE.MathUtils.lerp(pulse, 0, 1 - Math.pow(0.15, dt));

    const sweep = Math.sin(Math.PI * THREE.MathUtils.clamp(stateMix, 0, 1));
    const calm = (1 - em * 0.55) * (1 - focS * 0.78);
    const aspectFit = camera.aspect < 1.1 ? (1.1 - camera.aspect) * 32 : 0;

    const targetFov = THREE.MathUtils.lerp(14.44, 26.5, em) - camKick * 1.4;
    fovCur = THREE.MathUtils.lerp(fovCur, targetFov, 1 - Math.pow(0.03, dt));
    if (Math.abs(camera.fov - fovCur) > 0.005) {
      camera.fov = fovCur;
      camera.updateProjectionMatrix();
    }
    const fovScale = fovCur / 14.44;

    const breathDolly = autoMode
      ? autoDollyS * 5.2
      : (startedAt == null ? 0 : Math.sin(t * 0.36 - 1.2) * 5.5 * (1 - em * 0.4) * (1 - focS * 0.85));

    const baseR = THREE.MathUtils.lerp(95 + aspectFit, 68 + aspectFit * 1.15, em);
    const R = Math.max(28, baseR + dollyI * 12 + zoomCur * 8 + breathDolly - focS * 6.5 + sweep * 11 - camKick * 3.8);

    const az = dollyI * 0.55
      + (startedAt == null ? Math.sin(t * 0.22) * 0.08 : Math.sin(t * 0.14) * 0.16 * calm)
      + sweep * 0.52 * (stateTarget ? 1 : -1)
      + focS * camSide * 0.16;

    const camY = THREE.MathUtils.lerp(3.5, 25.5, em) * (1 - dim * 0.36)
      + dollyI * 4.5 + sweep * 3.8 - py * 1.4 + Math.sin(t * 0.29) * 0.35 * calm;

    const par = selected >= 0 ? 0.55 : 1;
    camera.position.set(
      Math.sin(az) * R + px * 2.2 * par,
      camY,
      Math.cos(az) * R,
    );

    const lookOffsetX = (window.innerWidth > 720 ? 7.2 : 0) * dim;
    camera.lookAt(lookOffsetX, ORBIT_Y - em * 0.2 + Math.sin(t * 0.17) * 0.25 * calm, 0);

    // Tree rotation & orbit spin
    if (motion && selected < 0) autoRot += dt * (0.085 - em * 0.045);
    dragRot += dragVel;
    dragVel *= Math.pow(0.05, dt);
    if (Math.abs(dragVel) < 1e-5) dragVel = 0;
    handRot = THREE.MathUtils.lerp(handRot, handRotTarget, 1 - Math.pow(0.004, dt));

    tree.rotation.y = autoRot + dragRot + handRot;
    tree.rotation.x = THREE.MathUtils.damp(tree.rotation.x, tilt * (1 - em * 0.7), 9, dt);
    orbitAng += dt * 0.14 * em * (selected >= 0 ? 0.25 : 1);

    // Update shaders & ornaments
    cloud.material.uniforms.uMix.value = stateMix;
    cloud.material.uniforms.uTime.value = t;
    cloud.material.uniforms.uOrbitAng.value = orbitAng;
    cloud.material.uniforms.uDim.value = dim;
    cloud.material.uniforms.uFovScale.value = fovScale;

    branchLights.material.uniforms.uMix.value = stateMix;
    branchLights.material.uniforms.uTime.value = t;
    branchLights.material.uniforms.uOrbitAng.value = orbitAng;
    branchLights.material.uniforms.uDim.value = dim;
    branchLights.material.uniforms.uFovScale.value = fovScale;
    branchLights.material.uniforms.uFade.value = 1 - dim * 0.62;

    const garlandFade = Math.pow(1 - em, 2.2) * (1 - dim * 0.72);
    garlands.visible = garlandFade > 0.003;
    garlands.rotation.y = t * 0.19;
    garlands.material.uniforms.uMix.value = stateMix;
    garlands.material.uniforms.uTime.value = t;
    garlands.material.uniforms.uOrbitAng.value = orbitAng;
    garlands.material.uniforms.uDim.value = dim;
    garlands.material.uniforms.uFovScale.value = fovScale;
    garlands.material.uniforms.uFade.value = garlandFade;

    ornaments.updateBaubles(stateMix, orbitAng, dim);
    ornaments.updateGifts(stateMix, orbitAng, dim, t);
    ornaments.updateStar(em, dim, pulse, t, camera.position);
    starLight.intensity = 5.5 * (1 - em * 0.75) * (1 - dim * 0.6);

    // Fade out the floor ring completely as the tree unfolds into the galaxy orbit
    const groundFade = Math.pow(1 - em, 2.2) * (1 - dim * 0.65);
    ground.visible = groundFade > 0.003;
    ground.material.opacity = 0.97 * groundFade;

    // Snow drift
    const snowPos = snow.geometry.attributes.position.array;
    for (let i = 0; i < snowPos.length / 3; i += 1) {
      snowPos[i * 3 + 1] -= dt * (0.45 + (i % 7) * 0.06);
      snowPos[i * 3] += Math.sin(t * 0.25 + i) * dt * 0.04;
      if (snowPos[i * 3 + 1] < -15) snowPos[i * 3 + 1] = 17;
    }
    snow.geometry.attributes.position.needsUpdate = true;
    snow.material.opacity = 0.24 * (1 - dim * 0.5);

    if (bloom) {
      bloom.setBloomStrength(0.52 * (1 - dim * 0.5) + pulse * 0.26);
      const selCard = selected >= 0 ? ornaments.cards[selected] : null;
      if (selCard?.userData.washColor) {
        washColor.lerp(selCard.userData.washColor, 1 - Math.pow(0.05, dt));
      }
      bloom.setWash(washColor, dim * 0.72);
    }

    updateCardPositions(dt, t, em);

    if (bloom) bloom.render();
    else renderer.render(scene, camera);

    if (focusScene.children.length > 2) {
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(focusScene, camera);
      renderer.autoClear = true;
    }

    renderId = requestAnimationFrame(render);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(container);
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    unavailable = true;
    cancelAnimationFrame(renderId);
    onAvailabilityChange(false);
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    unavailable = false;
    updateReflections();
    onAvailabilityChange(true);
    resize();
    previous = performance.now();
    renderId = requestAnimationFrame(render);
  });
  resize();
  renderId = requestAnimationFrame(render);

  function hitPhoto(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNDC, camera);
    const activeCards = ornaments.cards.filter(c => c.visible && c.userData.vis > 0.25);
    const hits = raycaster.intersectObjects(activeCards, false);
    if (!hits.length) return -1;
    return hits[0].object.userData.index ?? -1;
  }

  function nearestProjectedPhoto(nx, ny) {
    let best = -1;
    let minD = 0.34;
    const proj = new THREE.Vector3();
    ornaments.cards.forEach((card, i) => {
      if (!card.visible || card.userData.vis < 0.25) return;
      card.getWorldPosition(proj).project(camera);
      const d = Math.hypot(proj.x - nx, proj.y - ny);
      if (d < minD) {
        minD = d;
        best = i;
      }
    });
    return best;
  }

  return {
    setPhotos: ornaments.setPhotos,
    updatePhoto: ornaments.updatePhoto,
    setState(v) {
      const next = v ? 1 : 0;
      if (next !== stateTarget) pulse = Math.max(pulse, 0.85);
      stateTarget = next;
    },
    getState: () => stateTarget,
    selectPhoto(index) {
      selected = index;
    },
    getSelected: () => selected,
    setPointer(clientX, clientY, checkHover = false) {
      const rect = renderer.domElement.getBoundingClientRect();
      pxT = ((clientX - rect.left) / rect.width) * 2 - 1;
      pyT = ((clientY - rect.top) / rect.height) * 2 - 1;
      if (checkHover) {
        hovered = hitPhoto(clientX, clientY);
        renderer.domElement.style.cursor = hovered >= 0 ? 'pointer' : '';
      } else {
        hovered = -1;
        renderer.domElement.style.cursor = '';
      }
    },
    drag(dx, dy) {
      const dr = dx * 0.0055;
      dragRot += dr;
      dragVel = THREE.MathUtils.lerp(dragVel, dr, 0.5);
      tilt = THREE.MathUtils.clamp(tilt + dy * 0.0025, -0.35, 0.35);
    },
    endDrag() {
      // Inertia continues smoothly via dragVel
    },
    zoom(delta) {
      zoomT = THREE.MathUtils.clamp(zoomT + delta * 0.0045, -3.2, 2.8);
    },
    hitPhoto,
    nearestProjectedPhoto,
    setHandRotation(target) {
      handRotTarget = target;
    },
    markStarted() {
      if (startedAt == null) startedAt = clock;
    },
    prepareOpening() {
      stateMix = 1;
      stateTarget = 0;
      orbitAng = 0;
      startedAt = clock;
    },
    setAutoMode(on, span = 2.4) {
      autoMode = on;
      stateSpan = span;
      if (!on) autoDolly = 0;
    },
    triggerCue(kick = 1, dolly, pulseAmt = 0.6) {
      camKick = Math.max(camKick, kick);
      pulse = Math.max(pulse, pulseAmt);
      if (dolly !== undefined) autoDolly = dolly;
    },
  };
}
