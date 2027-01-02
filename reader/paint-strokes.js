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

/** Draws a whole stroke as one line, so a see-through one has no darker joints. */
function drawStroke(canvas, [style, ...points]) {
  const { c, w, a, s } = styleOf(style);
  const pen = canvas.getContext('2d');
  pen.save();
  pen.globalAlpha = a;
  pen.strokeStyle = c;
  pen.lineWidth = w * canvas.width;
  if (s) {
    // Only the blurred shadow lands on the page (Safari has no canvas blur filter): the line itself is drawn off it.
    const away = canvas.width * 3;
    pen.shadowColor = c;
    pen.shadowBlur = s * 0.6 * w * canvas.width;
    pen.shadowOffsetX = away;
    pen.translate(-away, 0);
  }
  strokePath(pen, canvas, points, 0);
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
