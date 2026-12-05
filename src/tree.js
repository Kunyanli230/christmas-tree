import * as THREE from 'three';

const TAU = Math.PI * 2;
const palettes = {
  pine: [0x167543, 0x2c965a, 0x60b676, 0x8ac28a, 0x2c6247, 0xb4bd72],
  gold: [0xbf7836, 0xe7ab54, 0xffcc73, 0xffe4a2, 0xfff0c2],
  ornaments: [0xe0553f, 0xaa242d, 0xc83730, 0xffa84e, 0xf9db97],
  scatter: [0x8bb997, 0x438762, 0x65ad77, 0xf2ca7b, 0xe7ac63, 0xbb5940],
};

function createRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeCloud(random, compact) {
  const position = [];
  const scatterPosition = [];
  const colors = [];
  const scatterColors = [];
  const sizes = [];
  const sparkles = [];
  const phases = [];
  const color = new THREE.Color();

  function pick(palette) {
    return palette[Math.floor(random() * palette.length)];
  }

  function addPoint(x, y, z, shade, size, sparkle = 0) {
    position.push(x, y, z);
    // Each tree point has a second destination consumed by the upstream-style morph shader.
    const angle = random() * TAU;
    const height = random() * 2 - 1;
    const shell = Math.cbrt(random());
    const radius = Math.sqrt(1 - height * height) * shell;
    scatterPosition.push(17 * radius * Math.cos(angle), height * shell * 10, 10 * radius * Math.sin(angle));

    color.setHex(shade).toArray(colors, colors.length);
    color.setHex(pick(palettes.scatter)).toArray(scatterColors, scatterColors.length);
    sizes.push(size);
    sparkles.push(sparkle);
    phases.push(random());
  }

  const foliageCount = compact ? 16800 : 27000;
  for (let i = 0; i < foliageCount; i += 1) {
    const height = Math.pow(random(), 1.2);
    const tier = (height * 8.3) % 1;
    const branch = Math.pow(1 - tier, 1.6);
    const angle = random() * TAU;
    const scallop = 0.94 + Math.sin(angle * 11 + height * 38) * 0.08;
    const width = (Math.pow(1 - height, 0.92) * 5.75 + 0.12) * (0.81 + branch * 0.61);
    const radius = width * scallop * (0.26 + Math.pow(random(), 0.48) * 0.74);

    addPoint(
      Math.cos(angle) * radius,
      -8.6 + height * 18.9 + (random() - 0.5) * 0.28,
      Math.sin(angle) * radius,
      pick(palettes.pine),
      0.045 + random() * 0.095,
    );
  }

  const ribbonCount = compact ? 2400 : 4400;
  for (let i = 0; i < ribbonCount; i += 1) {
    const height = random();
    const angle = height * TAU * 4.65 + 0.5;
    const radius = Math.pow(1 - height, 0.98) * 7.5 + 0.15;
    const offset = (random() - 0.5) * (0.27 + (1 - height) * 0.33);
    const large = random() < 0.072;
    addPoint(
      Math.cos(angle + offset * 0.12) * (radius + offset),
      -8.15 + height * 17.85 + offset * 0.64,
      Math.sin(angle + offset * 0.12) * (radius + offset),
      pick(palettes.gold),
      large ? 0.11 + random() * 0.13 : 0.041 + random() * 0.073,
      large ? 0.9 : 0.17,
    );
  }

  for (let i = 0; i < 1960; i += 1) {
    const height = random() * 0.95;
    const tier = (height * 8.3) % 1;
    const angle = random() * TAU;
    const radius = (Math.pow(1 - height, 0.94) * 5.8 + 0.15) * (0.9 + Math.pow(1 - tier, 1.65) * 0.56);
    const large = random() < 0.11;
    addPoint(
      Math.cos(angle) * radius,
      -8.3 + height * 18.45,
      Math.sin(angle) * radius,
      pick(large ? palettes.ornaments : palettes.gold),
      large ? 0.23 + random() * 0.25 : 0.06 + random() * 0.13,
      large ? 0.95 : 0.2,
    );
  }

  for (let i = 0; i < 880; i += 1) {
    const radius = Math.sqrt(random()) * (i % 8 === 0 ? 3.1 : 0.75);
    const angle = random() * TAU;
    addPoint(Math.cos(angle) * radius, -10 + random() * 2.4, Math.sin(angle) * radius,
      pick(palettes.gold), 0.04 + random() * 0.085);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('scatterPosition', new THREE.Float32BufferAttribute(scatterPosition, 3));
  geometry.setAttribute('treeColor', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('scatterColor', new THREE.Float32BufferAttribute(scatterColors, 3));
  geometry.setAttribute('pointSize', new THREE.Float32BufferAttribute(sizes, 1));
  geometry.setAttribute('sparkle', new THREE.Float32BufferAttribute(sparkles, 1));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMix: { value: 0 },
      uTime: { value: 0 },
      uScale: { value: 1 },
      uSpread: { value: 1 },
    },
    vertexShader: `
      attribute vec3 scatterPosition;
      attribute vec3 treeColor;
      attribute vec3 scatterColor;
      attribute float pointSize;
      attribute float sparkle;
      attribute float phase;
      uniform float uMix;
      uniform float uTime;
      uniform float uScale;
      uniform float uSpread;
      varying vec3 vColor;
      varying float vLight;
      varying float vSparkle;

      void main() {
        float mixAmount = smoothstep(phase * 0.14, 0.86 + phase * 0.14, uMix);
        vec3 outPosition = scatterPosition * vec3(uSpread, 1.0, 1.0);
        vec3 point = mix(position, outPosition, mixAmount);
        point += vec3(sin(uTime * 0.62 + phase * 31.4), cos(uTime * 0.8 + phase * 39.0), 0.0)
          * (0.12 + 0.78 * sin(mixAmount * 3.14159)) * mixAmount;
        vec4 view = modelViewMatrix * vec4(point, 1.0);
        gl_Position = projectionMatrix * view;
        float twinkle = 0.66 + 0.34 * sin(uTime * (1.25 + phase * 2.5) + phase * 100.0);
        float scale = mix(1.0 + sparkle * 0.53, 0.66, mixAmount);
        gl_PointSize = max(1.0, pointSize * uScale * scale * (0.8 + twinkle * 0.32));
        vColor = mix(treeColor, scatterColor, mixAmount);
        vLight = (0.54 + twinkle * 0.46) * mix(1.0, 0.58, mixAmount);
        vSparkle = sparkle * (1.0 - mixAmount * 0.65);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vLight;
      varying float vSparkle;

      void main() {
        vec2 p = abs(gl_PointCoord - 0.5);
        float d = length(p);
        float dotLight = exp(-17.0 * d * d) * (1.0 - smoothstep(0.36, 0.5, d));
        float arms = exp(-13.0 * min(p.x, p.y) - 5.0 * max(p.x, p.y))
          * (1.0 - smoothstep(0.3, 0.49, max(p.x, p.y)));
        gl_FragColor = vec4(vColor, vLight * (dotLight * 0.69 + vSparkle * arms * 0.18));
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

function makeGlow(hue) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, `rgba(${hue},.85)`);
  gradient.addColorStop(0.17, `rgba(${hue},.48)`);
  gradient.addColorStop(0.48, `rgba(${hue},.12)`);
  gradient.addColorStop(1, `rgba(${hue},0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function makeStar(glowMap) {
  const group = new THREE.Group();
  const front = [];
  const colors = [];
  const outline = [];
  const shade = new THREE.Color();
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = Math.PI / 2 + index * TAU / 10;
    const radius = index % 2 ? 0.49 : 1.35;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius, 0];
  });
  points.forEach((point, i) => {
    front.push(0, 0, 0.4, ...point, ...points[(i + 1) % points.length]);
    outline.push(new THREE.Vector3(...point));
    const faces = [0xf8be5a, 0xffeaac, 0xc4893f, 0xffd17a];
    for (const hex of [0xfff1c5, faces[i % 4], faces[(i + 1) % 4]]) {
      shade.setHex(hex).toArray(colors, colors.length);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(front, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const surface = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  const edge = new THREE.LineBasicMaterial({ color: 0xffe7a1, transparent: true, depthWrite: false });
  const glow = new THREE.SpriteMaterial({ map: glowMap, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const halo = new THREE.Sprite(glow);
  halo.scale.set(5.4, 5.4, 1);
  halo.position.z = -0.16;
  group.add(halo, new THREE.Mesh(geometry, surface), new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(outline), edge,
  ));
  group.position.set(0, 10.85, 0);
  group.userData = { surface, edge, glow };
  return group;
}

function makeGround(random, glowMap) {
  const group = new THREE.Group();
  group.position.y = -9.92;
  const positions = [];
  for (let i = 0; i < 1750; i += 1) {
    const angle = random() * TAU;
    const ring = i % 3 === 0 ? 8.35 : i % 3 === 1 ? 7.5 : random() * 8.4;
    const radius = ring + (random() - 0.5) * 0.22;
    positions.push(Math.cos(angle) * radius, (random() - 0.5) * 0.2, Math.sin(angle) * radius);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const dust = new THREE.PointsMaterial({ map: glowMap, size: 0.12, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const rim = new THREE.LineBasicMaterial({ color: 0xd7a357, transparent: true, depthWrite: false });
  for (const radius of [7.54, 8.38]) {
    const ring = Array.from({ length: 128 }, (_, i) => new THREE.Vector3(
      radius * Math.cos(i / 128 * TAU), 0, radius * Math.sin(i / 128 * TAU),
    ));
    group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring), rim));
  }
  group.add(new THREE.Points(geometry, dust));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowMap, transparent: true, opacity: 0.44, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  halo.scale.set(15, 2.4, 1);
  group.add(halo);
  group.userData = { dust, rim, halo };
  return group;
}

function makeAtmosphere(random, map) {
  const positions = [];
  for (let i = 0; i < 390; i += 1) {
    positions.push((random() - 0.5) * 47, (random() - 0.5) * 34, (random() - 0.5) * 20);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.Points(geometry, new THREE.PointsMaterial({
    map, size: 0.18, transparent: true, opacity: 0.64, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}

export function createTree(container, onAvailabilityChange) {
  // A quick capability check also handles browsers that can open the album but cannot render WebGL.
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'high-performance' });
  } catch {
    onAvailabilityChange(false);
    return { setScattered() {}, rotate() {} };
  }
  container.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-17, 17, 13, -13, 0.1, 110);
  camera.position.set(0, 7.8, 39);
  camera.lookAt(0, 0.5, 0);
  const tree = new THREE.Group();
  const random = createRandom(120525);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cloud = makeCloud(random, window.matchMedia('(max-width: 850px)').matches);
  const glowMap = makeGlow('255,204,111');
  const star = makeStar(glowMap);
  const ground = makeGround(random, glowMap);
  const atmosphere = makeAtmosphere(random, makeGlow('212,232,170'));
  tree.add(cloud);
  scene.add(tree, star, ground, atmosphere);

  let target = 0;
  let blend = 0;
  let azimuth = 0;
  let tilt = 0;
  let clock = 0;
  let previous = performance.now();
  let renderId;
  let unavailable = false;

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height || unavailable) return;
    const pixelRatio = Math.min(devicePixelRatio || 1, 1.55);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    const aspect = width / height;
    const viewHeight = Math.max(25.6, 18.1 / aspect);
    camera.left = -viewHeight * aspect / 2;
    camera.right = -camera.left;
    camera.top = viewHeight / 2;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    cloud.material.uniforms.uScale.value = height * pixelRatio / viewHeight;
    cloud.material.uniforms.uSpread.value = THREE.MathUtils.clamp(viewHeight * aspect / 33, 0.62, 1.26);
  }

  function render(now) {
    const dt = Math.min((now - previous) / 1000, 0.05);
    previous = now;
    const motion = !reduced.matches;
    if (motion) clock += dt;
    blend = motion ? THREE.MathUtils.damp(blend, target, 4.7, dt) : target;
    if (motion) azimuth += dt * (0.19 - blend * 0.13);
    tree.rotation.y = azimuth;
    tree.rotation.x = THREE.MathUtils.damp(tree.rotation.x, tilt, 9, dt);
    star.rotation.y = Math.sin(clock * 0.72) * 0.24;
    star.position.y = 10.85 + Math.sin(clock * 1.35) * 0.11 + blend * 0.75;
    star.scale.setScalar(1 - blend * 0.13);
    star.userData.surface.opacity = 1 - blend * 0.22;
    star.userData.edge.opacity = 0.94 - blend * 0.24;
    star.userData.glow.opacity = 0.79 - blend * 0.24;
    ground.userData.dust.opacity = 0.78 - blend * 0.39;
    ground.userData.rim.opacity = 0.49 - blend * 0.25;
    ground.userData.halo.material.opacity = 0.35 - blend * 0.19;
    atmosphere.rotation.y = clock * 0.025;
    cloud.material.uniforms.uMix.value = blend;
    cloud.material.uniforms.uTime.value = clock;
    renderer.render(scene, camera);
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
    onAvailabilityChange(true);
    resize();
    previous = performance.now();
    renderId = requestAnimationFrame(render);
  });
  resize();
  renderId = requestAnimationFrame(render);

  return {
    setScattered(value) { target = Number(value); },
    rotate(x, y) {
      azimuth += x * 0.008;
      tilt = THREE.MathUtils.clamp(tilt + y * 0.003, -0.42, 0.42);
    },
  };
}
