'use strict';

// The blend tool: a fill in two colours that follows the shape of the cell. A fill mark with a second colour
// ({ c2, mode }) is a blend. Each mode says how much of the second colour a pixel gets, from 0 to 1, by where it
// lies between the cell's own outlines, not the page's or a box's.

const SHADE_REACH = 0.65; // how far across a cell a one-sided shade fades
const SMOOTHED = 6; // outline positions are averaged over this many pixels each way, so notches do not streak

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const shade = (distance) => clamp01(1 - distance / SHADE_REACH);

// name, label, weight of the second colour from: u (0 left outline, 1 right) and v (0 top outline, 1 bottom),
// and the CSS picture of it for its button.
const BLEND_MODES = [
  ['across', 'Left to right', (u) => u, (a, b) => `linear-gradient(90deg, ${a}, ${b})`],
  ['down', 'Top to bottom', (u, v) => v, (a, b) => `linear-gradient(180deg, ${a}, ${b})`],
  ['around', 'Outline', undefined, (a, b) => `radial-gradient(closest-side, ${a} 20%, ${b})`],
  ['sides', 'Both sides', (u) => Math.abs(2 * u - 1), (a, b) => `linear-gradient(90deg, ${b}, ${a}, ${b})`],
  ['ends', 'Top + bottom', (u, v) => Math.abs(2 * v - 1), (a, b) => `linear-gradient(180deg, ${b}, ${a}, ${b})`],
  ['left', 'Left only', (u) => shade(u), (a, b) => `linear-gradient(90deg, ${b}, ${a} 65%)`],
  ['right', 'Right only', (u) => shade(1 - u), (a, b) => `linear-gradient(270deg, ${b}, ${a} 65%)`],
  ['top', 'Top only', (u, v) => shade(v), (a, b) => `linear-gradient(180deg, ${b}, ${a} 65%)`],
  ['bottom', 'Bottom only', (u, v) => shade(1 - v), (a, b) => `linear-gradient(0deg, ${b}, ${a} 65%)`],
];

/**
 * The first and last cell pixel on every row (or column) of the cell's box, smoothed. Rows that hold only the
 * rim under a line borrow from the nearest row that has cell pixels.
 */
function outlineOf({ mask, width, left, top, right, bottom }, rows) {
  const length = rows ? bottom - top + 1 : right - left + 1;
  const first = new Float64Array(length).fill(Infinity);
  const last = new Float64Array(length).fill(-Infinity);
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (mask[y * width + x] !== 1) continue;
      const i = rows ? y - top : x - left, at = rows ? x : y;
      first[i] = Math.min(first[i], at);
      last[i] = Math.max(last[i], at);
    }
  }
  return [first, last].map((edge) => {
    for (let i = 1; i < length; i++) if (!Number.isFinite(edge[i])) edge[i] = edge[i - 1];
    for (let i = length - 2; i >= 0; i--) if (!Number.isFinite(edge[i])) edge[i] = edge[i + 1];
    const sums = new Float64Array(length + 1);
    for (let i = 0; i < length; i++) sums[i + 1] = sums[i] + edge[i];
    return edge.map((_, i) => {
      const from = Math.max(0, i - SMOOTHED), to = Math.min(length, i + SMOOTHED + 1);
      return (sums[to] - sums[from]) / (to - from);
    });
  });
}

/** How far each pixel of the cell's box is from the outline (a two-pass chamfer count, 3 straight, 4 diagonal). */
function depthsOf({ mask, width, left, top, right, bottom }) {
  const w = right - left + 1, h = bottom - top + 1;
  const depth = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (mask[(y + top) * width + x + left] === 1) depth[y * w + x] = 1e9;
  }
  let deepest = 1;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : depth[y * w + x]);
  for (const step of [1, -1]) {
    for (let y = step > 0 ? 0 : h - 1; y >= 0 && y < h; y += step) {
      for (let x = step > 0 ? 0 : w - 1; x >= 0 && x < w; x += step) {
        const i = y * w + x;
        if (!depth[i]) continue;
        depth[i] = Math.min(depth[i], at(x - step, y) + 3, at(x, y - step) + 3,
          at(x - step, y - step) + 4, at(x + step, y - step) + 4);
        if (step < 0 && depth[i] > deepest) deepest = depth[i];
      }
    }
  }
  return { depth, deepest };
}

/** A function giving the second colour's weight at a page pixel of the cell. */
function weightsFor(cell, mode) {
  const { left, top, right } = cell;
  if (mode === 'around') {
    const { depth, deepest } = depthsOf(cell);
    return (x, y) => 1 - depth[(y - top) * (right - left + 1) + x - left] / deepest;
  }
  const weigh = (BLEND_MODES.find(([name]) => name === mode) ?? BLEND_MODES[0])[2];
  const [lefts, rights] = outlineOf(cell, true);
  const [tops, bottoms] = outlineOf(cell, false);
  const along = (at, from, to) => (to > from ? clamp01((at - from) / (to - from)) : 0.5);
  return (x, y) => weigh(along(x, lefts[y - top], rights[y - top]), along(y, tops[x - left], bottoms[x - left]));
}
