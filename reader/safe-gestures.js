'use strict';

// Controls a baby cannot work: arrows that must be dragged, and an L drawn before anything is wiped or left.

const DRAG_PX = 80; // how far a page arrow must be dragged
const LOCK_IDLE_MS = 6000; // an untouched gesture pad puts itself away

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
