'use strict';

// A colouring view over the pages on screen. Built for a baby's hands: every touch on the picture paints,
// only the colour swatches act on one tap, and nothing destructive acts on a tap alone: the page arrows in
// the bottom corners are dragged up and then inwards, and the drawer, Clean and Finish ask for an L to be drawn
// (safe-gestures.js).
// The paint lies on beige paper under the picture, which is multiplied over it: the black lines stay black,
// and white paint shows.

const STEP = 6; // a finger must move this far before another point is kept, to save room

// ---------- the colouring view ----------
const paper = $('paper');
const strokes = new Map(); // one per finger still down: the stroke it is making on each page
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
    const image = new Image();
    image.src = url(span);
    image.alt = '';
    const canvas = paintCanvas(span, Math.round(width * density), image);
    element.append(canvas, image);
    return { span, element, canvas, image };
  });
  paper.replaceChildren(...shown.map((page) => page.element));
}

/**
 * A see-through or soft stroke is painted on a layer of its own while the finger is down, and joins the page
 * when it lifts. Layers are used again, because Safari is slow to free canvas memory.
 */
const spareLayers = [];

function layerFor(page, { w, a, s }) {
  if (a === 1 && !s) return undefined;
  const layer = spareLayers.pop() ?? document.createElement('canvas');
  layer.width = page.canvas.width; // also wipes it
  layer.height = page.canvas.height;
  layer.style.opacity = a;
  layer.style.filter = s ? `blur(${s * 0.3 * w * page.element.clientWidth}px)` : '';
  page.element.insertBefore(layer, page.image);
  return layer;
}

function finishStroke(page, { stroke, layer }) {
  if (!layer) return;
  drawStroke(page.canvas, stroke);
  layer.remove();
  spareLayers.push(layer);
}

/** Where a touch falls on a page, in saved-point units. */
function pointOn(page, { clientX, clientY }) {
  const box = page.element.getBoundingClientRect();
  return [
    Math.round(((clientX - box.left) / box.width) * UNIT),
    Math.round(((clientY - box.top) / box.height) * UNIT),
  ];
}

/** The fill and blend tools: a touch colours the whole cell it lands in, and dragging does nothing more. */
function fillTouched(event) {
  const step = [];
  for (const page of shown) {
    const [x, y] = pointOn(page, event);
    if (x >= 0 && x <= UNIT && y >= 0 && y <= UNIT) fillAt(page, x, y, fillStyleNow(), step);
  }
}

/** Adds the finger's position to the stroke on every page the brush is touching. */
function extend(finger, event) {
  for (const page of shown) {
    const [x, y] = pointOn(page, event);
    const edge = finger.style.w * UNIT;
    let mark = finger.on.get(page);
    if (x < -edge || x > UNIT + edge || y < -edge || y > UNIT + edge) {
      if (mark) finishStroke(page, mark);
      finger.on.delete(page);
      continue;
    }
    if (!mark) {
      mark = { stroke: [finger.style, x, y], layer: layerFor(page, finger.style) };
      finger.on.set(page, mark);
      paintingOf(page.span).push(mark.stroke);
      noteChange(finger.step, page.span, [mark.stroke]);
    } else if (Math.hypot(x - mark.stroke.at(-2), y - mark.stroke.at(-1)) >= STEP) {
      mark.stroke.push(x, y);
    } else {
      continue;
    }
    drawLatest(mark.layer ?? page.canvas, mark.stroke);
  }
}

// The whole sheet takes the touch, so a stroke starting beside the picture still paints once it crosses it.
$('sheet').addEventListener('pointerdown', (event) => {
  if (tools.tool !== 'brush') return fillTouched(event);
  $('sheet').setPointerCapture?.(event.pointerId);
  const finger = { style: brush(), on: new Map(), step: [] };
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
    for (const [page, mark] of finger.on) {
      finishStroke(page, mark);
      savePaint(page.span);
    }
  });
}
// Closing the app with a finger still down must not lose the stroke.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && !$('colouring').hidden) shown.forEach((page) => savePaint(page.span));
});

function turnPaper(step) {
  const target = position + step;
  if (target < 0 || target >= views.length) return;
  position = target;
  render();
  layPaper();
}

$('colour').onclick = () => {
  showBar(false);
  closeDrawer();
  closeLock();
  $('colouring').hidden = false;
  layPaper();
};
$('sheet').addEventListener('pointerdown', closeDrawer);
onTurnDrag($('paint-back'), 1, () => turnPaper(-1));
onTurnDrag($('paint-next'), -1, () => turnPaper(1));
$('paint-clean').addEventListener('pointerup', () => {
  closeDrawer();
  askForL('Draw an L to clean', () => {
    const step = [];
    for (const page of shown) {
      const marks = paintingOf(page.span);
      if (marks.length) noteChange(step, page.span, [], marks.splice(0).map((mark, index) => ({ index, mark })));
      savePaint(page.span);
    }
    layPaper();
  });
});
// Undo needs no gesture of its own: the drawer it is in already did.
$('undo').onclick = () => {
  undoPaint(shown.map((page) => page.span));
  for (const page of shown) paintPage(page.canvas, page.span, page.image);
};
$('paint-done').onclick = () => {
  closeDrawer();
  askForL('Draw an L to finish', () => {
    $('colouring').hidden = true;
    render(); // the book now shows the page as coloured
  });
};

// A resting finger must only paint: this stops the iPad opening its own long-press preview.
// Not the drawer: its sliders, scrolling and colour picker need the iPad's usual touches.
for (const id of ['sheet', 'palette', 'lock', 'paint-back', 'paint-next', 'paint-clean', 'paint-menu']) {
  $(id).addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
}
// Turning the iPad: lay the paper again once the sheet has its new size. Safari's resize event can come too soon.
new ResizeObserver(() => { if (!$('colouring').hidden) layPaper(); }).observe($('sheet'));
