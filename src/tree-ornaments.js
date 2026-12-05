import * as THREE from 'three';
import { OBB } from 'three/addons/math/OBB.js';
import { GLOW_LAYER } from './tree-lighting.js';

const cardMaterials = [0x947143, 0xa78452, 0xb08a56].map(color => new THREE.MeshStandardMaterial({
  color, roughness: 0.88, metalness: 0, envMapIntensity: 0.13,
}));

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
  const star = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true }));
  star.position.y = baseY + 0.83;
  star.layers.enable(GLOW_LAYER);
  return star;
}

function addBaubles(group, random, radiusAt, baseY, height, supportsInstancing, cardBounds, giftBounds) {
  const materials = [0xcf992b, 0xd6c584, 0x9c551d, 0x9b2127, 0x177452].map((color, index) => new THREE.MeshStandardMaterial({
    color, metalness: 0.98, roughness: [0.18, 0.19, 0.21, 0.17, 0.18][index], envMapIntensity: 0.96,
  }));
  const sphere = new THREE.SphereGeometry(1, 20, 14);
  const cap = new THREE.CylinderGeometry(0.26, 0.33, 0.28, 8);
  const balls = materials.map(() => []);
  const ballBounds = new THREE.Sphere(new THREE.Vector3());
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
    balls[tone].push({ position, size, roll });
  }
  // Vary the angular offset and radial depth by row, then jitter every ornament.
  const rows = [21, 22, 24, 23, 23, 23, 23, 22, 21, 15];
  const cumulativeWeights = [0.48, 0.61, 0.72, 0.86, 1];
  rows.forEach((count, row) => {
    const offset = random() * Math.PI * 2;
    for (let index = 0; index < count; index += 1) {
      const level = 0.053 + row * 0.100 + (random() - 0.5) * 0.077;
      const angle = offset + (index + (random() - 0.5) * 0.92) * Math.PI * 2 / count;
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
  return scale => {
    for (const { entries, instances, meshes, isCap } of batches) {
      entries.forEach(({ position, roll, size }, index) => {
        transform.position.copy(position);
        transform.rotation.z = roll;
        transform.scale.setScalar(size * scale);
        if (isCap) {
          transform.position.x -= Math.sin(roll) * size * scale * 0.98;
          transform.position.y += Math.cos(roll) * size * scale * 0.98;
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
  };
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
  const cardBounds = [];
  const cards = [...front, ...back].map(([x, y, z, size, roll, yaw], index) => {
    const width = size * 1.25 * (index % 2 === 0 ? 1.1 : 1.2);
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 168;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const side = cardMaterials[index % cardMaterials.length];
    const face = new THREE.MeshBasicMaterial({ map: texture });
    const geometry = new THREE.BoxGeometry(width, width * 0.72 / 0.55, width * 0.015 / 0.55);
    geometry.clearGroups();
    geometry.addGroup(0, 24, 0);
    geometry.addGroup(24, 12, 1);
    const card = new THREE.Mesh(geometry, [side, face]);
    card.userData.photoTexture = texture;
    const lean = 0.25 + (index % 4) * 0.045;
    const bottom = y - Math.cos(lean) * geometry.parameters.height * 0.5;
    const level = THREE.MathUtils.clamp((bottom - baseY) / height, 0, 1);
    const heading = Math.atan2(x, z);
    const bounds = new OBB(card.position, new THREE.Vector3(
      width / 2 + 0.032, geometry.parameters.height / 2 + 0.028, geometry.parameters.depth / 2 + 0.075,
    ));
    for (let step = 0; ; step += 1) {
      const attempt = step % 11;
      const headingOffset = Math.ceil(attempt / 2) * (attempt % 2 ? 0.12 : -0.12);
      const angle = heading + headingOffset;
      const branch = crownRadius(level, Math.PI / 2 - angle);
      const radius = Math.max(Math.hypot(x, z), branch * 0.90)
        + Math.sin(lean) * geometry.parameters.height * 0.46 + Math.floor(step / 11) * 0.21;
      card.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      card.rotation.set(lean, angle + Math.sin(yaw - angle) * 0.23, roll * 1.22, 'YXZ');
      card.updateMatrix();
      bounds.rotation.setFromMatrix4(card.matrix);
      if (!cardBounds.some(other => bounds.intersectsOBB(other))
        && !giftBounds.some(gift => bounds.intersectsBox3(gift))) break;
    }
    cardBounds.push(bounds);
    return card;
  });
  return { cards, cardBounds };
}

function paintFrame(card, source, title, paper, ink) {
  const texture = card.userData.photoTexture;
  const canvas = texture.image;
  const context = canvas.getContext('2d');
  function paint(image) {
    context.fillStyle = paper;
    context.fillRect(0, 0, 128, 168);
    context.fillStyle = '#596158';
    context.fillRect(9, 9, 110, 103);
    if (image) {
      const width = Math.min(image.naturalWidth, image.naturalHeight * 110 / 103);
      const height = width * 103 / 110;
      context.drawImage(image, (image.naturalWidth - width) / 2, (image.naturalHeight - height) / 2,
        width, height, 9, 9, 110, 103);
    }
    context.fillStyle = ink;
    context.font = '12px system-ui, sans-serif';
    context.fillText(title, 10, 137, 108);
    texture.needsUpdate = true;
  }

  if (card.userData.source === source && card.userData.title === title) return;
  card.userData.source = source;
  card.userData.title = title;
  paint();
  const image = new Image();
  image.onload = () => {
    if (card.userData.source === source && card.userData.title === title) paint(image);
  };
  image.src = source;
}

function makeGifts() {
  const materials = [0x8d402f, 0x713025, 0x224938, 0x15392d].map(color => new THREE.MeshStandardMaterial({
    color, roughness: 0.71, metalness: 0, envMapIntensity: 0.25,
  }));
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
  return blocks.map(([x, y, z, width, height, depth, yaw, color]) => {
    const gift = new THREE.Group();
    const material = materials[color];
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(width * 1.045, height * 0.15, depth * 1.045), material);
    lid.position.y = height * 0.48;
    const bandHeight = height * 1.067;
    const frontBand = new THREE.Mesh(new THREE.BoxGeometry(width * 0.15, bandHeight, depth * 1.045 + 0.014), satin);
    const sideBand = new THREE.Mesh(new THREE.BoxGeometry(width * 1.045 + 0.014, bandHeight + 0.004, depth * 0.15), satin);
    frontBand.position.y = sideBand.position.y = height * 0.029;
    const knot = new THREE.Mesh(new THREE.BoxGeometry(width * 0.19, height * 0.09, depth * 0.19), satin);
    knot.position.y = height * 0.60;
    knot.rotation.y = 0.18;
    gift.add(box, lid, frontBand, sideBand, knot);
    gift.position.set(x, y, z);
    gift.rotation.set(0.14, yaw, -0.08);
    return gift;
  });
}

export function makeOrnaments(random, { crownRadius, photoAnchorRadius, baseY, height, supportsInstancing }) {
  const group = new THREE.Group();
  const hangings = new THREE.Group();
  const frames = new THREE.Group();
  const gifts = makeGifts();
  const giftBounds = gifts.map(gift => new THREE.Box3().setFromObject(gift));
  const { cards, cardBounds } = makeCards(random, photoAnchorRadius, crownRadius, baseY, height, giftBounds);
  frames.add(...cards);
  const scaleBaubles = addBaubles(group, random, crownRadius, baseY, height, supportsInstancing, cardBounds, giftBounds);
  const occluders = [...cards, ...gifts.flatMap(gift => gift.children)];
  for (const mesh of occluders) mesh.layers.enable(GLOW_LAYER);
  const star = makeStar(baseY + height);
  hangings.add(star, ...gifts);
  group.add(hangings, frames);

  let currentScale;
  function setScale(scale) {
    if (scale === currentScale) return;
    currentScale = scale;
    group.visible = scale > 0;
    if (!group.visible) return;
    scaleBaubles(scale);
    for (const hanging of hangings.children) hanging.scale.setScalar(scale);
  }
  setScale(1);
  return {
    group, frames, star, cardBounds, occluders, setScale,
    setPhotos(photos) {
      const style = getComputedStyle(document.documentElement);
      const paper = style.getPropertyValue('--photo-paper').trim();
      const ink = style.getPropertyValue('--photo-ink').trim();
      cards.forEach((card, index) => {
        const { source, title } = photos[index];
        paintFrame(card, source, title, paper, ink);
      });
    },
  };
}
