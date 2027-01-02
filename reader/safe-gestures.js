'use strict';

// Controls a baby cannot work: page arrows dragged up and then across, and an L drawn before anything is wiped,
// left or opened.

const LOCK_IDLE_MS = 6000; // an untouched gesture pad puts itself away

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

/**
 * Runs `action` when the button is dragged up and then `direction` (1 right, -1 left). A tap does nothing, and
 * nor does a resting hand that slides off sideways: it has not gone up first.
 */
function onTurnDrag(button, direction, action) {
  let id, path;
  // The same two legs as the L, turned over, so that isL can judge them.
  const turned = ({ clientX, clientY }) => ({ x: clientX * direction, y: -clientY });
  button.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary) return;
    button.setPointerCapture?.(event.pointerId);
    id = event.pointerId;
    path = [turned(event)];
  });
  button.addEventListener('pointermove', (event) => {
    if (event.pointerId === id) path?.push(turned(event));
  });
  button.addEventListener('pointerup', (event) => {
    if (event.pointerId !== id || !path) return;
    const turn = isL([...path, turned(event)]);
    path = undefined;
    if (turn) action();
  });
  button.addEventListener('pointercancel', () => { path = undefined; });
}

let lockAction, lockTimer, trace;

function closeLock() {
  clearTimeout(lockTimer);
  lockAction = trace = undefined;
  $('lock').hidden = true;
}

/** Asks for the gesture before `action` runs. Anything else drawn or tapped puts the pad away. */
function askForL(title, action) {
  lockAction = action;
  $('lock-title').textContent = title;
  $('lock').hidden = false;
  clearTimeout(lockTimer);
  lockTimer = setTimeout(closeLock, LOCK_IDLE_MS);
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
