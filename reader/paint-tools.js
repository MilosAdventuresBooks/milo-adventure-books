'use strict';

// The palette above the picture, and the drawer behind the dot: brush settings and more colours.

const DRAWER_IDLE_MS = 20000; // an untouched drawer puts itself away
const MOST_ADDED = 20; // colours of your own in the palette

const tools = { tool: 'brush', colour: COLOURS[0][1], second: COLOURS[2][1], mode: 'across', size: BRUSH * 100, opacity: 100, soft: 0, added: [] };
try {
  Object.assign(tools, JSON.parse(localStorage.getItem('tools')));
} catch (error) {
  console.warn('Brush settings could not be read:', error);
}

function saveTools() {
  try {
    localStorage.setItem('tools', JSON.stringify(tools));
  } catch (error) {
    console.warn('Brush settings could not be saved:', error);
  }
}

/** The style a new stroke is painted in. */
const brush = () => ({ c: tools.colour, w: tools.size / 100, a: tools.opacity / 100, s: tools.soft / 100 });

/** The style a cell is filled or blended in. */
const fillStyleNow = () => ({
  t: 'fill', c: tools.colour, a: tools.opacity / 100,
  ...(tools.tool === 'blend' && { c2: tools.second, mode: tools.mode }),
});

// ---------- colours ----------
/** `share` of the way from one #rrggbb colour to another. */
function mix(from, to, share) {
  const parts = [1, 3, 5].map((i) => {
    const a = parseInt(from.slice(i, i + 2), 16), b = parseInt(to.slice(i, i + 2), 16);
    return Math.round(a + (b - a) * share).toString(16).padStart(2, '0');
  });
  return `#${parts.join('')}`;
}

const HUES = COLOURS.filter(([name]) => name !== 'Black' && name !== 'White');
const SHADES = [
  ...HUES.map(([name, value]) => [`Pastel ${name.toLowerCase()}`, mix(value, '#ffffff', 0.55)]),
  ...HUES.map(([name, value]) => [`Dark ${name.toLowerCase()}`, mix(value, '#000000', 0.42)]),
];

function swatchButton(name, value, onPick) {
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'swatch';
  swatch.style.background = value;
  swatch.setAttribute('aria-label', name);
  swatch.addEventListener('pointerdown', onPick);
  return swatch;
}

function pickColour(value) {
  tools.colour = value;
  saveTools();
  showPalette();
}

const paletteColours = () => [...COLOURS, ...tools.added.map((value) => ['Added colour', value])];

function showPalette() {
  const palette = paletteColours();
  $('swatches').replaceChildren(...palette.map(([name, value]) => {
    const swatch = swatchButton(name, value, () => pickColour(value));
    swatch.setAttribute('aria-pressed', String(value === tools.colour));
    return swatch;
  }));
  showSample();
}

/** Puts a colour in the palette and picks it, or takes it out again. */
function toggleAdded(value) {
  if (tools.added.includes(value)) {
    tools.added = tools.added.filter((other) => other !== value);
    if (tools.colour === value) tools.colour = COLOURS[0][1];
  } else {
    tools.added = [...tools.added, value].slice(-MOST_ADDED);
    tools.colour = value;
  }
  saveTools();
  showShades();
  showPalette();
}

function showShades() {
  // Taps here use click, not pointerdown, so that the drawer can still be scrolled by dragging over them.
  $('shades').replaceChildren(...SHADES.map(([name, value]) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.style.background = value;
    swatch.setAttribute('aria-label', name);
    swatch.setAttribute('aria-pressed', String(tools.added.includes(value)));
    swatch.onclick = () => toggleAdded(value);
    return swatch;
  }));
}

$('own-add').onclick = () => {
  const value = $('own').value;
  if (!tools.added.includes(value) && !COLOURS.some(([, other]) => other === value)) toggleAdded(value);
  else pickColour(value);
};

// ---------- brush settings ----------
/** A short stroke drawn with the present brush, on the paper colour. */
function showSample() {
  if (tools.tool === 'blend') return showBlend();
  const canvas = $('sample');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  if (tools.tool === 'fill') {
    const pen = canvas.getContext('2d');
    pen.save();
    pen.globalAlpha = tools.opacity / 100;
    pen.fillStyle = tools.colour;
    pen.fillRect(40, 24, canvas.width - 80, canvas.height - 48);
    pen.restore();
    return;
  }
  // Widths are shares of a page, so the sample is drawn as if it were part of one.
  const page = { width: 900, height: canvas.height, getContext: (type) => canvas.getContext(type) };
  drawStroke(page, [brush(), 90, 500, 350, 500]);
}

for (const name of ['size', 'opacity', 'soft']) {
  $(name).value = tools[name];
  $(name).oninput = () => {
    tools[name] = Number($(name).value);
    saveTools();
    showSample();
  };
}

// ---------- blend settings ----------
/** The second colour's swatches, and a button for each way of blending, drawn in the two colours. */
function showBlend() {
  $('seconds').replaceChildren(...paletteColours().map(([name, value]) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.style.background = value;
    swatch.setAttribute('aria-label', name);
    swatch.setAttribute('aria-pressed', String(value === tools.second));
    swatch.onclick = () => {
      tools.second = value;
      saveTools();
      showBlend();
    };
    return swatch;
  }));
  $('modes').replaceChildren(...BLEND_MODES.map(([mode, label, , picture]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = mode;
    button.setAttribute('aria-pressed', String(mode === tools.mode));
    const icon = document.createElement('i');
    icon.style.background = picture(tools.colour, tools.second);
    button.append(icon, label);
    button.onclick = () => {
      tools.mode = mode;
      saveTools();
      showBlend();
    };
    return button;
  }));
}

$('swap').onclick = () => {
  [tools.colour, tools.second] = [tools.second, tools.colour];
  saveTools();
  showPalette();
};

/** Shows which tool is in hand. Size and soft edge mean nothing to the fill and blend tools. */
function showTool() {
  for (const button of $('tool').children) {
    button.setAttribute('aria-pressed', String(button.value === tools.tool));
  }
  for (const name of ['size', 'soft']) $(name).parentElement.hidden = tools.tool !== 'brush';
  $('blend').hidden = tools.tool !== 'blend';
  $('sample').hidden = tools.tool === 'blend'; // the blend buttons are their own samples
  showSample();
}

for (const button of $('tool').children) {
  button.onclick = () => {
    tools.tool = button.value;
    saveTools();
    showTool();
  };
}

// ---------- drawer ----------
let drawerTimer;

function closeDrawer() {
  clearTimeout(drawerTimer);
  $('drawer').hidden = true;
}

function keepDrawerOpen() {
  clearTimeout(drawerTimer);
  drawerTimer = setTimeout(closeDrawer, DRAWER_IDLE_MS);
}

$('paint-menu').addEventListener('pointerup', () => {
  if (!$('drawer').hidden) return closeDrawer();
  askForL('Draw an L for the tools', () => {
    $('drawer').hidden = false;
    showSample();
    keepDrawerOpen();
  });
});
for (const type of ['pointerdown', 'input', 'scroll']) $('drawer').addEventListener(type, keepDrawerOpen);

showShades();
showPalette();
showTool();
