'use strict';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const BLANK = null;

// ---------- storage: whole book files live in IndexedDB on the iPad ----------
const openDatabase = () => new Promise((resolve, reject) => {
  const request = indexedDB.open('bookshelf', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('books', { keyPath: 'code' });
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
let database = openDatabase();

async function store(mode, action) {
  try {
    return await transact(await database, mode, action);
  } catch (error) {
    console.warn('Opening the book store again:', error);
    database = openDatabase();
    return transact(await database, mode, action);
  }
}

function transact(db, mode, action) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('books', mode);
    const request = action(transaction.objectStore('books'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

async function parseBook(file) {
  const start = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (String.fromCharCode(...start.slice(0, 4)) !== 'MBK1') throw new Error('not a book file');
  const length = new DataView(start.buffer).getUint32(4, true);
  const header = JSON.parse(await file.slice(8, 8 + length).text());
  return { ...header, data: 8 + length, file };
}

const imageBlob = (book, [offset, length]) =>
  book.file.slice(book.data + offset, book.data + offset + length, 'image/jpeg');

/**
 * The open book is copied into memory. Safari can lose its hold on a file kept in IndexedDB while the app
 * is away, and then no picture in it will load until the app is restarted.
 */
async function loadBook(code, retry = true) {
  const record = await store('readonly', (s) => s.get(code));
  try {
    record.file = new Blob([await record.file.arrayBuffer()]);
  } catch (error) {
    if (!retry) throw error;
    console.warn('Reading the book again:', code, error);
    database = openDatabase();
    return loadBook(code, false);
  }
  return record;
}

let recoveredAt = 0;

/** A picture that fails to load means its file has gone stale: fetch everything afresh. */
async function recover() {
  if (Date.now() - recoveredAt < 5000) return;
  recoveredAt = Date.now();
  database = openDatabase();
  if ($('reader').hidden) return; // the shelf says which book is damaged
  book = { ...await loadBook(book.code), page: book.page };
  urls.forEach(URL.revokeObjectURL);
  urls.clear();
  setMode();
  position = Math.min(position, views.length - 1);
  render();
  if (!$('colouring').hidden) layPaper();
}

document.addEventListener('error', (event) => {
  if (event.target.tagName === 'IMG') recover().catch((error) => console.warn('Pictures could not be reloaded:', error));
}, true);

// ---------- shelf ----------
let shelfUrls = [];

async function showShelf() {
  const books = await store('readonly', (s) => s.getAll());
  books.sort((a, b) => a.series.localeCompare(b.series) || a.title.localeCompare(b.title));
  shelfUrls.forEach(URL.revokeObjectURL);
  shelfUrls = [];
  const container = $('books');
  container.textContent = '';
  let row, series;
  for (const book of books) {
    if (book.series !== series) {
      series = book.series;
      const heading = document.createElement('h2');
      heading.textContent = series;
      row = document.createElement('div');
      row.className = 'row';
      container.append(heading, row);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'book';
    const cover = new Image();
    cover.src = URL.createObjectURL(imageBlob(book, book.front));
    cover.alt = '';
    shelfUrls.push(cover.src);
    button.append(cover, book.title);
    cover.onerror = () => showLost(book);
    button.onclick = async () => {
      if ($('shelf').classList.contains('editing')) return removeBook(book);
      try {
        openBook(await loadBook(book.code));
      } catch (error) {
        console.warn('This book cannot be read:', book.code, error);
        showLost(book);
      }
    };
    row.append(button);
  }
  $('empty').hidden = books.length > 0;
  $('edit').hidden = books.length === 0;
}

function showLost(book) {
  $('status').textContent = `"${book.title}" has lost its pictures. Remove it, then add its file again.`;
}

async function removeBook(book) {
  if (!confirm(`Remove "${book.title}" from this iPad?`)) return;
  await store('readwrite', (s) => s.delete(book.code));
  await showShelf();
}

$('edit').onclick = () => {
  const editing = $('shelf').classList.toggle('editing');
  $('edit').textContent = editing ? 'Done' : 'Remove books';
};

$('files').onchange = async (event) => {
  const files = [...event.target.files];
  const failed = [];
  navigator.storage?.persist?.();
  for (const [index, file] of files.entries()) {
    $('status').textContent = `Adding ${index + 1} of ${files.length}: ${file.name}`;
    try {
      const book = await parseBook(file);
      // Copied into memory first: a picked file may only point at iCloud.
      book.file = new Blob([await file.arrayBuffer()]);
      await store('readwrite', (s) => s.put(book));
    } catch (error) {
      console.error(file.name, error);
      failed.push(`${file.name} (${error?.message ?? 'could not be saved'})`);
    }
  }
  event.target.value = '';
  $('status').textContent = failed.length ? `Could not add: ${failed.join(', ')}` : '';
  await showShelf();
};

// ---------- reader ----------
let book, views, position, turning = false, wakeLock, updateReady = false;
let twoPages = localStorage.getItem('twoPages') !== 'no';
const urls = new Map();

/** Each view is [left, right] in two-page mode, or [page] in one-page mode. */
function buildViews() {
  if (!twoPages) {
    return [[book.front], ...book.pages.filter((p) => !p[2]).map((p) => [p]), [book.back]];
  }
  // Page 1 is a right-hand page, facing the inside of the front cover.
  const inside = [BLANK, ...book.pages];
  if (inside.length % 2) inside.push(BLANK);
  const spreads = [[book.front]];
  for (let i = 0; i < inside.length; i += 2) spreads.push([inside[i], inside[i + 1]]);
  return [...spreads, [book.back]];
}

function url(span) {
  if (!urls.has(span[0])) urls.set(span[0], URL.createObjectURL(imageBlob(book, span)));
  return urls.get(span[0]);
}

function fill(element, span) {
  if (span) {
    const image = new Image();
    image.src = url(span);
    image.alt = '';
    if (paintingOf(span).length) {
      const painted = document.createElement('div');
      painted.className = 'painted';
      painted.append(paintCanvas(span, CANVAS_WIDTH, image), image);
      element.append(painted);
    } else {
      element.append(image);
    }
  }
  return element;
}

function pageSize(perView) {
  const width = Math.min(stage.clientWidth / perView, stage.clientHeight * book.aspect);
  return { width: Math.floor(width), height: Math.floor(width / book.aspect) };
}

function drawView(view) {
  const spread = document.createElement('div');
  spread.className = view.length === 2 ? 'spread two' : 'spread';
  const { width, height } = pageSize(view.length);
  view.forEach((span, side) => {
    const page = document.createElement('div');
    page.className = `page ${side ? 'right' : 'left'}`;
    page.style.width = `${width}px`;
    page.style.height = `${height}px`;
    spread.append(fill(page, span));
  });
  return spread;
}

async function preload() {
  const near = [position - 1, position + 1, position + 2].flatMap((i) => views[i] ?? []).filter(Boolean);
  await Promise.all(near.map((span) => {
    const image = new Image();
    image.src = url(span);
    return image.decode().catch(() => {});
  }));
}

/** What a view shows, in the book's own page numbers. */
function label(view) {
  if (view.includes(book.front)) return 'Front cover';
  if (view.includes(book.back)) return 'Back cover';
  const numbers = view.map((span) => book.pages.indexOf(span) + 1).filter(Boolean);
  return `${numbers.length > 1 ? 'Pages' : 'Page'} ${numbers.join('–')}`;
}

function render() {
  resetZoom();
  stage.replaceChildren(drawView(views[position]));
  $('where').textContent = `${label(views[position])} of ${book.pages.length}`;
  $('bubble').textContent = label(views[position]);
  $('slider').value = position;
  // Remember the last interior page on screen (1-based); the covers leave the saved place alone.
  const shown = views[position].map((span) => book.pages.indexOf(span) + 1).filter(Boolean);
  if (shown.length) book.page = Math.max(...shown);
  if (position > 0) $('resume').hidden = true;
  preload();
}

/** Turn one leaf over the spine when moving between two spreads; otherwise fade. */
async function go(target) {
  if (turning || target < 0 || target >= views.length || target === position) return;
  turning = true;
  try {
    await turn(target);
  } finally {
    turning = false;
  }
}

async function turn(target) {
  const from = views[position];
  const to = views[target];
  const forward = target > position;
  position = target;
  resetZoom();
  if (from.length === 2 && to.length === 2) {
    const spread = drawView(forward ? [from[0], to[1]] : [to[0], from[1]]);
    const leaf = document.createElement('div');
    leaf.className = 'leaf';
    leaf.style.left = forward ? '50%' : '0';
    leaf.style.transformOrigin = forward ? 'left center' : 'right center';
    leaf.append(
      fill(Object.assign(document.createElement('div'), { className: `face ${forward ? 'front' : 'back'}` }), from[forward ? 1 : 0]),
      fill(Object.assign(document.createElement('div'), { className: `face ${forward ? 'back' : 'front'}` }), to[forward ? 0 : 1]),
    );
    // The face seen first must be the unrotated one.
    leaf.children[0].style.transform = 'none';
    leaf.children[1].style.transform = 'rotateY(180deg)';
    spread.append(leaf);
    await Promise.all([...spread.querySelectorAll('img')].map((image) => image.decode().catch(() => {})));
    stage.replaceChildren(spread);
    await leaf.animate(
      [{ transform: 'rotateY(0deg)' }, { transform: `rotateY(${forward ? -180 : 180}deg)` }],
      { duration: 550, easing: 'ease-in-out', fill: 'forwards' },
    ).finished;
    render();
  } else {
    render();
    await stage.firstChild.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 250 }).finished;
  }
}

async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch (error) {
    console.warn('Screen may dim while reading:', error);
  }
}

function setMode() {
  views = buildViews();
  $('slider').max = views.length - 1;
  $('mode').textContent = twoPages ? 'One page' : 'Two pages';
}

/** Index of the view holding interior page `page` (1-based), or the next one if it was skipped as blank. */
function viewFor(page) {
  if (!page) return 0;
  const found = views.findIndex((view) => view.some((span) => book.pages.indexOf(span) >= page - 1));
  return found < 0 ? views.length - 1 : found;
}

function openBook(chosen) {
  book = chosen;
  book.page = Number(localStorage.getItem(pageKey(book.code)) ?? book.page ?? 0);
  $('shelf').hidden = true;
  $('reader').hidden = false;
  showBar(false);
  setMode();
  position = 0; // always start on the little cover
  render();
  const carryOn = viewFor(book.page) > 1;
  $('resume').hidden = !carryOn;
  showBar(carryOn);
  keepAwake();
}

/**
 * The page you were on is kept apart from the book. Writing the whole book back each time it closes is a
 * likely way for Safari to damage its saved file, which loses every picture in it.
 */
const pageKey = (code) => `page:${code}`;

function closeBook() {
  const finished = position === views.length - 1;
  try {
    localStorage.setItem(pageKey(book.code), finished ? 0 : book.page);
  } catch (error) {
    console.warn('The page you were on could not be saved:', error);
  }
  urls.forEach(URL.revokeObjectURL);
  urls.clear();
  closeGrid();
  $('bubble').hidden = true;
  stage.replaceChildren();
  wakeLock?.release();
  wakeLock = undefined;
  $('reader').hidden = true;
  $('shelf').hidden = false;
  if (updateReady) location.reload();
}

$('close').onclick = closeBook;
$('resume').onclick = () => {
  showBar(false);
  go(viewFor(book.page));
};
$('slider').oninput = (event) => { position = Number(event.target.value); $('bubble').hidden = false; render(); };
for (const type of ['change', 'pointerup', 'pointercancel', 'blur']) {
  $('slider').addEventListener(type, () => { $('bubble').hidden = true; });
}
$('mode').onclick = () => {
  const page = book.page;
  twoPages = !twoPages;
  localStorage.setItem('twoPages', twoPages ? 'yes' : 'no');
  setMode();
  position = viewFor(page);
  render();
};

// ---------- zoom ----------
const MAX_ZOOM = 4;
let zoom = 1, shiftX = 0, shiftY = 0, zoomMode = false;

/** Keeps the zoomed spread covering the screen, so it can never be dragged out of sight. */
function applyZoom() {
  const spread = stage.firstElementChild;
  zoom = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const room = (size, space) => Math.max(0, (size * zoom - space) / 2);
  const maxX = spread ? room(spread.offsetWidth, stage.clientWidth) : 0;
  const maxY = spread ? room(spread.offsetHeight, stage.clientHeight) : 0;
  shiftX = Math.min(maxX, Math.max(-maxX, shiftX));
  shiftY = Math.min(maxY, Math.max(-maxY, shiftY));
  stage.style.setProperty('--zoom', zoom);
  stage.style.setProperty('--x', `${shiftX}px`);
  stage.style.setProperty('--y', `${shiftY}px`);
}

function resetZoom() {
  zoom = 1;
  shiftX = shiftY = 0;
  setZoomMode(false);
  applyZoom();
}

/** Screen position measured from the middle of the stage, where the spread is centred. */
function fromCentre({ clientX, clientY }) {
  const box = stage.getBoundingClientRect();
  return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
}

/** Zoom by `factor` so that the spot under `from` ends up under `to`. */
function zoomAbout(from, to, factor) {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom * factor));
  shiftX = to.x - ((from.x - shiftX) / zoom) * next;
  shiftY = to.y - ((from.y - shiftY) / zoom) * next;
  zoom = next;
  applyZoom();
}

// ---------- controls ----------
const BAR_IDLE_MS = 8000;
let barTimer;

/** The controls put themselves away when nobody is using them. */
function showBar(show) {
  clearTimeout(barTimer);
  $('bar').hidden = !show;
  if (show) barTimer = setTimeout(() => { $('bar').hidden = true; }, BAR_IDLE_MS);
}

for (const type of ['pointerdown', 'pointerup', 'input']) {
  $('bar').addEventListener(type, () => { if (!$('bar').hidden) showBar(true); });
}

/** Zooming is a mode of its own, entered from the controls, so small hands cannot start it. */
function setZoomMode(on) {
  zoomMode = on;
  $('unzoom').hidden = !on;
}

$('zoom').onclick = () => {
  showBar(false);
  setZoomMode(true);
  zoomAbout({ x: 0, y: 0 }, { x: 0, y: 0 }, 2);
};
$('unzoom').onclick = resetZoom;

// ---------- touch ----------
// Turning is easy: swipe either way, or tap the left or right third, with any number of fingers.
// Controls: tap the middle with one finger, or swipe up from the lower part of the screen.
// Pinch and drag work only after the Zoom button.
const fingers = new Map();

const pinch = () => {
  const [a, b] = [...fingers.values()];
  return { middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, width: Math.hypot(a.x - b.x, a.y - b.y) };
};

stage.addEventListener('pointerdown', (event) => {
  if (event.isPrimary) fingers.clear(); // a lift that never arrived must not count as a second finger
  stage.setPointerCapture?.(event.pointerId);
  for (const other of fingers.values()) other.alone = false;
  fingers.set(event.pointerId, {
    ...fromCentre(event), startX: event.clientX, startY: event.clientY, alone: fingers.size === 0,
  });
});

stage.addEventListener('pointermove', (event) => {
  const finger = fingers.get(event.pointerId);
  if (!finger) return;
  const now = fromCentre(event);
  if (!zoomMode) {
    Object.assign(finger, now);
    return;
  }
  if (fingers.size === 2) {
    const before = pinch();
    Object.assign(finger, now);
    const after = pinch();
    if (before.width > 0) zoomAbout(before.middle, after.middle, after.width / before.width);
    return;
  }
  if (fingers.size === 1) {
    shiftX += now.x - finger.x;
    shiftY += now.y - finger.y;
    applyZoom();
  }
  Object.assign(finger, now);
});

stage.addEventListener('pointerup', (event) => {
  const finger = fingers.get(event.pointerId);
  if (!fingers.delete(event.pointerId) || zoomMode) return;
  const movedX = event.clientX - finger.startX;
  const movedY = event.clientY - finger.startY;
  const x = event.clientX / window.innerWidth;
  const upOrDown = Math.abs(movedY) > 60 && Math.abs(movedY) > 1.5 * Math.abs(movedX);
  if (upOrDown) {
    if (movedY > 0) showBar(false);
    else if (finger.startY > 0.7 * window.innerHeight) showBar(true);
  } else if (Math.abs(movedX) > 40) go(position + (movedX < 0 ? 1 : -1));
  else if (position === 0 && x >= 1 / 3) { showBar(false); go(1); }
  else if (position > 0 && x < 1 / 3) go(position - 1);
  else if (x > 2 / 3) go(position + 1);
  else if (finger.alone) showBar($('bar').hidden);
});
stage.addEventListener('pointercancel', (event) => fingers.delete(event.pointerId));
// No long-press menus or previews anywhere, and none of the iPad's own gestures on the pages.
document.addEventListener('contextmenu', (event) => event.preventDefault());
document.addEventListener('dragstart', (event) => event.preventDefault());
stage.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
// Trackpad pinch (and Ctrl + mouse wheel) on a computer.
stage.addEventListener('wheel', (event) => {
  if (!event.ctrlKey) return;
  event.preventDefault();
  const at = fromCentre(event);
  setZoomMode(true);
  zoomAbout(at, at, Math.exp(-event.deltaY / 100));
}, { passive: false });

// ---------- all pages ----------
const THUMB_PX = 300;
let thumbWatcher;

/** Small copies are drawn only as they scroll into view, so long books do not run the iPad out of memory. */
async function drawThumb(canvas, span) {
  const address = URL.createObjectURL(imageBlob(book, span));
  const image = new Image();
  image.src = address;
  try {
    await image.decode();
    const pen = canvas.getContext('2d');
    if (paintingOf(span).length) {
      pen.fillStyle = '#efe3cb'; // the beige paper of .painted
      pen.fillRect(0, 0, canvas.width, canvas.height);
      pen.drawImage(paintCanvas(span, canvas.width, image), 0, 0);
      pen.globalCompositeOperation = 'multiply';
    }
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  } catch (error) {
    console.warn('No thumbnail for this page:', error);
  } finally {
    URL.revokeObjectURL(address);
  }
}

function openGrid() {
  const spans = new Map();
  thumbWatcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      thumbWatcher.unobserve(target);
      drawThumb(target, spans.get(target));
    }
  }, { root: $('thumbs'), rootMargin: '300px' });
  const buttons = views.map((view, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'thumb';
    if (index === position) button.setAttribute('aria-current', 'page');
    const pictures = document.createElement('span');
    for (const span of view) {
      const canvas = document.createElement('canvas');
      canvas.width = THUMB_PX;
      canvas.height = Math.round(THUMB_PX / book.aspect);
      pictures.append(canvas);
      if (span) {
        spans.set(canvas, span);
        thumbWatcher.observe(canvas);
      }
    }
    button.append(pictures, label(view));
    button.onclick = () => {
      closeGrid();
      showBar(false);
      position = index;
      render();
    };
    return button;
  });
  $('thumbs').replaceChildren(...buttons);
  $('grid').hidden = false;
  buttons[position].scrollIntoView({ block: 'center' });
}

function closeGrid() {
  thumbWatcher?.disconnect();
  $('thumbs').replaceChildren();
  $('grid').hidden = true;
}

$('pages').onclick = openGrid;
$('grid-close').onclick = closeGrid;

document.addEventListener('keydown', (event) => {
  if ($('reader').hidden || !$('colouring').hidden) return;
  if (!$('grid').hidden) {
    if (event.key === 'Escape') closeGrid();
    return;
  }
  if (event.key === 'ArrowRight') go(position + 1);
  if (event.key === 'ArrowLeft') go(position - 1);
});
// Not the window's resize event: when an iPad turns, Safari can send it before the new size is in place.
// The book is left alone while the colouring view covers it, and is drawn again on Finish.
new ResizeObserver(() => {
  if (!$('reader').hidden && $('colouring').hidden && !turning) render();
}).observe(stage);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('reader').hidden) keepAwake();
});

if ('serviceWorker' in navigator) {
  const updating = Boolean(navigator.serviceWorker.controller); // false on the very first visit
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updating) return;
    updateReady = true;
    if ($('reader').hidden) location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((registration) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {});
    });
  }).catch((error) => console.warn('No offline support here:', error));
}
showShelf();
