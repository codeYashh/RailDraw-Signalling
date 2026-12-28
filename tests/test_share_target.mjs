import test from 'node:test';
import assert from 'node:assert/strict';

import {
  rotateRgba,
  chooseBestSketchOrientation,
} from '../frontend/src/services/onDeviceSketchCv.ts';

function fillRgba(w, h, r, g, b) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    buf[p] = r;
    buf[p + 1] = g;
    buf[p + 2] = b;
    buf[p + 3] = 255;
  }
  return buf;
}

function drawRectOutline(buf, w, h, x0, y0, x1, y1, thickness = 3) {
  for (let t = 0; t < thickness; t++) {
    for (let x = x0; x <= x1; x++) {
      const top = (Math.min(h - 1, y0 + t) * w + x) * 4;
      const bot = (Math.max(0, y1 - t) * w + x) * 4;
      buf[top] = buf[top + 1] = buf[top + 2] = 20;
      buf[bot] = buf[bot + 1] = buf[bot + 2] = 20;
    }
    for (let y = y0; y <= y1; y++) {
      const left = (y * w + Math.min(w - 1, x0 + t)) * 4;
      const right = (y * w + Math.max(0, x1 - t)) * 4;
      buf[left] = buf[left + 1] = buf[left + 2] = 20;
      buf[right] = buf[right + 1] = buf[right + 2] = 20;
    }
  }
}

function drawHLine(buf, w, h, x0, x1, y, thickness = 3) {
  for (let dy = -1; dy <= 1; dy++) {
    const yy = Math.max(0, Math.min(h - 1, y + dy));
    for (let x = x0; x <= x1; x++) {
      const p = (yy * w + x) * 4;
      buf[p] = buf[p + 1] = buf[p + 2] = 20;
    }
  }
}

test('1. Sideways-scanned drawing (rotated 90°) is auto-rotated back to landscape and extracted', () => {
  const w = 480;
  const h = 240;
  const upright = fillRgba(w, h, 246, 245, 242);
  const cy = Math.round(h / 2);
  drawRectOutline(upright, w, h, 40, cy - 22, 76, cy + 22, 3);
  drawRectOutline(upright, w, h, 222, cy - 22, 258, cy + 22, 3);
  drawRectOutline(upright, w, h, 404, cy - 22, 440, cy + 22, 3);
  drawHLine(upright, w, h, 77, 221, cy, 3);
  drawHLine(upright, w, h, 259, 403, cy, 3);

  // Rotate the upright sketch 90° clockwise to simulate a sideways scan
  const sideways = rotateRgba(upright, w, h, 90);
  assert.equal(sideways.width, 240);
  assert.equal(sideways.height, 480);

  const picked = chooseBestSketchOrientation(sideways.data, sideways.width, sideways.height, 'sideways.jpg');
  assert.equal(picked.outcome.ok, true, `Auto-rotate failed: ${picked.outcome.message || ''}`);
  assert.ok(picked.bestAngle === 90 || picked.bestAngle === 270, `Expected 90° or 270° correction, got ${picked.bestAngle}°`);
  assert.ok(picked.rotated.width > picked.rotated.height, 'Auto-rotated result must be landscape');
  assert.equal(picked.outcome.data.nodes.length, 3);
  assert.equal(picked.outcome.data.connections.length, 2);
});

test('2. Selfie shared via Android share sheet is rejected across all rotations', () => {
  const w = 240;
  const h = 320;
  const selfie = fillRgba(w, h, 205, 150, 120);
  drawRectOutline(selfie, w, h, 60, 50, 180, 220, 6);

  const picked = chooseBestSketchOrientation(selfie, w, h, 'selfie.jpg');
  assert.equal(picked.outcome.ok, false);
  assert.equal(picked.outcome.code, 'NOT_A_SKETCH');
});
