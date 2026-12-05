import {
  ArrowUpRight, Check, ChevronLeft, ChevronRight, Hand, Images, Mouse, MoveHorizontal,
  Sparkle, Sparkles, Trees, Upload, Volume2, VolumeOff, X, createElement, createIcons,
} from 'lucide';
import { loadAlbum, prepareImage, saveAlbum } from './album-storage.js';
import { createCamera } from './camera.js';
import { defaultMemories } from './memories.js';
import { createTree } from './tree.js';
import './style.css';

createIcons({
  nameAttr: 'data-icon',
  icons: { ArrowUpRight, Check, ChevronLeft, ChevronRight, Hand, Images, Mouse, MoveHorizontal, Sparkle, Sparkles,
    Trees, Upload, VolumeOff, X },
  attrs: { 'aria-hidden': 'true' },
});

const byId = (id) => document.getElementById(id);
const app = byId('app');
const stage = byId('stage');
const gallery = byId('photo-gallery');
const modeButton = byId('toggle-mode');
const viewer = byId('viewer');
const editor = byId('editor');
const editorTabs = byId('editor-tabs');
const editorForm = byId('editor-form');
const editorStatus = byId('editor-status');
const editorTitle = byId('photo-title');
const editorDescription = byId('photo-description');
const fileInput = byId('photo-file');
const saveButton = byId('save-photos');

let memories = defaultMemories.map((memory) => ({ ...memory }));
let scattered = false;
let activePhoto = 0;
let editIndex = 0;
let draft;
let dirty = new Set();
let loadingPhoto = false;
let saving = false;
let sceneAvailable = true;
const photoUrls = new Map();

function imageSource(memory) {
  const file = memory.file;
  if (!(file instanceof Blob)) return memory.image;
  if (!photoUrls.has(file)) photoUrls.set(file, URL.createObjectURL(file));
  return photoUrls.get(file);
}

function releaseUnusedUrls() {
  const filesInUse = new Set([...memories, ...(draft ?? [])].map((memory) => memory.file));
  for (const [file, url] of photoUrls) {
    if (filesInUse.has(file)) continue;
    URL.revokeObjectURL(url);
    photoUrls.delete(file);
  }
}

function applySavedAlbum(saved) {
  memories = defaultMemories.map((memory, index) => ({ ...memory, ...saved[index] }));
}

function renderGallery() {
  if (!gallery.children.length) {
    gallery.append(...memories.map((_, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'polaroid';
      const image = new Image();
      image.alt = '';
      image.decoding = 'async';
      button.append(image, document.createElement('span'));
      button.addEventListener('click', () => openViewer(index));
      return button;
    }));
  }
  const photos = memories.map((memory, index) => {
    const source = imageSource(memory);
    const [image, title] = gallery.children[index].children;
    if (image.getAttribute('src') !== source) image.src = source;
    title.textContent = memory.title;
    return { source, title: memory.title };
  });
  tree.setPhotos(photos);
}

function showPhotoFrames(progress, anchors) {
  const cards = [...gallery.children];
  if (anchors) {
    const destinations = cards.map(card => [card.offsetLeft, card.offsetTop, card.offsetWidth, card.offsetHeight]);
    const depthOrder = anchors.map((anchor, index) => ({ index, depth: anchor.depth }))
      .sort((a, b) => b.depth - a.depth);
    depthOrder.forEach(({ index }, depth) => {
      const card = cards[index];
      const [x, y, width, height] = destinations[index];
      const [topLeft, topRight, bottomLeft] = anchors[index].corners;
      const blend = (start, end) => start + (end - start) * progress;
      const a = blend((topRight[0] - topLeft[0]) / width, 1);
      const b = blend((topRight[1] - topLeft[1]) / width, 0);
      const c = blend((bottomLeft[0] - topLeft[0]) / height, 0);
      const d = blend((bottomLeft[1] - topLeft[1]) / height, 1);
      card.style.transform = `matrix(${a},${b},${c},${d},${blend(topLeft[0] - x, 0)},${blend(topLeft[1] - y, 0)})`;
      card.style.zIndex = depth + 1;
    });
  } else if (gallery.classList.contains('is-moving')) {
    cards.forEach(card => {
      card.style.removeProperty('transform');
      card.style.removeProperty('z-index');
    });
  }
  gallery.classList.toggle('is-moving', Boolean(anchors));
  gallery.classList.toggle('is-shown', Boolean(anchors) || progress === 1);
  gallery.inert = !scattered || progress !== 1;
}

const baseIntro = byId('intro-copy').cloneNode(true);
const tree = createTree(byId('scene'), (available) => {
  sceneAvailable = available;
  byId('scene-note').hidden = available;
  if (!available) showPhotoFrames(Number(scattered), null);
}, showPhotoFrames);
const message = byId('message');
let messageTimer;

function showMessage(text) {
  clearTimeout(messageTimer);
  message.textContent = text;
  message.hidden = false;
  messageTimer = setTimeout(() => { message.hidden = true; }, 4800);
}

function setScattered(next) {
  if (next === scattered) return;
  scattered = next;
  app.dataset.state = scattered ? 'scatter' : 'tree';
  if (!scattered) gallery.inert = true;
  if (!sceneAvailable) showPhotoFrames(Number(scattered), null);
  tree.setScattered(scattered);
  modeButton.setAttribute('aria-pressed', scattered);
  modeButton.querySelector('span').textContent = scattered ? '聚合圣诞树' : '散开星光';
  byId('mode-label').textContent = scattered ? '粒子散落态' : '圣诞树聚合态';
  if (scattered) {
    byId('intro-copy').textContent = `星光里藏着 ${memories.length} 张拍立得。点一张，打开它的故事。`;
  } else {
    byId('intro-copy').replaceChildren(...baseIntro.cloneNode(true).childNodes);
  }
  if (!scattered && viewer.open) viewer.close();
}

function showPhoto(index) {
  activePhoto = (index + memories.length) % memories.length;
  const memory = memories[activePhoto];
  byId('viewer-image').src = imageSource(memory);
  byId('viewer-image').alt = memory.title;
  byId('viewer-index').textContent = `${activePhoto + 1} / ${memories.length}`;
  byId('viewer-title').textContent = memory.title;
  byId('viewer-description').textContent = memory.description;
}

function openViewer(index) {
  showPhoto(index);
  if (!viewer.open) viewer.showModal();
}

function renderEditor() {
  const selected = draft[editIndex];
  byId('editor-image').src = imageSource(selected);
  editorTitle.value = selected.title;
  editorDescription.value = selected.description;
  for (const [index, button] of Array.from(editorTabs.children).entries()) {
    button.setAttribute('aria-pressed', index === editIndex);
    button.firstElementChild.src = imageSource(draft[index]);
  }
}

const albumReady = loadAlbum().then((saved) => {
  applySavedAlbum(saved);
  renderGallery();
}).catch(() => {
  // The default album remains viewable even when browser storage is unavailable.
});
renderGallery();

byId('edit-button').addEventListener('click', async () => {
  await albumReady;
  if (editor.open) return;
  draft = memories.map((memory) => ({ ...memory }));
  dirty = new Set();
  editIndex = 0;
  editorStatus.textContent = '';
  editorTabs.replaceChildren(...draft.map((_, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `相框 ${index + 1}`);
    const image = new Image();
    image.alt = '';
    button.append(image);
    button.addEventListener('click', () => {
      editIndex = index;
      renderEditor();
    });
    return button;
  }));
  renderEditor();
  editor.showModal();
});

for (const [input, field] of [[editorTitle, 'title'], [editorDescription, 'description']]) {
  input.addEventListener('input', () => {
    draft[editIndex][field] = input.value;
    dirty.add(editIndex);
  });
}

fileInput.addEventListener('change', async () => {
  const [file] = fileInput.files;
  fileInput.value = '';
  if (!file || !draft || loadingPhoto || saving) return;
  const currentDraft = draft;
  const index = editIndex;
  loadingPhoto = true;
  saveButton.disabled = true;
  fileInput.disabled = true;
  editorStatus.textContent = '正在处理照片…';
  try {
    const processed = await prepareImage(file);
    if (currentDraft !== draft) return;
    draft[index].file = processed;
    dirty.add(index);
    editorStatus.textContent = '';
    renderEditor();
    releaseUnusedUrls();
  } catch {
    if (currentDraft === draft) editorStatus.textContent = '无法读取这张照片，请试试 JPG、PNG 或 WebP。';
  } finally {
    loadingPhoto = false;
    saveButton.disabled = false;
    fileInput.disabled = false;
  }
});

editorForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (loadingPhoto || saving) return;
  const emptyIndex = draft.findIndex((memory) => !memory.title.trim());
  if (emptyIndex !== -1) {
    editIndex = emptyIndex;
    renderEditor();
    editorStatus.textContent = '请填写这个相框的照片标题。';
    editorTitle.focus();
    return;
  }
  if (!dirty.size) {
    editor.close();
    return;
  }
  const changes = Object.fromEntries(Array.from(dirty, (index) => {
    const { title, description, file } = draft[index];
    return [index, { title: title.trim(), description: description.trim(), file }];
  }));
  saving = true;
  const inputs = [saveButton, fileInput, editorTitle, editorDescription, ...editorTabs.children];
  inputs.forEach((input) => { input.disabled = true; });
  editorStatus.textContent = '正在保存…';
  try {
    await saveAlbum(changes);
    for (const [index, change] of Object.entries(changes)) {
      memories[index] = { ...memories[index], ...change };
    }
    renderGallery();
    editor.close();
    setScattered(true);
    showMessage('相册已保存');
  } catch {
    editorStatus.textContent = '保存失败，请确认浏览器允许此页面存储数据后重试。';
  } finally {
    saving = false;
    inputs.forEach((input) => { input.disabled = false; });
  }
});

editor.addEventListener('close', () => {
  draft = undefined;
  releaseUnusedUrls();
});
editor.addEventListener('cancel', (event) => {
  if (loadingPhoto || saving) event.preventDefault();
});

for (const dialog of [viewer, editor]) {
  function closeDialog() {
    if (dialog === viewer || (!loadingPhoto && !saving)) dialog.close();
  }
  dialog.querySelector('[data-close]').addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog();
  });
}

byId('previous-photo').addEventListener('click', () => showPhoto(activePhoto - 1));
byId('next-photo').addEventListener('click', () => showPhoto(activePhoto + 1));
viewer.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') showPhoto(activePhoto + 1);
  if (event.key === 'ArrowLeft') showPhoto(activePhoto - 1);
});
modeButton.addEventListener('click', () => setScattered(!scattered));

let pointer;
let lastTap;
stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || pointer || event.target.closest('button')) return;
  stage.setPointerCapture(event.pointerId);
  pointer = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
});
stage.addEventListener('pointermove', (event) => {
  if (event.pointerId !== pointer?.id) return;
  const dx = event.clientX - pointer.x;
  const dy = event.clientY - pointer.y;
  pointer.moved ||= Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) > 8;
  if (pointer.moved) tree.rotate(dx, dy);
  pointer.x = event.clientX;
  pointer.y = event.clientY;
});
stage.addEventListener('pointerup', (event) => {
  if (event.pointerId !== pointer?.id) return;
  const finished = pointer;
  pointer = undefined;
  if (finished.moved) {
    lastTap = undefined;
    return;
  }
  const now = performance.now();
  if (lastTap && now - lastTap.time < 325 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 32) {
    lastTap = undefined;
    setScattered(!scattered);
  } else {
    lastTap = { time: now, x: event.clientX, y: event.clientY };
  }
});
stage.addEventListener('lostpointercapture', (event) => {
  if (pointer?.id === event.pointerId) pointer = undefined;
});
if (window.matchMedia('(pointer: coarse)').matches) byId('toggle-hint').textContent = '轻触场景两次';

const music = byId('music');
const musicButton = byId('music-button');
function syncMusic() {
  const playing = !music.paused;
  musicButton.setAttribute('aria-pressed', playing);
  musicButton.setAttribute('aria-label', playing ? '暂停音乐' : '播放音乐');
  musicButton.title = playing ? '暂停音乐' : '播放音乐';
  musicButton.replaceChildren(createElement(playing ? Volume2 : VolumeOff, { 'aria-hidden': 'true' }));
}

musicButton.addEventListener('click', async () => {
  if (!music.paused) {
    music.pause();
    return;
  }
  try {
    await music.play();
  } catch {
    showMessage('音乐暂时无法播放，请稍后重试。');
  }
});
music.addEventListener('play', syncMusic);
music.addEventListener('pause', syncMusic);

const cameraButton = byId('camera-button');
let cameraOn = false;
function setCameraState(active) {
  cameraOn = active;
  cameraButton.setAttribute('aria-pressed', active);
  cameraButton.setAttribute('aria-label', active ? '关闭手势' : '启用手势');
  cameraButton.title = active ? '关闭手势' : '启用手势';
}

function closestPhoto(x, y) {
  const bounds = stage.getBoundingClientRect();
  const point = { x: bounds.left + x * bounds.width, y: bounds.top + y * bounds.height };
  let nearestIndex = 0;
  let minDistance = Infinity;
  Array.from(gallery.children).forEach((card, index) => {
    const cardBounds = card.getBoundingClientRect();
    const distance = Math.hypot(point.x - cardBounds.left - cardBounds.width / 2, point.y - cardBounds.top - cardBounds.height / 2);
    if (distance >= minDistance) return;
    minDistance = distance;
    nearestIndex = index;
  });
  return nearestIndex;
}

const camera = createCamera(byId('gesture-video'), (hand) => {
  if (editor.open) return;
  if (hand.action === 'tree') setScattered(false);
  if (hand.action === 'scatter') setScattered(true);
  if (hand.action === 'photo' && !gallery.inert && !viewer.open) openViewer(closestPhoto(hand.x, hand.y));
}, () => {
  setCameraState(false);
  showMessage('手势识别已断开，请重新开启。');
});

cameraButton.addEventListener('click', async () => {
  if (cameraOn) {
    camera.stop();
    setCameraState(false);
    return;
  }
  cameraButton.disabled = true;
  showMessage('正在开启摄像头并加载手势识别…');
  try {
    if (await camera.start()) {
      setCameraState(true);
      showMessage('张开手掌散开 · 握拳聚合 · 捏合查看照片');
    }
  } catch (error) {
    const permissionDenied = error.name === 'NotAllowedError' || error.name === 'SecurityError';
    showMessage(permissionDenied ? '摄像头权限未开启，可以继续触控操作。' : '手势暂时无法启用，可以继续触控操作。');
  } finally {
    cameraButton.disabled = false;
  }
});
window.addEventListener('pagehide', () => {
  camera.stop();
  setCameraState(false);
});
