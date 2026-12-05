import {
  Check, Trees, Upload, X, createIcons,
} from 'lucide';
import { loadAlbum, prepareImage, saveAlbum } from './album-storage.js';
import { createCamera } from './camera.js';
import { defaultMemories } from './memories.js';
import { createTree } from './tree.js';
import './style.css';

createIcons({
  nameAttr: 'data-icon',
  icons: { Check, Trees, Upload, X },
  attrs: { 'aria-hidden': 'true' },
});

const $ = (sel) => document.querySelector(sel);
const byId = (id) => document.getElementById(id);

const sceneEl = byId('scene');
const intro = byId('intro');
const enterBtn = byId('enter');
const enterGestureBtn = byId('enterGesture');
const editBtn = byId('edit-button');
const gestureBtn = byId('camera-button');
const musicBtn = byId('music-button');
const stateBtn = byId('state-button');
const autoBtn = byId('auto-button');
const toastEl = byId('toast');
const cameraBox = byId('cameraBox');
const camVideo = byId('gesture-video');
const camStateEl = byId('camState');
const camProgEl = byId('camProg');
const handcursorEl = byId('handcursor');
const focusInfo = byId('focusInfo');
const focusIdx = byId('focusIdx');
const prevBtn = byId('prevBtn');
const nextBtn = byId('nextBtn');
const closeBtn = byId('closeBtn');
const railEl = byId('rail');
const statusEl = byId('status');
const hintEl = byId('hint');
const memoEl = byId('memo');
const memoNote = byId('memoNote');

const editor = byId('editor');
const editorTabs = byId('editor-tabs');
const editorForm = byId('editor-form');
const editorStatus = byId('editor-status');
const editorTitle = byId('photo-title');
const editorDescription = byId('photo-description');
const fileInput = byId('photo-file');
const saveButton = byId('save-photos');
const music = byId('music');

const PHOTO_COUNT = defaultMemories.length;
const MAIN_INDICES = [0, 3, 5, 7, 9, 11];
const NOTE_PLACEHOLDER = '点击文字，写下这一刻。';

let memories = defaultMemories.map((memory) => ({ ...memory }));
let selected = -1;
let stateTarget = 0;
let editing = false;
let editIndex = 0;
let draft;
let dirty = new Set();
let loadingPhoto = false;
let saving = false;
let sceneAvailable = true;
const photoUrls = new Map();

function say(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(say.t);
  say.t = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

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

const tree = createTree(sceneEl, (available) => {
  sceneAvailable = available;
  byId('scene-note').hidden = available;
});

function syncPhotos() {
  const photos = memories.map((memory) => ({
    source: imageSource(memory),
    title: memory.title,
  }));
  tree.setPhotos(photos);
}

const albumReady = loadAlbum().then((saved) => {
  applySavedAlbum(saved);
  syncPhotos();
  if (selected >= 0) fillMemo(selected, false);
}).catch(() => {
  // Default album remains viewable even when browser storage is unavailable.
});
syncPhotos();

// ───────── Rail & Status & Hints ─────────
const photoNumber = (i) => String(i + 1).padStart(2, '0');
const photoTotal = () => String(PHOTO_COUNT).padStart(2, '0');
const dots = [];

for (let i = 0; i < PHOTO_COUNT; i += 1) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'dot';
  b.setAttribute('aria-label', `回忆 ${photoNumber(i)}`);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    autoStop();
    selectPhoto(selected === i ? -1 : i);
  });
  railEl.appendChild(b);
  dots.push(b);
}

const HINTS = {
  tree: ['拖动旋转', '滚轮缩放', '点击照片聚焦', '点击空白展开'],
  orbit: ['拖动旋转', '滚轮缩放', '点击照片聚焦', '点击空白合拢'],
  focus: ['← → 切换照片', '点击文字编辑（Esc / 点空白保存）', 'Esc 返回'],
};

function updateHint() {
  const k = selected >= 0 ? 'focus' : stateTarget ? 'orbit' : 'tree';
  if (updateHint.k === k) return;
  updateHint.k = k;
  hintEl.classList.add('swap');
  clearTimeout(updateHint.t);
  clearTimeout(updateHint.d);
  updateHint.t = setTimeout(() => {
    hintEl.innerHTML = HINTS[k].map((x) => `<span>${x}</span>`).join('<b>·</b>');
    hintEl.classList.remove('swap', 'dim');
    updateHint.d = setTimeout(() => hintEl.classList.add('dim'), 9000);
  }, 240);
}
updateHint.k = 'tree';

function setStatus() {
  statusEl.textContent = selected >= 0
    ? `MEMORY ${photoNumber(selected)} / ${photoTotal()}`
    : `${stateTarget ? 'ORBIT' : 'TREE'} / MEMORY 01—${photoTotal()}`;
}

function setState(v) {
  const next = v ? 1 : 0;
  stateTarget = next;
  tree.setState(next);
  stateBtn.textContent = next ? '合拢' : '展开';
  stateBtn.classList.toggle('active', Boolean(next));
  if (next && selected >= 0) selectPhoto(-1);
  setStatus();
  updateHint();
}

function toggleState() {
  setState(stateTarget < 0.5 ? 1 : 0);
}
stateBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  autoStop();
  toggleState();
});

// ───────── Focus Memo & Inline Editing ─────────
function typeInto(el, text, step, delay, dur) {
  el.textContent = '';
  const frag = document.createDocumentFragment();
  let k = 0;
  for (const ch of text) {
    const sp = document.createElement('span');
    sp.className = 'ch';
    sp.textContent = ch;
    sp.style.animationDelay = `${delay + k * step}ms`;
    if (dur) sp.style.animationDuration = `${dur}ms`;
    frag.appendChild(sp);
    k += 1;
  }
  el.appendChild(frag);
}

function fillMemo(i, anim = true) {
  const m = memories[i];
  if (!m) return;
  const noteText = m.description?.trim() || NOTE_PLACEHOLDER;
  const isEmpty = !m.description?.trim();
  memoNote.classList.toggle('is-empty', isEmpty);

  if (!anim) {
    memoNote.textContent = noteText;
    return;
  }
  const n = [...noteText].length;
  const step = autoOn
    ? Math.min(48, Math.max(2, 900 / Math.max(n, 1)))
    : Math.min(48, Math.max(2, 1400 / Math.max(n, 1)));
  const dur = n > 200 ? 440 : 680;
  typeInto(memoNote, noteText, step, autoOn ? 140 : 280, dur);
}

function setEdit(v) {
  editing = v;
  if (v && selected >= 0) {
    const m = memories[selected];
    memoNote.textContent = m.description || '';
    memoNote.classList.remove('is-empty');
  }
  memoNote.contentEditable = v ? 'true' : 'false';
  if (v) {
    memoNote.focus();
    const range = document.createRange();
    range.selectNodeContents(memoNote);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

async function finishEdit() {
  if (!editing) return;
  const i = selected;
  const m = memories[i];
  if (i >= 0 && m) {
    const nextDesc = memoNote.innerText.replace(/\r\n/g, '\n').trim().slice(0, 2000);
    m.description = nextDesc;
    fillMemo(i, false);
    try {
      await saveAlbum({
        [i]: { title: m.title, description: nextDesc, file: m.file },
      });
      say('文字已保存');
    } catch {
      say('保存失败，当前浏览器的存储不可用');
    }
  }
  setEdit(false);
}

memoNote.title = '点击编辑';
memoNote.addEventListener('click', (e) => {
  e.stopPropagation();
  autoStop();
  if (selected >= 0 && !editing) setEdit(true);
});

memoEl.addEventListener('focusout', (e) => {
  if (editing && !memoEl.contains(e.relatedTarget)) {
    setTimeout(finishEdit, 0);
  }
});

function selectPhoto(i) {
  if (i >= 0 && !memories[i]) return;
  if (editing) finishEdit();
  selected = i;
  tree.selectPhoto(i);
  document.body.classList.toggle('focus', i >= 0);
  setStatus();
  updateHint();
  dots.forEach((d, k) => d.classList.toggle('on', k === i));
  if (i < 0) {
    focusInfo.classList.remove('show');
    return;
  }
  focusIdx.textContent = `${photoNumber(i)} / ${photoTotal()}`;
  fillMemo(i, true);
  focusInfo.classList.add('show');
}

function stepPhoto(delta) {
  if (selected < 0) return;
  selectPhoto((selected + delta + PHOTO_COUNT) % PHOTO_COUNT);
}

prevBtn.addEventListener('click', (e) => { e.stopPropagation(); autoStop(); stepPhoto(-1); });
nextBtn.addEventListener('click', (e) => { e.stopPropagation(); autoStop(); stepPhoto(1); });
closeBtn.addEventListener('click', (e) => { e.stopPropagation(); autoStop(); selectPhoto(-1); });

// ───────── Scene Pointer / Wheel / Keyboard / Drag-Drop ─────────
let pd = { x: 0, y: 0, lastX: 0, lastY: 0, moved: false, down: false };

sceneEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || editor.open) return;
  pd = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false, down: true };
  sceneEl.setPointerCapture?.(e.pointerId);
});

sceneEl.addEventListener('pointermove', (e) => {
  if (pd.down && e.buttons) {
    if (Math.hypot(e.clientX - pd.x, e.clientY - pd.y) > 5) pd.moved = true;
    if (pd.moved) {
      tree.drag(e.clientX - pd.lastX, e.clientY - pd.lastY);
    }
    pd.lastX = e.clientX;
    pd.lastY = e.clientY;
    tree.setPointer(e.clientX, e.clientY, false);
  } else {
    tree.setPointer(e.clientX, e.clientY, e.pointerType === 'mouse');
  }
});

sceneEl.addEventListener('pointerleave', () => {
  tree.setPointer(window.innerWidth * 0.5, window.innerHeight * 0.5, false);
});

sceneEl.addEventListener('pointerup', (e) => {
  if (!pd.down) return;
  pd.down = false;
  if (pd.moved) {
    tree.endDrag();
    return;
  }
  const idx = tree.hitPhoto(e.clientX, e.clientY);
  if (idx >= 0) {
    selectPhoto(selected === idx ? -1 : idx);
    return;
  }
  if (selected >= 0) selectPhoto(-1);
  else toggleState();
});

sceneEl.addEventListener('wheel', (e) => {
  if (editor.open) return;
  e.preventDefault();
  tree.zoom(e.deltaY);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.target && e.target.isContentEditable) {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
      e.preventDefault();
      finishEdit();
    }
    return;
  }
  if (editor.open) return;
  if (document.body.contains(intro)) {
    if (e.key === 'Enter') start();
    return;
  }
  if (e.key === 'ArrowRight') stepPhoto(1);
  else if (e.key === 'ArrowLeft') stepPhoto(-1);
  else if (e.key === 'Escape') selectPhoto(-1);
  else if (e.key === ' ' && e.target === document.body) {
    e.preventDefault();
    toggleState();
  }
});

let dropBatch = 0;
async function handleDroppedFiles(fileList) {
  const files = Array.from(fileList).filter((f) => f.type.startsWith('image/')).slice(0, PHOTO_COUNT);
  if (!files.length) return;
  const batch = ++dropBatch;
  say('正在处理拖入的照片…');
  try {
    const processed = await Promise.all(files.map(async (f) => ({
      file: await prepareImage(f),
      title: f.name.replace(/\.[^.]+$/, '').slice(0, 32) || '冬日留影',
    })));
    if (batch !== dropBatch) return;
    const changes = {};
    processed.forEach((item, i) => {
      memories[i] = { ...memories[i], title: item.title, file: item.file };
      changes[i] = { title: memories[i].title, description: memories[i].description, file: item.file };
    });
    await saveAlbum(changes);
    syncPhotos();
    releaseUnusedUrls();
    if (selected >= 0) fillMemo(selected, false);
    say(`已替换 ${processed.length} 张照片并保存`);
  } catch {
    say('部分照片无法读取，请尝试 JPG、PNG 或 WebP');
  }
}

window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types?.includes('Files')) {
    e.preventDefault();
    document.body.classList.add('dropping');
  }
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dropping');
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dropping');
  if (e.dataTransfer?.files?.length) {
    autoStop();
    handleDroppedFiles(e.dataTransfer.files);
  }
});

// ───────── Music ─────────
function syncMusic() {
  const playing = !music.paused;
  musicBtn.classList.toggle('active', playing);
  musicBtn.textContent = playing ? '音乐 · 开' : '音乐';
  musicBtn.setAttribute('aria-pressed', playing);
}

async function setMusic(wantPlay) {
  if (!wantPlay) {
    music.pause();
    return;
  }
  if (!music.paused) return;
  try {
    await music.play();
  } catch {
    // Autoplay policy may block audio until explicit click; ignore silently on intro
  }
}

musicBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  if (!music.paused) {
    music.pause();
    return;
  }
  try {
    await music.play();
  } catch {
    say('音乐暂时无法播放，请稍后重试');
  }
});
music.addEventListener('play', syncMusic);
music.addEventListener('pause', syncMusic);

// ───────── Cinematic Autoplay Director ─────────
const BPM = 124;
const BAR = (60 / BPM) * 4;
let autoOn = false;
let autoTok = 0;

function autoStop() {
  if (!autoOn) return;
  autoOn = false;
  autoTok += 1;
  tree.setAutoMode(false, 2.4);
  document.body.classList.remove('autoplay');
  autoBtn.classList.remove('active');
  autoBtn.textContent = '自动播放';
  updateHint.k = null;
  updateHint();
}

async function autoStart(opening = false) {
  if (autoOn) return;
  autoOn = true;
  const tok = ++autoTok;
  const ok = () => tok === autoTok;

  document.body.classList.add('autoplay');
  autoBtn.classList.add('active');
  autoBtn.textContent = '自动播放中';
  tree.setAutoMode(true, BAR * 2);

  if (opening) {
    tree.prepareOpening();
    stateTarget = 0;
    stateBtn.textContent = '展开';
    stateBtn.classList.remove('active');
    setStatus();
  } else if (stateTarget) {
    setState(0);
  }
  selectPhoto(-1);

  const t0 = performance.now() / 1000 + 0.1;
  const waitBar = async (bar) => {
    const ms = (t0 + bar * BAR - performance.now() / 1000) * 1000;
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  };

  for (let cyc = 0; ok(); cyc += 1) {
    const order = MAIN_INDICES.map((_, i) => MAIN_INDICES[(i + cyc * 2) % MAIN_INDICES.length]);
    const B = cyc * 16;
    const cue = async (c, fn, kick = 1, dolly, pulseAmt = 0.6) => {
      await waitBar(B + c);
      if (!ok()) return false;
      fn();
      tree.triggerCue(kick, dolly, pulseAmt);
      return true;
    };

    if (!await cue(0, () => {}, 0, 0, 0)) return;
    if (!await cue(2, () => selectPhoto(order[0]), 2.0, undefined, 1.5)) return;
    if (!await cue(3, () => selectPhoto(order[1]), 1.1)) return;
    if (!await cue(4, () => selectPhoto(order[2]), 1.1)) return;
    if (!await cue(5, () => selectPhoto(-1), 0.6, 1.4)) return;
    if (!await cue(6, () => setState(1), 0.6, 1.8)) return;
    if (!await cue(8, () => selectPhoto(order[3]), 1.8, -1.1, 1.3)) return;
    if (!await cue(9, () => selectPhoto(order[4]), 1.1)) return;
    if (!await cue(10, () => selectPhoto(order[5]), 1.1)) return;
    if (!await cue(11, () => selectPhoto(-1), 0.8, 2.4)) return;
    if (!await cue(13, () => setState(0), 0.4, 0.4)) return;
    if (!await cue(15, () => {}, 0, 0, 0)) return;
  }
}

autoBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (autoOn) autoStop();
  else autoStart(false);
});

window.addEventListener('pointerdown', (e) => {
  if (e.target !== autoBtn && !document.body.contains(intro)) autoStop();
}, true);

window.addEventListener('keydown', (e) => {
  if (!autoOn || document.body.contains(intro)) return;
  autoStop();
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}, true);

window.addEventListener('wheel', autoStop, { passive: true, capture: true });

// ───────── Intro ─────────
function start(withAutoplay = true) {
  if (!document.body.contains(intro)) return;
  intro.style.transition = 'opacity 0.9s ease';
  intro.style.opacity = '0';
  intro.style.pointerEvents = 'none';
  setTimeout(() => intro.remove(), 950);
  document.body.classList.add('ready');
  tree.markStarted();
  setMusic(true);
  if (withAutoplay) {
    autoStart(true);
    setTimeout(() => {
      if (autoOn) hintEl.classList.add('dim');
    }, 11000);
  }
}

enterBtn.addEventListener('click', () => start(true));
enterGestureBtn.addEventListener('click', async () => {
  start(false);
  await toggleGesture();
});

[editBtn, gestureBtn, musicBtn, stateBtn, autoBtn].forEach((b) => {
  b.addEventListener('pointerenter', () => hintEl.classList.remove('dim'));
});

// ───────── Hand Tracking ─────────
const GESTURE_LABELS = {
  open: '张手 · 展开',
  fist: '握拳 · 合拢',
  pinch: '捏合 · 选择',
  neutral: '识别中…',
};
let cameraOn = false;

function setCameraUI(active) {
  cameraOn = active;
  gestureBtn.classList.toggle('active', active);
  gestureBtn.textContent = active ? '手势 · 开' : '手势';
  gestureBtn.setAttribute('aria-pressed', active);
  cameraBox.style.display = active ? 'block' : 'none';
  if (!active) {
    handcursorEl.style.display = 'none';
    camProgEl.style.width = '0%';
    tree.setHandRotation(0);
  }
}

const camera = createCamera(camVideo, (hand) => {
  if (editor.open) return;
  if (!hand.detected) {
    handcursorEl.style.display = 'none';
    camStateEl.textContent = '未检测到手';
    camProgEl.style.width = '0%';
    return;
  }
  handcursorEl.style.display = 'block';
  handcursorEl.style.left = `${hand.cursorX * 100}%`;
  handcursorEl.style.top = `${hand.cursorY * 100}%`;
  camStateEl.textContent = GESTURE_LABELS[hand.stableGesture] || '';
  camProgEl.style.width = `${hand.confidence * 100}%`;

  if (hand.firedGesture) {
    autoStop();
    if (hand.firedGesture === 'open' && selected < 0) setState(1);
    else if (hand.firedGesture === 'fist') {
      if (selected >= 0) selectPhoto(-1);
      else setState(0);
    } else if (hand.firedGesture === 'pinch') {
      if (selected >= 0) selectPhoto(-1);
      else {
        const idx = tree.nearestProjectedPhoto(hand.cursorX * 2 - 1, -(hand.cursorY * 2 - 1));
        if (idx >= 0) selectPhoto(idx);
      }
    }
  }

  if (hand.stableGesture === 'open' && selected < 0) {
    tree.setHandRotation((hand.palmX - 0.5) * 1.45);
  }
  if (selected >= 0 && hand.swipeDir) {
    autoStop();
    stepPhoto(hand.swipeDir);
  }
}, () => {
  setCameraUI(false);
  say('手势识别已断开，请重新开启');
});

async function toggleGesture() {
  if (cameraOn) {
    camera.stop();
    setCameraUI(false);
    return;
  }
  gestureBtn.disabled = true;
  say('正在开启摄像头并加载手势识别…');
  try {
    if (await camera.start()) {
      setCameraUI(true);
      say('张手展开 · 握拳合拢 · 捏合选择 · 聚焦时左右挥手切换');
    }
  } catch (error) {
    const permissionDenied = error.name === 'NotAllowedError' || error.name === 'SecurityError';
    say(permissionDenied ? '摄像头权限未开启，可继续触控操作' : '手势暂时无法启用，可继续触控操作');
  } finally {
    gestureBtn.disabled = false;
  }
}

gestureBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  autoStop();
  toggleGesture();
});

window.addEventListener('pagehide', () => {
  camera.stop();
  setCameraUI(false);
});

// ───────── Album Editor Dialog (kept intact) ─────────
function renderEditor() {
  const current = draft[editIndex];
  byId('editor-image').src = imageSource(current);
  editorTitle.value = current.title;
  editorDescription.value = current.description;
  for (const [index, button] of Array.from(editorTabs.children).entries()) {
    button.setAttribute('aria-pressed', index === editIndex);
    button.firstElementChild.src = imageSource(draft[index]);
  }
}

editBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  autoStop();
  await albumReady;
  if (editor.open) return;
  draft = memories.map((memory) => ({ ...memory }));
  dirty = new Set();
  editIndex = selected >= 0 ? selected : 0;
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
    syncPhotos();
    if (selected >= 0) fillMemo(selected, false);
    editor.close();
    say('相册已保存');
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

editor.querySelector('[data-close]').addEventListener('click', () => {
  if (!loadingPhoto && !saving) editor.close();
});
editor.addEventListener('click', (event) => {
  if (event.target === editor && !loadingPhoto && !saving) editor.close();
});
