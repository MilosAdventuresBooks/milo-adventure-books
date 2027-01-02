'use strict';

// The fill tool. A "cell" is everything a tap can reach without crossing a black line of the picture. Cells are
// found from the picture on the spot, so the book files need nothing extra. A fill is saved as the mark
// [{ t: 'fill', c: colour, a: opacity }, x, y] and found again when the page is repainted. A blend is a fill
// with a second colour (blend-fill.js).

const FILL_WIDTH = 1200; // the picture is searched at this width at most
const LINE_DARKNESS = 190; // a pixel darker than this (0 to 255) is part of a line
const UNDER_LINE = 3; // pixels of paint carried under the line, so no pale rim shows beside it
const NEAR_LINE = 12; // a tap on a line fills the nearest cell within this many pixels
const KEPT_PAGES = 4;

const isFill = (mark) => mark[0].t === 'fill';
const pageWalls = new Map(); // by painting key: where the lines are

/** Where the lines of a decoded page picture are: 1 for a line pixel. Lines are widened by one to close gaps. */
function wallsOf(span, image) {
  const key = paintingKey(span);
  if (pageWalls.has(key)) return pageWalls.get(key);
  const width = Math.min(FILL_WIDTH, image.naturalWidth);
  const height = Math.round(width / book.aspect);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  // Cover the page as the picture on screen does (object-fit: cover).
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const wide = image.naturalWidth * scale, high = image.naturalHeight * scale;
  pen.drawImage(image, (width - wide) / 2, (height - high) / 2, wide, high);
  const pixels = pen.getImageData(0, 0, width, height).data;
  const wall = new Uint8Array(width * height);
  for (let i = 0; i < wall.length; i++) {
    const p = i * 4;
    if (0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2] >= LINE_DARKNESS) continue;
    wall[i] = 1;
  }
  const walls = { width, height, wall: widen(wall, width, height) };
  canvas.width = canvas.height = 0; // Safari is slow to free canvas memory
  if (pageWalls.size >= KEPT_PAGES) pageWalls.delete(pageWalls.keys().next().value);
  pageWalls.set(key, walls);
  return walls;
}

function widen(wall, width, height) {
  const wider = wall.slice();
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (!wall[i]) continue;
      if (x > 0) wider[i - 1] = 1;
      if (x < width - 1) wider[i + 1] = 1;
      if (y > 0) wider[i - width] = 1;
      if (y < height - 1) wider[i + width] = 1;
    }
  }
  return wider;
}

/** The open pixel nearest to (x, y), or -1 where the lines are too thick to tell which cell was meant. */
function openPixelNear({ width, height, wall }, x, y) {
  for (let r = 0; r <= NEAR_LINE; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : 2 * r) {
        const px = x + dx, py = y + dy;
        if (px >= 0 && py >= 0 && px < width && py < height && !wall[py * width + px]) return py * width + px;
      }
    }
  }
  return -1;
}

/**
 * The cell holding the saved point: a mask over the page (1 inside, 2 on the rim carried under the lines) and
 * the box around it.
 */
function cellAt(walls, x, y) {
  const { width, height, wall } = walls;
  const clamp = (value, size) => Math.max(0, Math.min(size - 1, Math.floor((value / UNIT) * size)));
  const start = openPixelNear(walls, clamp(x, width), clamp(y, height));
  if (start < 0) return undefined;
  const mask = new Uint8Array(wall.length);
  const queue = new Int32Array(wall.length);
  let left = width, right = 0, top = height, bottom = 0, head = 0, tail = 0;
  const reach = (i, value) => {
    mask[i] = value;
    queue[tail++] = i;
    const px = i % width, py = (i - px) / width;
    if (px < left) left = px;
    if (px > right) right = px;
    if (py < top) top = py;
    if (py > bottom) bottom = py;
  };
  const beside = (i, visit) => {
    if (i % width > 0) visit(i - 1);
    if (i % width < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < mask.length - width) visit(i + width);
  };
  reach(start, 1);
  while (head < tail) beside(queue[head++], (next) => { if (!mask[next] && !wall[next]) reach(next, 1); });
  // Then a few steps into the lines only, never out the other side.
  for (let step = 0, from = 0; step < UNDER_LINE; step++) {
    const to = tail;
    for (let q = from; q < to; q++) beside(queue[q], (next) => { if (!mask[next] && wall[next]) reach(next, 2); });
    from = to;
  }
  return { mask, width, height, left, top, right, bottom };
}

const cellCanvas = document.createElement('canvas');

const rgb = (colour) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));

/** Lays the cell's colour, or its blend of two, on the page's paint. */
function paintCell(canvas, cell, { c, a, c2, mode }) {
  const { mask, width, left, top, right, bottom } = cell;
  cellCanvas.width = right - left + 1;
  cellCanvas.height = bottom - top + 1;
  const pen = cellCanvas.getContext('2d');
  const picture = pen.createImageData(cellCanvas.width, cellCanvas.height);
  const colour = rgb(c), second = c2 && rgb(c2);
  const weight = second && weightsFor(cell, mode);
  for (let y = top, p = 0; y <= bottom; y++) {
    for (let x = left; x <= right; x++, p += 4) {
      if (!mask[y * width + x]) continue;
      if (second) {
        const share = weight(x, y);
        for (let k = 0; k < 3; k++) picture.data[p + k] = colour[k] + (second[k] - colour[k]) * share;
      } else {
        picture.data.set(colour, p);
      }
      picture.data[p + 3] = 255;
    }
  }
  pen.putImageData(picture, 0, 0);
  const scale = canvas.width / width;
  const page = canvas.getContext('2d');
  page.save();
  page.globalAlpha = a;
  page.drawImage(cellCanvas, left * scale, top * scale, cellCanvas.width * scale, cellCanvas.height * scale);
  page.restore();
}

/** Whether an earlier fill's saved point lies in this cell. */
function startsIn(cell, [, x, y]) {
  const px = Math.min(cell.width - 1, Math.floor((x / UNIT) * cell.width));
  const py = Math.min(cell.height - 1, Math.floor((y / UNIT) * cell.height));
  return cell.mask[py * cell.width + px] === 1;
}

/** Fills the cell of a shown page that was tapped, as part of an undo step. */
function fillAt(page, x, y, style, step) {
  if (!page.image.complete || !page.image.naturalWidth) return;
  const cell = cellAt(wallsOf(page.span, page.image), x, y);
  if (!cell) return;
  const marks = paintingOf(page.span);
  const mark = [style, x, y];
  const same = (other) => isFill(other) && startsIn(cell, other)
    && ['c', 'a', 'c2', 'mode'].every((key) => other[0][key] === style[key]);
  // The same fill again changes nothing: a baby may tap one cell a hundred times.
  if (marks.length && same(marks.at(-1))) return;
  // A solid fill hides every earlier fill of this cell, so those need not be kept (except by undo).
  const removed = [];
  if (style.a === 1) {
    for (let i = marks.length - 1; i >= 0; i--) {
      if (isFill(marks[i]) && startsIn(cell, marks[i])) removed.unshift({ index: i, mark: marks.splice(i, 1)[0] });
    }
  }
  marks.push(mark);
  noteChange(step, page.span, [mark], removed);
  paintCell(page.canvas, cell, style);
  savePaint(page.span);
}
