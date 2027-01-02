'use strict';

// A colouring view over the pages on screen. Built for a baby's hands: every touch on the picture paints,
// only the colour swatches act on one tap, and nothing else acts on a tap alone: the page arrows in the
// bottom corners are dragged inwards, and Clean and Finish ask for an L to be drawn.
// The paint lies on beige paper under the picture, which is multiplied over it: the black lines stay black,
// and white paint shows.

// The main colours, sampled from the Colourful Picnic covers, plus grey and white.
const COLOURS = [
  ['Red', '#fc1c2c'], ['Orange', '#fc9404'], ['Yellow', '#fce404'], ['Green', '#8cd43c'], ['Blue', '#048cfc'],
  ['Purple', '#8c3cc4'], ['Pink', '#fc74a4'], ['Brown', '#8c4c1c'], ['Black', '#1a1a1a'], ['Grey', '#9a9a9a'],
  ['White', '#ffffff'],
];
const BRUSH = 0.055; // brush width as a share of one page's width
const UNIT = 1000; // saved points are thousandths of the page's width and height
const STEP = 6; // a finger must move this far before another point is kept, to save room
const CANVAS_WIDTH = 900; // of a coloured page shown in the book
const DRAG_PX = 80; // how far a page arrow must be dragged
const LOCK_IDLE_MS = 6000; // an untouched gesture pad or drawer puts itself away

// ---------- saved paint ----------
// One localStorage entry per painted page: a list of [colour, x, y, x, y, ...] strokes.
const paintings = new Map(); // what has been read or painted, by storage key

function paintingKey(span) {
  const page = span === book.front ? 'front' : span === book.back ? 'back' : book.pages.indexOf(span) + 1;
  return `paint:${book.code}:${page}`;
}

function paintingOf(span) {
  const key = paintingKey(span);
  if (!paintings.has(key)) {
    try {
      paintings.set(key, JSON.parse(localStorage.getItem(key)) ?? []);
    } catch (error) {
      console.warn('Saved colouring could not be read:', key, error);
      paintings.set(key, []);
    }
  }
  return paintings.get(key);
}

function savePaint(span) {
  const key = paintingKey(span);
  try {
    if (paintingOf(span).length) localStorage.setItem(key, JSON.stringify(paintingOf(span)));
    else localStorage.removeItem(key);
  } catch (error) {
    console.warn('No room left to save this colouring:', key, error);
  }
}

/** Draws a stroke, or just its latest piece; a single point makes a dot. */
function draw(canvas, [ink, ...points], latestOnly = false) {
  const pen = canvas.getContext('2d');
  pen.strokeStyle = COLOURS[ink][1];
  pen.lineWidth = BRUSH * canvas.width;
  pen.lineCap = pen.lineJoin = 'round';
  pen.beginPath();
  const start = latestOnly ? Math.max(0, points.length - 4) : 0;
  const x = (i) => (points[i] / UNIT) * canvas.width;
  const y = (i) => (points[i + 1] / UNIT) * canvas.height;
  pen.moveTo(x(start), y(start));
  for (let i = start; i < points.length; i += 2) pen.lineTo(x(i) + 0.01, y(i));
  pen.stroke();
}

function paintCanvas(span, width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(width / book.aspect);
  for (const stroke of paintingOf(span)) draw(canvas, stroke);
  return canvas;
}

// ---------- the colouring view ----------
const paper = $('paper');
const strokes = new Map(); // one per finger still down: the stroke it is making on each page
let colour = 0;
let shown = []; // the pages on the paper: { span, element, canvas }

/** Blank backs are left out, so a single-sided colouring page fills the screen. */
function layPaper() {
  // A finger still down when the iPad turns must not lose its stroke.
  for (const finger of strokes.values()) for (const page of finger.on.keys()) savePaint(page.span);
  strokes.clear();
  let spans = views[position].filter((span) => span && !span[2]);
  if (!spans.length) spans = views[position].filter(Boolean);
  const sheet = $('sheet');
  const width = Math.floor(Math.min(sheet.clientWidth / spans.length, sheet.clientHeight * book.aspect));
  const height = Math.floor(width / book.aspect);
  paper.style.width = `${width * spans.length}px`;
  paper.style.height = `${height}px`;
  const density = Math.min(2, window.devicePixelRatio || 1);
  shown = spans.map((span) => {
    const element = document.createElement('div');
    element.className = 'painted';
    const canvas = paintCanvas(span, Math.round(width * density));
    const image = new Image();
    image.src = url(span);
    image.alt = '';
    element.append(canvas, image);
    return { span, element, canvas };
  });
  paper.replaceChildren(...shown.map((page) => page.element));
}

/** Adds the finger's position to the stroke on every page the brush is touching. */
function extend(finger, event) {
  for (const page of shown) {
    const box = page.element.getBoundingClientRect();
    const x = Math.round(((event.clientX - box.left) / box.width) * UNIT);
    const y = Math.round(((event.clientY - box.top) / box.height) * UNIT);
    const edge = BRUSH * UNIT;
    if (x < -edge || x > UNIT + edge || y < -edge || y > UNIT + edge) {
      finger.on.delete(page);
      continue;
    }
    let stroke = finger.on.get(page);
    if (!stroke) {
      stroke = [finger.colour, x, y];
      finger.on.set(page, stroke);
      paintingOf(page.span).push(stroke);
    } else if (Math.hypot(x - stroke.at(-2), y - stroke.at(-1)) >= STEP) {
      stroke.push(x, y);
    } else {
      continue;
    }
    draw(page.canvas, stroke, true);
  }
}

// The whole sheet takes the touch, so a stroke starting beside the picture still paints once it crosses it.
$('sheet').addEventListener('pointerdown', (event) => {
  $('sheet').setPointerCapture?.(event.pointerId);
  const finger = { colour, on: new Map() };
  strokes.set(event.pointerId, finger);
  extend(finger, event);
});
$('sheet').addEventListener('pointermove', (event) => {
  const finger = strokes.get(event.pointerId);
  if (finger) extend(finger, event);
});
for (const type of ['pointerup', 'pointercancel']) {
  $('sheet').addEventListener(type, (event) => {
    const finger = strokes.get(event.pointerId);
    if (!finger) return;
    strokes.delete(event.pointerId);
    for (const page of finger.on.keys()) savePaint(page.span);
  });
}
// Closing the app with a finger still down must not lose the stroke.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && !$('colouring').hidden) shown.forEach((page) => savePaint(page.span));
});

// ---------- controls a baby cannot work ----------
/** Runs `action` when the button is dragged `direction` (1 right, -1 left). A tap does nothing at all. */
function onDrag(button, direction, action) {
  let start;
  button.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    button.setPointerCapture?.(event.pointerId);
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  button.addEventListener('pointerup', (event) => {
    if (start?.id !== event.pointerId) return;
    const across = (event.clientX - start.x) * direction;
    const upOrDown = Math.abs(event.clientY - start.y);
    start = undefined;
    if (across >= DRAG_PX && upOrDown < across) action();
  });
  button.addEventListener('pointercancel', () => { start = undefined; });
}

/** True for one line drawn down and then to the right. Scribbles are too long for their two legs. */
function isL(points) {
  if (points.length < 3) return false;
  const first = points[0], last = points.at(-1);
  const corner = points.reduce((best, p) => (p.y - p.x > best.y - best.x ? p : best));
  const down = corner.y - first.y, across = last.x - corner.x;
  if (down < 80 || across < 60) return false;
  if (Math.abs(corner.x - first.x) > 0.45 * down || Math.abs(last.y - corner.y) > 0.45 * across) return false;
  const drawn = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
  return drawn <= 1.35 * (down + across);
}

let lockAction, lockTimer, trace, drawerTimer;

function closeLock() {
  clearTimeout(lockTimer);
  lockAction = trace = undefined;
  $('lock').hidden = true;
}

/** Asks for the gesture before `action` runs. Anything else drawn or tapped puts the pad away. */
function askForL(title, action) {
  closeDrawer();
  lockAction = action;
  $('lock-title').textContent = title;
  $('lock').hidden = false;
  clearTimeout(lockTimer);
  lockTimer = setTimeout(closeLock, LOCK_IDLE_MS);
}

function closeDrawer() {
  clearTimeout(drawerTimer);
  $('drawer').hidden = true;
}

const point = ({ clientX, clientY }) => ({ x: clientX, y: clientY });
$('lock').addEventListener('pointerdown', (event) => {
  if (!event.isPrimary) return closeLock(); // a second finger is not an adult drawing
  $('lock').setPointerCapture?.(event.pointerId);
  clearTimeout(lockTimer);
  trace = [point(event)];
});
$('lock').addEventListener('pointermove', (event) => {
  if (event.isPrimary) trace?.push(point(event));
});
$('lock').addEventListener('pointerup', (event) => {
  if (!event.isPrimary || !trace) return;
  const action = isL([...trace, point(event)]) ? lockAction : undefined;
  closeLock();
  action?.();
});
$('lock').addEventListener('pointercancel', closeLock);

function turnPaper(step) {
  const target = position + step;
  if (target < 0 || target >= views.length) return;
  position = target;
  render();
  layPaper();
}

const swatches = COLOURS.map(([name, value], index) => {
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'swatch';
  swatch.style.background = value;
  swatch.setAttribute('aria-label', name);
  swatch.setAttribute('aria-pressed', String(index === colour));
  swatch.addEventListener('pointerdown', () => {
    colour = index;
    for (const other of swatches) other.setAttribute('aria-pressed', String(other === swatch));
  });
  return swatch;
});
$('swatches').replaceChildren(...swatches);

$('colour').onclick = () => {
  showBar(false);
  closeDrawer();
  closeLock();
  $('colouring').hidden = false;
  layPaper();
};
$('paint-menu').addEventListener('pointerup', () => {
  if (!$('drawer').hidden) return closeDrawer();
  $('drawer').hidden = false;
  drawerTimer = setTimeout(closeDrawer, LOCK_IDLE_MS);
});
$('sheet').addEventListener('pointerdown', closeDrawer);
onDrag($('paint-back'), 1, () => turnPaper(-1));
onDrag($('paint-next'), -1, () => turnPaper(1));
$('paint-clean').addEventListener('pointerup', () => askForL('Draw an L to clean', () => {
  for (const page of shown) {
    paintingOf(page.span).length = 0;
    savePaint(page.span);
  }
  layPaper();
}));
$('paint-done').addEventListener('pointerup', () => askForL('Draw an L to finish', () => {
  $('colouring').hidden = true;
  render(); // the book now shows the page as coloured
}));

// A resting finger must only paint: this stops the iPad opening its own long-press preview.
$('colouring').addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
// Turning the iPad: lay the paper again once the sheet has its new size. Safari's resize event can come too soon.
new ResizeObserver(() => { if (!$('colouring').hidden) layPaper(); }).observe($('sheet'));
