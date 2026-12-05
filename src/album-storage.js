const ALBUM_KEY = 'winter-album';

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('winter-keepsakes', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('albums');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadAlbum() {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction('albums').objectStore('albums').get(ALBUM_KEY);
      request.onsuccess = () => resolve(request.result ?? {});
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

export async function saveAlbum(changes) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('albums', 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      const store = transaction.objectStore('albums');
      const request = store.get(ALBUM_KEY);
      request.onsuccess = () => store.put({ ...request.result, ...changes }, ALBUM_KEY);
    });
  } finally {
    database.close();
  }
}

export async function prepareImage(file) {
  const image = new Image();
  const url = URL.createObjectURL(file);
  image.src = url;
  try {
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('无法读取照片尺寸');
    if (Math.max(image.naturalWidth, image.naturalHeight) <= 1600 && file.size <= 1_000_000
      && ['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) return file;

    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('无法处理这张照片')), 'image/webp', 0.88,
    ));
  } finally {
    URL.revokeObjectURL(url);
  }
}
