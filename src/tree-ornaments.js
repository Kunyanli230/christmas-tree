import * as THREE from 'three';
import { OBB } from 'three/addons/math/OBB.js';
import { GLOW_LAYER } from './tree-lighting.js';

const TAU = Math.PI * 2;
const STAGGER = 0.55;
const ORBIT_Y = 0.85;

export const easeIO = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export function burstFrom(index, scale = 1) {
  const g = (index * 0.61803398875) % 1;
  const h = (index * 0.7548776662) % 1;
  const k = (index * 0.3247179572) % 1;
  const inner = ((index * 0.5698402909) % 1) < 0.1;
  const R = (inner ? 4.5 + h * 4.8 : Math.min(25.5, 14.2 - Math.log(1 - g * 0.985) * 4.3)) * scale;
  const a = (index % 3) * 2.0943951 + R * 0.19 + (h - 0.5) * 0.9;
  const y = ORBIT_Y + (k - 0.5) * (0.55 + Math.max(0, R - 11.5) * 0.085) + Math.sin(a * 2 + R * 0.35) * 0.32;
  return new THREE.Vector3(Math.cos(a) * R, y, Math.sin(a) * R);
}

const cardBaseColors = [0x947143, 0xa78452, 0xb08a56];

function glowSpriteTexture(stops) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([offset, col]) => grad.addColorStop(offset, col));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStar(baseY) {
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = Math.PI / 2 + index * Math.PI / 5;
    const radius = index % 2 ? 0.38 : 0.94;
    return [radius * Math.cos(angle), radius * Math.sin(angle), 0];
  });
  const positions = [];
  const colors = [];
  const shades = [0xffcb50, 0xf5a419, 0xcb8010].map((color, index) => (
    new THREE.Color(color).multiplyScalar([1.53, 1.12, 0.88][index])
  ));
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    positions.push(0, 0, 0.30, ...a, ...b, 0, 0, -0.30, ...b, ...a);
    const edge = index % 2 ? shades[1] : shades[2];
    for (const shade of [shades[0], edge, edge, shades[0], edge, edge]) {
      shade.toArray(colors, colors.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.scale(1.5, 1.5, 1.5);
  const starMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 1 });
  const star = new THREE.Mesh(geometry, starMat);
  const homeY = baseY + 0.83;
  star.position.y = homeY;
  star.layers.enable(GLOW_LAYER);
  star.userData.homeY = homeY;

  const extras = new THREE.Group();
  const flare = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowSpriteTexture([
      [0, 'rgba(255,244,214,0.92)'],
      [0.16, 'rgba(255,212,140,0.48)'],
      [0.44, 'rgba(232,165,84,0.12)'],
      [1, 'rgba(217,119,87,0)'],
    ]),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  }));
  flare.scale.setScalar(6.4);

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowSpriteTexture([
      [0, 'rgba(255,220,160,0)'],
      [0.62, 'rgba(255,220,160,0)'],
      [0.8, 'rgba(255,232,188,0.52)'],
      [0.9, 'rgba(255,214,150,0.16)'],
      [1, 'rgba(255,214,150,0)'],
    ]),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  }));

  const sparkN = 16;
  const sparkPos = new Float32Array(sparkN * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({
    map: glowSpriteTexture([
      [0, 'rgba(255,255,255,1)'],
      [0.35, 'rgba(255,235,205,0.55)'],
      [1, 'rgba(255,235,205,0)'],
    ]),
    color: 0xffe4b8,
    size: 0.42,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  const sparkPh = Array.from({ length: sparkN }, (_, i) => ({
    a: (i / sparkN) * TAU,
    r: 1.5 + (i % 4) * 0.45,
    s: (0.45 + (i % 5) * 0.14) * (i % 2 === 0 ? 1 : -1),
    y: ((i % 7) - 3) * 0.22,
    w: 0.8 + (i % 3) * 0.35,
  }));

  extras.add(flare, halo, sparks);
  extras.position.y = homeY;

  function updateStar(em, dim, pulse, time, cameraPos) {
    const sy = THREE.MathUtils.lerp(homeY, ORBIT_Y, em) + Math.sin(time * 1.1) * 0.08 * em;
    star.position.y = sy;
    if (em > 0.005 && cameraPos) {
      const targetLook = new THREE.Vector3(cameraPos.x, sy, cameraPos.z);
      const qLook = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().lookAt(targetLook, star.position, new THREE.Vector3(0, 1, 0)),
      );
      star.quaternion.slerp(qLook, em);
    } else {
      star.quaternion.identity();
    }
    const sc = (1 + em * 0.36) * (1 + pulse * 0.22) * (1 - dim * 0.58);
    star.scale.setScalar(sc);
    starMat.opacity = 1 - dim * 0.45;

    // Keep extras hidden in calm tree state so the original tree appearance is preserved.
    const extraVis = THREE.MathUtils.clamp(em * 1.15 + pulse * 0.9, 0, 1) * (1 - dim * 0.82);
    extras.visible = extraVis > 0.005;
    if (extras.visible) {
      extras.position.y = sy;
      flare.scale.setScalar((5.8 + em * 3.8 + pulse * 2.4));
      flare.material.opacity = (0.42 + Math.sin(time * 1.6) * 0.06) * extraVis;
      const hp = (time % 4) / 4;
      halo.scale.setScalar((3.4 + hp * 9.5) * (1 + em * 0.65));
      halo.material.opacity = (1 - hp) * (1 - hp) * 0.32 * extraVis;
      for (let i = 0; i < sparkN; i += 1) {
        const q = sparkPh[i];
        const a = q.a + time * q.s;
        const rr = q.r * (1 + em * 0.95);
        sparkPos[i * 3] = Math.cos(a) * rr;
        sparkPos[i * 3 + 1] = q.y + Math.sin(time * q.w) * 0.28;
        sparkPos[i * 3 + 2] = Math.sin(a) * rr * 0.65;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkMat.opacity = 0.82 * extraVis;
    }
  }

  return { star, extras, updateStar };
}

function addBaubles(group, random, radiusAt, baseY, height, supportsInstancing, cardBounds, giftBounds) {
  const baseHexes = [0xcf992b, 0xd6c584, 0x9c551d, 0x9b2127, 0x177452];
  const baseColors = baseHexes.map(h => new THREE.Color(h));
  const materials = baseHexes.map((color, index) => new THREE.MeshStandardMaterial({
    color, metalness: 0.98, roughness: [0.18, 0.19, 0.21, 0.17, 0.18][index], envMapIntensity: 0.96,
  }));
  const sphere = new THREE.SphereGeometry(1, 20, 14);
  const cap = new THREE.CylinderGeometry(0.26, 0.33, 0.28, 8);
  const balls = materials.map(() => []);
  const ballBounds = new THREE.Sphere(new THREE.Vector3());
  let globalIndex = 0;

  function placeBauble(position, size, roll, tone) {
    const azimuth = Math.atan2(position.z, position.x);
    const radius = Math.hypot(position.x, position.z);
    const y = position.y;
    ballBounds.radius = size * 1.13 + 0.025;
    for (let step = 0; ; step += 1) {
      const angle = azimuth + Math.ceil(step / 2) * (step % 2 ? 0.085 : -0.085);
      const radial = radius + Math.floor(step / 16) * 0.20;
      position.set(Math.cos(angle) * radial, y, Math.sin(angle) * radial);
      ballBounds.center.copy(position);
      if (!cardBounds.some(box => box.intersectsSphere(ballBounds))
        && !giftBounds.some(box => box.intersectsSphere(ballBounds))) break;
    }
    const burstPos = burstFrom(globalIndex + 9000, 1.0);
    const heightNorm = THREE.MathUtils.clamp((position.y - baseY) / height, 0, 1);
    globalIndex += 1;
    balls[tone].push({ position, size, roll, burstPos, heightNorm });
  }

  // Vary the angular offset and radial depth by row, then jitter every ornament.
  const rows = [21, 22, 24, 23, 23, 23, 23, 22, 21, 15];
  const cumulativeWeights = [0.48, 0.61, 0.72, 0.86, 1];
  rows.forEach((count, row) => {
    const offset = random() * TAU;
    for (let index = 0; index < count; index += 1) {
      const level = 0.053 + row * 0.100 + (random() - 0.5) * 0.077;
      const angle = offset + (index + (random() - 0.5) * 0.92) * TAU / count;
      const nearEdge = random() > 0.28;
      const radius = radiusAt(level, angle) * (nearEdge ? 0.79 + random() * 0.23 : 0.49 + random() * 0.29);
      const accent = random() > 0.84;
      const size = (accent ? 0.30 + random() * 0.095 : 0.145 + random() * 0.115) * (1 - level * 0.31);
      const tone = random();
      const position = new THREE.Vector3(Math.cos(angle) * radius, baseY + level * height, Math.sin(angle) * radius);
      const roll = (random() - 0.5) * 0.34;
      placeBauble(position, size, roll, cumulativeWeights.findIndex(limit => tone < limit));
    }
  });

  // The larger front ornaments pick out the same heights and colors as the reference.
  const focalBaubles = [
    [-0.40, 9.12, 0.54, 0.17, 0], [0.48, 8.52, 0.67, 0.22, 2],
    [-0.77, 7.59, 1.12, 0.24, 0], [0.96, 7.01, 1.42, 0.23, 4],
    [-1.72, 3.07, 2.84, 0.40, 1], [0.42, 2.12, 3.74, 0.28, 0],
    [-4.78, -0.61, 2.79, 0.32, 0], [4.89, -5.69, 4.30, 0.30, 0],
    [-7.17, -7.40, 2.86, 0.33, 1], [5.61, -7.66, 3.77, 0.29, 3],
  ];
  for (const [x, y, z, size, tone] of focalBaubles) {
    placeBauble(new THREE.Vector3(x, y, z), size, 0, tone);
  }

  const batches = balls.map((entries, index) => ({ entries, geometry: sphere, material: materials[index] }));
  batches.push({ entries: balls.flat(), geometry: cap, material: materials[0], isCap: true });
  for (const batch of batches) {
    const { entries, geometry, material } = batch;
    if (supportsInstancing) {
      batch.instances = new THREE.InstancedMesh(geometry, material, entries.length);
      batch.instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.instances.layers.enable(GLOW_LAYER);
      group.add(batch.instances);
    } else {
      batch.meshes = entries.map(() => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.matrixAutoUpdate = false;
        mesh.layers.enable(GLOW_LAYER);
        group.add(mesh);
        return mesh;
      });
    }
  }

  const transform = new THREE.Object3D();
  function updateBaubles(stateMix, orbitAng, dim) {
    const dimK = 1 - dim * 0.72;
    materials.forEach((mat, idx) => {
      mat.color.copy(baseColors[idx]).multiplyScalar(dimK);
      mat.envMapIntensity = 0.96 * (1 - dim * 0.65);
    });

    for (const { entries, instances, meshes, isCap } of batches) {
      entries.forEach(({ position, roll, size, burstPos, heightNorm }, index) => {
        if (stateMix <= 0.0001) {
          transform.position.copy(position);
          transform.rotation.set(0, 0, roll);
          transform.scale.setScalar(size);
          if (isCap) {
            transform.position.x -= Math.sin(roll) * size * 0.98;
            transform.position.y += Math.cos(roll) * size * 0.98;
          }
        } else {
          const d = STAGGER * (1 - heightNorm);
          const p = easeIO(THREE.MathUtils.clamp(stateMix * (1 + STAGGER) - d, 0, 1));
          const rr = Math.max(0.5, Math.hypot(burstPos.x, burstPos.z));
          const w = orbitAng * THREE.MathUtils.clamp(14 / rr, 0.55, 1.7);
          const co = Math.cos(w);
          const so = Math.sin(w);
          const bx = burstPos.x * co + burstPos.z * so;
          const bz = -burstPos.x * so + burstPos.z * co;
          const x = position.x + (bx - position.x) * p;
          const y = position.y + (burstPos.y - position.y) * p;
          const z = position.z + (bz - position.z) * p;
          const sw = Math.sin(Math.PI * p);
          const ang = sw * 1.1;
          const c = Math.cos(ang);
          const sn = Math.sin(ang);
          const rim = 1 - 0.42 * THREE.MathUtils.clamp((rr - 14) / 11.5, 0, 1) * p;
          const s = size * (1 + 0.35 * p) * rim;
          const activeRoll = roll * (1 - p);

          transform.position.set(x * c + z * sn, y + sw * 0.85, -x * sn + z * c);
          transform.rotation.set(0, 0, activeRoll);
          transform.scale.setScalar(s);
          if (isCap) {
            transform.position.x -= Math.sin(activeRoll) * s * 0.98;
            transform.position.y += Math.cos(activeRoll) * s * 0.98;
          }
        }
        transform.updateMatrix();
        if (instances) {
          instances.setMatrixAt(index, transform.matrix);
        } else {
          meshes[index].matrix.copy(transform.matrix);
          meshes[index].matrixWorldNeedsUpdate = true;
        }
      });
      if (instances) instances.instanceMatrix.needsUpdate = true;
    }
  }

  updateBaubles(0, 0, 0);
  return updateBaubles;
}

function makeCards(random, anchorRadius, crownRadius, baseY, height, giftBounds) {
  // Keep the album order and attach each slot to the nearest clear branch.
  const front = [
    [-0.57, 7.32, 0.92, 0.59, -0.12, -0.23],
    [0.85, 6.24, 0.92, 0.54, 0.16, 0.19],
    [-1.32, 4.90, 1.53, 0.74, -0.17, -0.28],
    [0.43, 3.61, 2.44, 0.75, 0.09, 0.14],
    [2.02, 2.90, 1.54, 0.71, 0.14, 0.32],
    [-2.37, 1.35, 2.48, 0.86, -0.22, -0.23],
    [-0.14, 0.05, 3.98, 0.67, 0.18, -0.07],
    [2.96, -0.64, 2.94, 0.94, 0.14, 0.34],
    [-3.48, -1.89, 2.95, 0.88, -0.18, -0.35],
    [-1.85, -4.19, 4.59, 0.99, -0.14, -0.20],
    [2.19, -4.83, 4.70, 0.94, 0.17, 0.31],
    [0.19, -7.30, 4.08, 1.14, -0.08, 0.12],
  ];
  const back = Array.from({ length: 13 }, (_, index) => {
    const level = 0.11 + index * 0.058 + (random() - 0.5) * 0.038;
    const angle = Math.PI + Math.PI * ((index * 0.618034 + 0.12) % 1);
    const radius = anchorRadius(level, angle) * (0.81 + random() * 0.21);
    return [
      radius * Math.cos(angle), baseY + level * height, radius * Math.sin(angle),
      0.53 + random() * 0.27, (random() - 0.5) * 0.44,
      (Math.cos(angle) < 0 ? -1 : 1) * (1.08 + random() * 0.29),
    ];
  });

  const mainSlotIndices = [0, 3, 5, 7, 9, 11];
  const extraSlotMap = new Map();
  let extraRank = 0;
  for (let i = 0; i < 25; i += 1) {
    if (!mainSlotIndices.includes(i)) {
      extraSlotMap.set(i, extraRank);
      extraRank += 1;
    }
  }

  const cardBounds = [];
  const cards = [...front, ...back].map(([x, y, z, size, roll, yaw], index) => {
    const width = size * 1.25 * (index % 2 === 0 ? 1.1 : 1.2);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 672;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;

    const sideBaseHex = cardBaseColors[index % cardBaseColors.length];
    const sideBaseColor = new THREE.Color(sideBaseHex);
    const side = new THREE.MeshStandardMaterial({
      color: sideBaseHex,
      roughness: 0.88,
      metalness: 0,
      envMapIntensity: 0.13,
      transparent: true,
      opacity: 1,
    });
    const face = new THREE.MeshBasicMaterial({
      map: texture,
      color: 0xffffff,
      transparent: true,
      opacity: 1,
    });
    const cardHeight = width * 0.72 / 0.55;
    const cardDepth = width * 0.015 / 0.55;
    const geometry = new THREE.BoxGeometry(width, cardHeight, cardDepth);
    geometry.clearGroups();
    geometry.addGroup(0, 24, 0);
    geometry.addGroup(24, 12, 1);

    const card = new THREE.Mesh(geometry, [side, face]);
    const lean = 0.25 + (index % 4) * 0.045;
    const bottom = y - Math.cos(lean) * cardHeight * 0.5;
    const level = THREE.MathUtils.clamp((bottom - baseY) / height, 0, 1);
    const heading = Math.atan2(x, z);
    const bounds = new OBB(card.position, new THREE.Vector3(
      width / 2 + 0.032, cardHeight / 2 + 0.028, cardDepth / 2 + 0.075,
    ));

    for (let step = 0; ; step += 1) {
      const attempt = step % 11;
      const headingOffset = Math.ceil(attempt / 2) * (attempt % 2 ? 0.12 : -0.12);
      const angle = heading + headingOffset;
      const branch = crownRadius(level, Math.PI / 2 - angle);
      const radius = Math.max(Math.hypot(x, z), branch * 0.90)
        + Math.sin(lean) * cardHeight * 0.46 + Math.floor(step / 11) * 0.21;
      card.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      card.rotation.set(lean, angle + Math.sin(yaw - angle) * 0.23, roll * 1.22, 'YXZ');
      card.updateMatrix();
      bounds.rotation.setFromMatrix4(card.matrix);
      if (!cardBounds.some(other => bounds.intersectsOBB(other))
        && !giftBounds.some(gift => bounds.intersectsBox3(gift))) break;
    }
    cardBounds.push(bounds);

    const mainPos = mainSlotIndices.indexOf(index);
    let burstPos;
    if (mainPos !== -1) {
      const a = (mainPos / mainSlotIndices.length) * TAU;
      burstPos = new THREE.Vector3(Math.cos(a) * 11.2, ORBIT_Y, Math.sin(a) * 11.2);
    } else {
      const k = extraSlotMap.get(index);
      const ring = k < 9 ? 0 : 1;
      const n = ring === 0 ? 9 : 10;
      const m = ring === 0 ? k : k - 9;
      const a = (m / n) * TAU + (ring ? Math.PI / n : 0.3);
      const r = ring ? 21.6 : 16.4;
      burstPos = new THREE.Vector3(
        Math.cos(a) * r,
        ORBIT_Y + Math.sin(a * 3 + ring) * 0.72,
        Math.sin(a) * r,
      );
    }

    const targetOrbitW = mainPos !== -1 ? 2.75 : 2.15;
    card.userData = {
      photo: true,
      index,
      homePos: card.position.clone(),
      homeQuat: card.quaternion.clone(),
      homeWidth: width,
      homeHeight: cardHeight,
      heightNorm: THREE.MathUtils.clamp((card.position.y - baseY) / height, 0, 1),
      burstPos,
      orbitScale: targetOrbitW / width,
      isMain: mainPos !== -1,
      tilt: (((index * 7919) % 100) / 100 - 0.5) * 0.14,
      photoTexture: texture,
      faceMat: face,
      sideMat: side,
      sideBaseColor,
      washColor: new THREE.Color(0x001711),
      fw: 0,
      s: 1,
      sw: 0,
      swV: 0,
      f: 1,
      vis: 1,
      inFocus: false,
    };
    return card;
  });

  return { cards, cardBounds };
}

function sampleWarmWash(image) {
  try {
    const s = document.createElement('canvas');
    s.width = 8;
    s.height = 8;
    const ctx = s.getContext('2d');
    ctx.drawImage(image, 0, 0, 8, 8);
    const data = ctx.getImageData(0, 0, 8, 8).data;
    let r = 0;
    let g = 0;
    let b = 0;
    const count = 64;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
    }
    r = r / count / 255;
    g = g / count / 255;
    b = b / count / 255;
    // Blend with dark forest & warm candlelight gold so the room remains coherent.
    const col = new THREE.Color(r, g, b);
    const warm = new THREE.Color(0x281e12);
    return warm.lerp(col, 0.34).multiplyScalar(0.55);
  } catch {
    return new THREE.Color(0x1b2419);
  }
}

function paintFrame(card, source, title, index, paper, ink) {
  const texture = card.userData.photoTexture;
  const canvas = texture.image;
  const context = canvas.getContext('2d');
  const numLabel = String(index + 1).padStart(2, '0');

  function paint(image) {
    context.fillStyle = paper;
    context.fillRect(0, 0, 512, 672);

    // Subtle paper grain matching the warm kraft polaroid aesthetic
    context.fillStyle = 'rgba(37, 25, 14, 0.035)';
    for (let i = 0; i < 420; i += 1) {
      const gx = ((i * 7919) % 512);
      const gy = ((i * 6271) % 672);
      context.fillRect(gx, gy, 3, 3);
    }

    context.fillStyle = '#596158';
    context.fillRect(36, 36, 440, 412);
    if (image) {
      const width = Math.min(image.naturalWidth, image.naturalHeight * 440 / 412);
      const height = width * 412 / 440;
      context.drawImage(
        image,
        (image.naturalWidth - width) / 2,
        (image.naturalHeight - height) / 2,
        width,
        height,
        36,
        36,
        440,
        412,
      );
      const shade = context.createRadialGradient(256, 242, 120, 256, 242, 310);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(1, 'rgba(20,16,10,0.18)');
      context.fillStyle = shade;
      context.fillRect(36, 36, 440, 412);
    }

    context.fillStyle = ink;
    context.textBaseline = 'middle';
    context.textAlign = 'left';
    context.font = '46px "Winter Serif", "Noto Serif SC", "Songti SC", Georgia, serif';
    context.fillText(title, 40, 540, 380);

    context.fillStyle = 'rgba(37, 25, 14, 0.56)';
    context.font = '600 22px system-ui, sans-serif';
    context.fillText(`NO. ${numLabel}`, 40, 608);

    texture.needsUpdate = true;
  }

  if (card.userData.source === source && card.userData.title === title) return;
  card.userData.source = source;
  card.userData.title = title;
  paint();
  const image = new Image();
  image.onload = () => {
    if (card.userData.source === source && card.userData.title === title) {
      paint(image);
      card.userData.washColor = sampleWarmWash(image);
    }
  };
  image.src = source;
}

function makeGifts(baseY, height) {
  const boxHexes = [0x8d402f, 0x713025, 0x224938, 0x15392d];
  const boxBaseColors = boxHexes.map(h => new THREE.Color(h));
  const materials = boxHexes.map(color => new THREE.MeshStandardMaterial({
    color, roughness: 0.71, metalness: 0, envMapIntensity: 0.25,
  }));
  const satinBaseColor = new THREE.Color(0xe3b54a);
  const satin = new THREE.MeshStandardMaterial({
    color: 0xe3b54a, roughness: 0.34, metalness: 0.12, envMapIntensity: 0.34,
  });

  const blocks = [
    [-3.68, -2.76, 3.96, 1.36, 0.92, 0.99, 0.31, 0],
    [3.92, -0.23, 2.85, 1.22, 0.81, 0.88, 0.35, 2],
    [1.85, -6.28, 5.56, 1.44, 0.94, 1.04, 0.38, 0],
    [-6.94, -7.27, 2.64, 0.85, 0.76, 0.72, -0.37, 1],
    [5.53, -2.94, -0.85, 0.95, 0.67, 0.72, -0.30, 3],
    [-0.45, -4.52, -5.26, 0.86, 0.77, 0.83, 0.23, 2],
    [-2.36, -0.64, -3.79, 0.75, 0.61, 0.63, 0.53, 1],
    [1.65, 2.24, -2.88, 0.67, 0.59, 0.56, -0.42, 0],
    [5.61, -6.20, -3.86, 1.06, 0.70, 0.87, 0.54, 2],
    [-3.03, -6.81, -5.82, 0.88, 0.68, 0.76, -0.28, 3],
    [-4.86, -3.82, -2.38, 0.92, 0.63, 0.72, 0.59, 0],
  ];

  const gifts = blocks.map(([x, y, z, width, giftHeight, depth, yaw, color], index) => {
    const gift = new THREE.Group();
    const material = materials[color];
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, giftHeight, depth), material);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(width * 1.045, giftHeight * 0.15, depth * 1.045), material);
    lid.position.y = giftHeight * 0.48;
    const bandHeight = giftHeight * 1.067;
    const frontBand = new THREE.Mesh(new THREE.BoxGeometry(width * 0.15, bandHeight, depth * 1.045 + 0.014), satin);
    const sideBand = new THREE.Mesh(new THREE.BoxGeometry(width * 1.045 + 0.014, bandHeight + 0.004, depth * 0.15), satin);
    frontBand.position.y = sideBand.position.y = giftHeight * 0.029;
    const knot = new THREE.Mesh(new THREE.BoxGeometry(width * 0.19, giftHeight * 0.09, depth * 0.19), satin);
    knot.position.y = giftHeight * 0.60;
    knot.rotation.y = 0.18;
    gift.add(box, lid, frontBand, sideBand, knot);
    gift.position.set(x, y, z);
    gift.rotation.set(0.14, yaw, -0.08);

    const a = ((index + 0.5) / blocks.length) * TAU + 0.25;
    const r = 13.6 + (index % 3) * 3.1;
    const burstPos = new THREE.Vector3(
      Math.cos(a) * r,
      ORBIT_Y + Math.sin(index * 1.7) * 1.15,
      Math.sin(a) * r,
    );
    gift.userData = {
      homePos: gift.position.clone(),
      homeQuat: gift.quaternion.clone(),
      heightNorm: THREE.MathUtils.clamp((y - baseY) / height, 0, 1),
      burstPos,
      tumbleSpeed: (index % 2 === 0 ? 1 : -1) * (0.28 + (index % 4) * 0.08),
      phase: index * 0.9,
    };
    return gift;
  });

  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();

  function updateGifts(stateMix, orbitAng, dim, time) {
    const dimK = 1 - dim * 0.72;
    materials.forEach((mat, idx) => {
      mat.color.copy(boxBaseColors[idx]).multiplyScalar(dimK);
      mat.envMapIntensity = 0.25 * (1 - dim * 0.65);
    });
    satin.color.copy(satinBaseColor).multiplyScalar(dimK);
    satin.envMapIntensity = 0.34 * (1 - dim * 0.65);

    for (const gift of gifts) {
      const ud = gift.userData;
      if (stateMix <= 0.0001) {
        gift.position.copy(ud.homePos);
        gift.quaternion.copy(ud.homeQuat);
        gift.scale.setScalar(1);
      } else {
        const d = STAGGER * (1 - ud.heightNorm);
        const p = easeIO(THREE.MathUtils.clamp(stateMix * (1 + STAGGER) - d, 0, 1));
        const rr = Math.max(0.5, Math.hypot(ud.burstPos.x, ud.burstPos.z));
        const w = orbitAng * THREE.MathUtils.clamp(14 / rr, 0.55, 1.7);
        const co = Math.cos(w);
        const so = Math.sin(w);
        const bx = ud.burstPos.x * co + ud.burstPos.z * so;
        const bz = -ud.burstPos.x * so + ud.burstPos.z * co;
        const x = ud.homePos.x + (bx - ud.homePos.x) * p;
        const y = ud.homePos.y + (ud.burstPos.y - ud.homePos.y) * p;
        const z = ud.homePos.z + (bz - ud.homePos.z) * p;
        const sw = Math.sin(Math.PI * p);
        const ang = sw * 1.1;
        const c = Math.cos(ang);
        const sn = Math.sin(ang);

        gift.position.set(
          x * c + z * sn,
          y + sw * 0.85 + Math.sin(time * 0.9 + ud.phase) * 0.22 * p,
          -x * sn + z * c,
        );
        tmpEuler.set(
          0.18 * Math.sin(time * 0.6 + ud.phase),
          time * ud.tumbleSpeed + ud.phase,
          0.14 * Math.cos(time * 0.5 + ud.phase),
        );
        tmpQuat.setFromEuler(tmpEuler);
        gift.quaternion.copy(ud.homeQuat).slerp(tmpQuat, p);
        gift.scale.setScalar(1 + 0.16 * p);
      }
    }
  }

  return { gifts, updateGifts };
}

export function makeOrnaments(random, { crownRadius, photoAnchorRadius, baseY, height, supportsInstancing }) {
  const group = new THREE.Group();
  const hangings = new THREE.Group();
  const frames = new THREE.Group();
  const { gifts, updateGifts } = makeGifts(baseY, height);
  const giftBounds = gifts.map(gift => new THREE.Box3().setFromObject(gift));
  const { cards, cardBounds } = makeCards(random, photoAnchorRadius, crownRadius, baseY, height, giftBounds);
  frames.add(...cards);

  const updateBaubles = addBaubles(group, random, crownRadius, baseY, height, supportsInstancing, cardBounds, giftBounds);
  const occluders = [...cards, ...gifts.flatMap(gift => gift.children)];
  for (const mesh of occluders) mesh.layers.enable(GLOW_LAYER);
  const { star, extras: starExtras, updateStar } = makeStar(baseY + height);
  hangings.add(star, starExtras, ...gifts);
  group.add(hangings, frames);

  let currentPhotos = [];

  function applyPhoto(card, photo, index) {
    const style = getComputedStyle(document.documentElement);
    const paper = style.getPropertyValue('--photo-paper').trim() || '#a78452';
    const ink = style.getPropertyValue('--photo-ink').trim() || '#25190e';
    paintFrame(card, photo.source, photo.title, index, paper, ink);
  }

  return {
    group,
    frames,
    cards,
    star,
    starExtras,
    cardBounds,
    occluders,
    updateBaubles,
    updateGifts,
    updateStar,
    setPhotos(photos) {
      currentPhotos = photos;
      cards.forEach((card, index) => {
        if (photos[index]) applyPhoto(card, photos[index], index);
      });
    },
    updatePhoto(index, photo) {
      currentPhotos[index] = photo;
      const card = cards[index];
      if (card && photo) applyPhoto(card, photo, index);
    },
  };
}
