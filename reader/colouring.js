'use strict';

// A colouring view over the pages on screen. Built for a baby's hands: every touch on the picture paints,
// only the colour swatches act on one tap, and everything else needs two.

// The main colours, sampled from the Colourful Picnic covers. White is left out: it cannot show on the page.
const COLOURS = [
  ['Red', '#fc1c2c'], ['Orange', '#fc9404'], ['Yellow', '#fce404'], ['Green', '#8cd43c'], ['Blue', '#048cfc'],
  ['Purple', '#8c3cc4'], ['Pink', '#fc74a4'], ['Brown', '#8c4c1c'], ['Black', '#1a1a1a'],
];
const BRUSH = 0.055; // brush width as a share of one page's width
const ARMED_MS = 3000; // how long a first tap waits for the second
const APART_MS = 300; // quicker than this is a slap, not two taps

/** What has been painted, by the pages shown, until the app is closed. Points are shares of the paper's size. */
const paintings = new Map();
const strokes = new Map(); // one per finger still down
const paper = $('paper');
const canvas = $('paint');
let colour = COLOURS[0][1];
let shown = []; // the page images on the paper

const paintingKey = () => [book.code, ...shown.map((span) => span[0])].join(':');

/** Blank backs are left out, so a single-sided colouring page fills the screen. */
function layPaper() {
  strokes.clear();
  shown = views[position].filter((span) => span && !span[2]);
  if (!shown.length) shown = views[position].filter(Boolean);
  const sheet = $('sheet');
  const width = Math.floor(Math.min(sheet.clientWidth / shown.length, sheet.clientHeight * book.aspect));
  const height = Math.floor(width / book.aspect);
  paper.style.width = `${width * shown.length}px`;
  paper.style.height = `${height}px`;
  const images = shown.map((span) => {
    const image = new Image();
    image.src = url(span);
    image.alt = '';
    return image;
  });
  paper.replaceChildren(...images, canvas);
  const density = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * shown.length * density;
  canvas.height = height * density;
  for (const stroke of paintings.get(paintingKey()) ?? []) draw(stroke, 0);
}

/** Draws a stroke from point `from` onwards; a single point makes a dot. */
function draw({ colour: ink, points }, from) {
  const pen = canvas.getContext('2d');
  pen.strokeStyle = ink;
  pen.lineWidth = (BRUSH * canvas.width) / shown.length;
  pen.lineCap = pen.lineJoin = 'round';
  pen.beginPath();
  const rest = points.slice(Math.max(0, from - 1));
  pen.moveTo(rest[0][0] * canvas.width, rest[0][1] * canvas.height);
  for (const [x, y] of rest) pen.lineTo(x * canvas.width + 0.01, y * canvas.height);
  pen.stroke();
}

function pointOn(event) {
  const box = canvas.getBoundingClientRect();
  return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height];
}

// The whole sheet takes the touch, so a stroke starting beside the picture still paints once it crosses it.
$('sheet').addEventListener('pointerdown', (event) => {
  $('sheet').setPointerCapture?.(event.pointerId);
  const stroke = { colour, points: [pointOn(event)] };
  strokes.set(event.pointerId, stroke);
  const key = paintingKey();
  if (!paintings.has(key)) paintings.set(key, []);
  paintings.get(key).push(stroke);
  draw(stroke, 0);
});
$('sheet').addEventListener('pointermove', (event) => {
  const stroke = strokes.get(event.pointerId);
  if (!stroke) return;
  stroke.points.push(pointOn(event));
  draw(stroke, stroke.points.length - 1);
});
for (const type of ['pointerup', 'pointercancel']) {
  $('sheet').addEventListener(type, (event) => strokes.delete(event.pointerId));
}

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

const swatches = COLOURS.map(([name, value]) => {
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'swatch';
  swatch.style.background = value;
  swatch.setAttribute('aria-label', name);
  swatch.setAttribute('aria-pressed', String(value === colour));
  swatch.addEventListener('pointerdown', () => {
    colour = value;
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
onTwoTaps($('paint-done'), () => { $('colouring').hidden = true; });
onTwoTaps($('paint-back'), () => turnPaper(-1));
onTwoTaps($('paint-next'), () => turnPaper(1));
onTwoTaps($('paint-clean'), () => {
  paintings.delete(paintingKey());
  layPaper();
});

// A resting finger must only paint: this stops the iPad opening its own long-press preview.
$('sheet').addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
$('colouring').addEventListener('contextmenu', (event) => event.preventDefault());
window.addEventListener('resize', () => { if (!$('colouring').hidden) layPaper(); });
