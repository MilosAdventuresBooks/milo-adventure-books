'use strict';

// How paint is kept and drawn. Each painted page is one localStorage entry: a list of marks, oldest first.
// A brush stroke is [style, x, y, x, y, ...], with the style { c: colour, w: width, a: opacity, s: softness }.
// A filled cell is another kind of mark: see cell-fill.js.

// The main colours, sampled from the Colourful Picnic covers, plus grey and white.
const COLOURS = [
  ['Red', '#fc1c2c'], ['Orange', '#fc9404'], ['Yellow', '#fce404'], ['Green', '#8cd43c'], ['Blue', '#048cfc'],
  ['Purple', '#8c3cc4'], ['Pink', '#fc74a4'], ['Brown', '#8c4c1c'], ['Black', '#1a1a1a'], ['Grey', '#9a9a9a'],
  ['White', '#ffffff'],
];
const BRUSH = 0.055; // usual brush width as a share of one page's width
const UNIT = 1000; // saved points are thousandths of the page's width and height
const CANVAS_WIDTH = 900; // of a coloured page shown in the book
const SOFT_STEP = 2; // pixels between the lines that make up a soft edge
const SOFT_BANDS = 40; // the most lines, however wide the edge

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

/** Strokes saved before version 8 hold a colour number where the style now is. */
const styleOf = (style) => (typeof style === 'number' ? { c: COLOURS[style][1], w: BRUSH, a: 1, s: 0 } : style);

function strokePath(pen, canvas, points, from) {
  const x = (i) => (points[i] / UNIT) * canvas.width;
  const y = (i) => (points[i + 1] / UNIT) * canvas.height;
  pen.lineCap = pen.lineJoin = 'round';
  pen.beginPath();
  pen.moveTo(x(from), y(from));
  for (let i = from; i < points.length; i += 2) pen.lineTo(x(i) + 0.01, y(i)); // a single point makes a dot
  pen.stroke();
}

let softScratch; // where a see-through soft stroke is put together before it joins the page

/**
 * A soft edge is the same line drawn over and over, narrower each time, each pass adding a little more colour.
 * No blur filter or shadow: the iPad works those out in tiles, which showed as little blocks.
 */
function drawBands(pen, canvas, points, colour, width, softness) {
  pen.strokeStyle = colour;
  const edge = 0.95 * softness * width; // from the outermost line's side to the innermost's
  const bands = Math.min(SOFT_BANDS, Math.max(2, Math.ceil(edge / SOFT_STEP)));
  let covered = 0;
  for (let band = 1; band <= bands; band++) {
    const t = band / bands;
    const cover = t * t * (3 - 2 * t); // how solid the stroke is once this line is down
    pen.globalAlpha = (cover - covered) / (1 - covered);
    covered = cover;
    const inward = (band - 1) / (bands - 1);
    pen.lineWidth = width * (1 + softness * (1 - 1.9 * inward));
    strokePath(pen, canvas, points, 0);
  }
}

/** Draws a whole stroke as one line, so a see-through one has no darker joints. */
function drawStroke(canvas, [style, ...points]) {
  const { c, w, a, s } = styleOf(style);
  const pen = canvas.getContext('2d');
  pen.save();
  if (!s) {
    pen.globalAlpha = a;
    pen.strokeStyle = c;
    pen.lineWidth = w * canvas.width;
    strokePath(pen, canvas, points, 0);
  } else if (a === 1) {
    drawBands(pen, canvas, points, c, w * canvas.width, s);
  } else {
    // The lines overlap, so they are put together at full strength first and then laid down see-through.
    softScratch ??= document.createElement('canvas');
    softScratch.width = canvas.width; // also wipes it
    softScratch.height = canvas.height;
    drawBands(softScratch.getContext('2d'), canvas, points, c, w * canvas.width, s);
    pen.globalAlpha = a;
    pen.drawImage(softScratch, 0, 0);
  }
  pen.restore();
}

/** Adds the newest piece of a stroke at full strength. */
function drawLatest(canvas, [style, ...points]) {
  const { c, w } = styleOf(style);
  const pen = canvas.getContext('2d');
  pen.strokeStyle = c;
  pen.lineWidth = w * canvas.width;
  strokePath(pen, canvas, points, Math.max(0, points.length - 4));
}

/** Repaints a page. Fills need its picture, so a page with fills is painted once `image` has loaded. */
function paintPage(canvas, span, image) {
  const marks = paintingOf(span);
  if (marks.some(isFill) && !(image.complete && image.naturalWidth)) {
    image.decode().then(() => paintPage(canvas, span, image))
      .catch((error) => console.warn('Fills could not be painted:', error));
    return;
  }
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  for (const mark of marks) {
    if (!isFill(mark)) {
      drawStroke(canvas, mark);
      continue;
    }
    const cell = cellAt(wallsOf(span, image), mark[1], mark[2]);
    if (cell) paintCell(canvas, cell, mark[0]);
  }
}

function paintCanvas(span, width, image) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(width / book.aspect);
  paintPage(canvas, span, image);
  return canvas;
}
