'use strict';

// Undo: one step for each stroke, fill or Clean. A step lists what changed on each page it touched:
// { span, added: [mark], removed: [{ index, mark }] }. Steps last until the app is closed.

const KEPT_STEPS = 50;
const steps = [];

/** Adds a change to a step, keeping the step from the first change on. */
function noteChange(step, span, added, removed = []) {
  if (!step.length) {
    steps.push(step);
    if (steps.length > KEPT_STEPS) steps.shift();
  }
  step.push({ span, added, removed });
}

/**
 * Takes back the newest step made on the pages now shown. With none left to take back, it removes the newest mark
 * of the last shown page that has any, so paint from before the app was closed can be undone too.
 */
function undoPaint(spans) {
  const here = new Set(spans.map(paintingKey));
  const at = steps.findLastIndex((step) => step.every(({ span }) => here.has(paintingKey(span))));
  if (at < 0) {
    const span = spans.findLast((other) => paintingOf(other).length);
    if (!span) return;
    paintingOf(span).pop();
    savePaint(span);
    return;
  }
  const [step] = steps.splice(at, 1);
  for (const { span, added, removed } of step.reverse()) {
    const marks = paintingOf(span);
    for (const mark of added) if (marks.includes(mark)) marks.splice(marks.indexOf(mark), 1);
    for (const { index, mark } of removed) marks.splice(index, 0, mark); // lowest index first
    savePaint(span);
  }
}
