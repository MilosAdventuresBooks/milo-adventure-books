'use strict';

// A colouring view over the pages on screen. Built for a baby's hands: every touch on the picture paints,
// only the colour swatches act on one tap, and everything else needs two.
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
const ARMED_MS = 3000; // how long a first tap waits for the second
const APART_MS = 300; // quicker than this is a slap, not two taps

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

/** Runs `action` on the second of two separate taps, so one slap does nothing. */
function onTwoTaps(button, action) {
  const label = button.textContent;
  let armedAt = 0, timer;
  const disarm = () => {
    armedAt = 0;
    clearTimeout(timer);
    button.textContent = label;
    button.classList.toggle('armed', false);
  };
  button.addEventListener('pointerup', () => {
    if (!armedAt) {
      armedAt = Date.now();
      button.textContent = 'Tap again';
      button.classList.toggle('armed', true);
      timer = setTimeout(disarm, ARMED_MS);
    } else if (Date.now() - armedAt >= APART_MS) {
      disarm();
      action();
    }
  });
}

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
  $('colouring').hidden = false;
  layPaper();
};
onTwoTaps($('paint-done'), () => {
  $('colouring').hidden = true;
  render(); // the book now shows the page as coloured
});
onTwoTaps($('paint-back'), () => turnPaper(-1));
onTwoTaps($('paint-next'), () => turnPaper(1));
onTwoTaps($('paint-clean'), () => {
  for (const page of shown) {
    paintingOf(page.span).length = 0;
    savePaint(page.span);
  }
  layPaper();
});

// A resting finger must only paint: this stops the iPad opening its own long-press preview.
$('sheet').addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
window.addEventListener('resize', () => { if (!$('colouring').hidden) layPaper(); });
