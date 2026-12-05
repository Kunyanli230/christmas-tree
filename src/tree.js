import * as THREE from 'three';
import { makeOrnaments } from './tree-ornaments.js';
import { GLOW_LAYER, makeSelectiveBloom, makeStudioEnvironment, supportsHDR } from './tree-lighting.js';

const TAU = Math.PI * 2;
const TREE_BASE = -8.75;
const TREE_HEIGHT = 18.9;
const CROWN_RADIUS = 8.92;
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

function makeCloud(random, compact, cardBounds) {
  const position = [];
  const scatterPosition = [];
  const colors = [];
  const scatterColors = [];
  const sizes = [];
  const phases = [];
  const color = new THREE.Color();
  const point = new THREE.Vector3();

  function pick(palette) {
    return palette[Math.floor(random() * palette.length)];
  }

  function addPoint(x, y, z, shade, size) {
    position.push(x, y, z);
    const angle = random() * TAU;
    const height = random() * 2 - 1;
    const shell = Math.cbrt(random());
    const radius = Math.sqrt(1 - height * height) * shell;
    scatterPosition.push(17 * radius * Math.cos(angle), height * shell * 10, 10 * radius * Math.sin(angle));

    color.setHex(shade).toArray(colors, colors.length);
    color.setHex(pick(palettes.scatter)).toArray(scatterColors, scatterColors.length);
    sizes.push(size);
    phases.push(random());
  }

  const foliageCount = compact ? 11800 : 19100;
  for (let i = 0; i < foliageCount; i += 1) {
    const height = random() ** 1.56;
    const angle = random() * TAU;
    const radial = 0.26 + random() ** 0.52 * 0.73;
    const radius = crownRadius(height, angle) * radial;
    const branchSag = 0.37 * (1 - height) ** 1.75 * radial ** 2;
    const y = TREE_BASE + height * TREE_HEIGHT - branchSag + (random() - 0.5) * 0.20 * (1 - height);
    point.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    if (cardBounds.some(box => box.containsPoint(point))) continue;

    addPoint(
      point.x, point.y, point.z,
      pick(palettes.pine),
      1.23 + random() * 1.06,
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('scatterPosition', new THREE.Float32BufferAttribute(scatterPosition, 3));
  geometry.setAttribute('treeColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('scatterColor', new THREE.Float32BufferAttribute(scatterColors, 3));
  geometry.setAttribute('pointSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMix: { value: 0 },
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uSpread: { value: 1 },
    },
    vertexShader: `
      attribute vec3 scatterPosition;
      attribute vec3 treeColor;
      attribute vec3 scatterColor;
      attribute float pointSize;
      attribute float phase;
      uniform float uMix;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSpread;
      varying vec3 vColor;
      varying float vLight;

      void main() {
        float mixAmount = smoothstep(phase * 0.14, 0.86 + phase * 0.14, uMix);
        vec3 outPosition = scatterPosition * vec3(uSpread, 1.0, 1.0);
        vec3 point = mix(position, outPosition, mixAmount);
        point += vec3(sin(uTime * 0.62 + phase * 31.4), cos(uTime * 0.8 + phase * 39.0), 0.0)
          * (0.12 + 0.78 * sin(mixAmount * 3.14159)) * mixAmount;
        vec4 view = modelViewMatrix * vec4(point, 1.0);
        gl_Position = projectionMatrix * view;
        float twinkle = 0.66 + 0.34 * sin(uTime * (1.25 + phase * 2.5) + phase * 100.0);
        float scale = mix(1.0, 0.86, mixAmount);
        gl_PointSize = pointSize * uPixelRatio * scale * clamp(95.0 / -view.z, 0.89, 1.11);
        float starLight = pow(smoothstep(-8.3, 10.5, position.y), 2.0)
          * (1.0 - 0.40 * smoothstep(0.2, 6.0, length(position.xz)));
        float tipLight = 1.0 - 0.59 * smoothstep(5.2, 10.15, position.y);
        vec3 litPine = treeColor * (1.0 + starLight * 0.48) + vec3(0.115, 0.067, 0.019) * starLight;
        vColor = mix(litPine, scatterColor, mixAmount);
        vLight = (0.59 + twinkle * 0.22) * mix(tipLight + 0.12 * starLight, 0.46, mixAmount);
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

function makeBranchLights(random, compact, cardBounds) {
  const positions = [];
  const colors = [];
  const sizes = [];
  const intensities = [];
  const count = compact ? 1520 : 2660;
  const pale = new THREE.Color(0xffe9b0);
  const amber = new THREE.Color(0xe2a040);
  const pearl = new THREE.Color(0xe1f4cf);
  const color = new THREE.Color();
  const point = new THREE.Vector3();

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
    color.copy(pale).lerp(random() < 0.41 ? amber : pearl, random()).toArray(colors, colors.length);
    sizes.push(1.10 + random() * 1.26);
    intensities.push(random() < 0.12 ? 1.20 + random() * 0.60 : 0.49 + random() * 0.56);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('beadColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('beadSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('intensity', new THREE.Float32BufferAttribute(intensities, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: 1 }, uFade: { value: 1 }, uTime: { value: 0 } },
    vertexShader: `
      attribute vec3 beadColor;
      attribute float beadSize;
      attribute float intensity;
      uniform float uPixelRatio;
      uniform float uTime;
      varying vec3 vColor;

      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        vec3 outward = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z));
        vec3 toCamera = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
        float facing = 0.5 + 0.5 * dot(outward, toCamera);
        float shimmer = 0.94 + 0.06 * sin(uTime * 1.45 + position.y * 5.5 + position.z);
        float starLight = pow(smoothstep(-8.3, 10.5, position.y), 2.0);
        vColor = beadColor * intensity * shimmer * mix(0.31, 1.07, facing) * (1.0 + 0.21 * starLight);
        gl_PointSize = beadSize * uPixelRatio * clamp(95.0 / -view.z, 0.91, 1.09);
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
  const lights = new THREE.Points(geometry, material);
  lights.layers.enable(GLOW_LAYER);
  return lights;
}

function makeGarlands(material) {
  const positions = [];
  const colors = [];
  const sizes = [];
  const intensities = [];
  const gold = new THREE.Color(0xffd18a);

  for (let band = 0; band < 6; band += 1) {
    const count = 210 - band * 20;
    for (let index = 0; index < count; index += 1) {
      const progress = index / count;
      const angle = progress * TAU + band * 0.48;
      const height = 0.064 + band * 0.136 + progress * 0.037 + 0.005 * Math.sin(angle * 2);
      const foot = 0.81 + 0.19 * THREE.MathUtils.smoothstep(height, 0, 0.17);
      const radius = (0.070 + CROWN_RADIUS * (1 - height) ** 0.82) * foot * 1.07 + 0.08;
      positions.push(Math.cos(angle) * radius, TREE_BASE + height * TREE_HEIGHT, Math.sin(angle) * radius);
      gold.toArray(colors, colors.length);
      sizes.push(1.17 + 0.21 * (0.5 + 0.5 * Math.sin(index * 2.37)));
      intensities.push(0.31 + 0.13 * (0.5 + 0.5 * Math.sin(angle * 3 + band)));
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('beadColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('beadSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('intensity', new THREE.Float32BufferAttribute(intensities, 1));
  return new THREE.Points(geometry, material);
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
      positions.push((random() - 0.5) * 54, (random() - 0.5) * 34, -11 - random() * 16);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    sky.add(new THREE.Points(geometry, new THREE.PointsMaterial({
      map, size, transparent: true, opacity: 0.56, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
  });
  return sky;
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

function projectFrames(frames, camera, canvas, container) {
  frames.updateWorldMatrix(true, true);
  const bounds = canvas.getBoundingClientRect();
  const stage = container.getBoundingClientRect();
  const vertex = new THREE.Vector3();
  return frames.children.map(card => {
    const { width, height, depth } = card.geometry.parameters;
    const corners = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, y]) => {
      vertex.set(x * width / 2, y * height / 2, depth / 2).applyMatrix4(card.matrixWorld).project(camera);
      return [
        bounds.left - stage.left + (vertex.x + 1) * bounds.width / 2,
        bounds.top - stage.top + (1 - vertex.y) * bounds.height / 2,
        vertex.z,
      ];
    });
    const [topLeft, topRight, bottomLeft, bottomRight] = corners;
    const winding = (topRight[0] - topLeft[0]) * (bottomLeft[1] - topLeft[1])
      - (topRight[1] - topLeft[1]) * (bottomLeft[0] - topLeft[0]);
    return {
      corners: winding >= 0 ? [topLeft, topRight, bottomLeft] : [topRight, topLeft, bottomRight],
      depth: (topLeft[2] + bottomRight[2]) / 2,
    };
  });
}

export function createTree(container, onAvailabilityChange, onPhotoFrame) {
  // A quick capability check also handles browsers that can open the album but cannot render WebGL.
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'high-performance' });
  } catch {
    onAvailabilityChange(false);
    return { setScattered() {}, setPhotos() {}, rotate() {} };
  }
  container.append(renderer.domElement);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;
  const scene = new THREE.Scene();
  const focus = new THREE.Vector3(0, 0.85, 0);
  const camera = new THREE.PerspectiveCamera(14.44, 1.6, 0.1, 140);
  camera.position.set(0, 3.5, 95);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  const cameraDistance = camera.position.distanceTo(focus);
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
  const garlands = makeGarlands(branchLights.material);
  const ground = makeGround();
  const atmosphere = makeAtmosphere(createRandom(87717), makeGlow('165,176,144'));
  const starLight = new THREE.SpotLight(0xffca80, 5.5, TREE_HEIGHT + 3, 0.68, 0.96, 2);
  starLight.position.copy(ornaments.star.position);
  starLight.target.position.y = TREE_BASE;
  starLight.layers.enable(GLOW_LAYER);
  tree.add(cloud, branchLights, garlands, ornaments.group, starLight, starLight.target);
  scene.add(tree, ground, atmosphere);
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

  let target = 0;
  let blend = 0;
  let azimuth = 0;
  let tilt = 0;
  let clock = 0;
  let previous = performance.now();
  let renderId;
  let unavailable = false;
  let lastPhotoBlend = -1;

  function resize() {
    const { clientWidth: width, clientHeight: height } = renderer.domElement;
    if (!width || !height || unavailable) return;
    const pixelRatio = Math.min(devicePixelRatio || 1, 1.55);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    cloud.material.uniforms.uPixelRatio.value = pixelRatio;
    branchLights.material.uniforms.uPixelRatio.value = pixelRatio;
    bloom?.setSize(renderer.domElement.width, renderer.domElement.height);
    const visibleAspect = Math.min(width, container.clientWidth) / height;
    const viewWidth = 2 * cameraDistance * visibleAspect / camera.projectionMatrix.elements[5];
    cloud.material.uniforms.uSpread.value = THREE.MathUtils.clamp(viewWidth / 36, 0.62, 1.08);
  }

  function render(now) {
    const dt = Math.min((now - previous) / 1000, 0.05);
    previous = now;
    const motion = !reduced.matches;
    if (motion) clock += dt;
    blend = motion ? THREE.MathUtils.damp(blend, target, 4.7, dt) : target;
    if (Math.abs(blend - target) < 0.009) blend = target;
    if (motion) azimuth += dt * (0.085 - blend * 0.04);
    tree.rotation.y = azimuth;
    tree.rotation.x = THREE.MathUtils.damp(tree.rotation.x, tilt, 9, dt);
    if (blend !== lastPhotoBlend) {
      const progress = THREE.MathUtils.smoothstep(blend, 0.035, 0.96);
      const moving = blend > 0 && progress < 1;
      ornaments.frames.visible = blend === 0;
      onPhotoFrame(progress, moving ? projectFrames(ornaments.frames, camera, renderer.domElement, container) : null);
      lastPhotoBlend = blend;
    }
    const decoration = 1 - THREE.MathUtils.smoothstep(blend, 0.06, 0.66);
    ornaments.setScale(decoration);
    starLight.intensity = 5.5 * decoration;
    branchLights.visible = decoration > 0;
    garlands.visible = branchLights.visible;
    garlands.rotation.y = clock * 0.19;
    branchLights.material.uniforms.uFade.value = decoration;
    branchLights.material.uniforms.uTime.value = clock;
    ground.material.opacity = 0.97 - blend * 0.76;
    cloud.material.uniforms.uMix.value = blend;
    cloud.material.uniforms.uTime.value = clock;
    if (bloom) bloom.render();
    else renderer.render(scene, camera);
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
    lastPhotoBlend = -1;
    updateReflections();
    onAvailabilityChange(true);
    resize();
    previous = performance.now();
    renderId = requestAnimationFrame(render);
  });
  resize();
  renderId = requestAnimationFrame(render);

  return {
    setPhotos: ornaments.setPhotos,
    setScattered(value) {
      target = Number(value);
      lastPhotoBlend = -1;
    },
    rotate(x, y) {
      azimuth += x * 0.008;
      tilt = THREE.MathUtils.clamp(tilt + y * 0.003, -0.42, 0.42);
    },
  };
}
