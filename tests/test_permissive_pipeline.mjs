import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractSpecFromTextDeterministic,
  validateDiagramSpec,
  buildProjectFromSpec,
} from '../frontend/src/services/diagramPipeline.ts';
import { precheckSketchPixels } from '../frontend/src/services/onDeviceSketchCv.ts';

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

test('1. Input with only start and end points and no lengths generates drawing without distance labels', () => {
  const spec = extractSpecFromTextDeterministic('route from S1 to S9', 'typed');
  const val = validateDiagramSpec(spec);
  assert.equal(val.status, 'valid');
  assert.ok(val.warnings.some((w) => /no lengths/i.test(w)));

  const proj = buildProjectFromSpec(spec);
  assert.equal(proj.startNode.id, 'S1');
  assert.equal(proj.endNode.id, 'S9');
  assert.equal(proj.segments.length, 0);
  assert.equal(proj.cables.length, 0);
});

test('2. Segment lengths that do not add up to total still generate drawing with a warning', () => {
  const spec = extractSpecFromTextDeterministic(
    'cable route from L1 to L12, 500 m, 20 m TL, 50 m GI, 410 m NT',
    'typed'
  );
  const val = validateDiagramSpec(spec);
  assert.equal(val.status, 'valid');
  assert.ok(val.warnings.some((w) => /480 m.*500 m/i.test(w)));

  const proj = buildProjectFromSpec(spec);
  assert.equal(proj.segments.reduce((a, s) => a + s.length, 0), 480);
});

test('3. Loose typed prompt with typos, approximate numbers, and ignored parts generates drawing', () => {
  const spec = extractSpecFromTextDeterministic(
    'from K1 to K5, approx 20 trenchles, 50 GI, 100 normal trenchnig, banana weather',
    'typed'
  );
  const val = validateDiagramSpec(spec);
  assert.equal(val.status, 'valid');
  assert.ok(spec.assumed_units, 'Unitless numbers should set assumed_units');
  assert.ok(val.warnings.some((w) => /assumed metres/i.test(w)));
  assert.ok(spec.not_understood.some((p) => p.includes('banana')));

  const proj = buildProjectFromSpec(spec);
  assert.equal(proj.startNode.id, 'K1');
  assert.equal(proj.endNode.id, 'K5');
  assert.equal(proj.segments.length, 3);
  assert.ok(proj.settings.customNotes.includes('Contains approximate/unverified values'));
});

test('4. Messy sketch spec with unreadable labels generates drawing marked unverified', () => {
  const messySpec = {
    source_type: 'sketch',
    raw_input: 'messy.jpg',
    points: [
      { id: '', label: '', kind: 'circle_or_box', confidence: 0.3 },
      { id: 'L5', label: 'L5', kind: 'circle_or_box', confidence: 0.4 },
    ],
    connections: [{ from: 'NODE_1', to: 'NODE_2', confidence: 0.7 }],
    segments: [{ id: 's1', length_m: 120, trenching_type: 'Normal Trenching', depth_m: null, notes: null, confidence: 0.4 }],
    total_distance_m: null,
    cables: [],
    labels_notes: [],
    station_section: null,
    work_name: null,
    railway_zone: null,
    division: null,
    field_confidence: { points: 0.35, connections: 0.7, segments: 0.4, total_distance_m: 0, cables: 0 },
  };
  const val = validateDiagramSpec(messySpec);
  assert.equal(val.status, 'valid');
  assert.equal(val.hasUnverifiedValues, true);

  const proj = buildProjectFromSpec(messySpec);
  assert.equal(proj.startNode.id, '-');
  assert.equal(proj.endNode.id, '~L5');
  assert.ok(proj.settings.customNotes.includes('Contains approximate/unverified values'));
});

test('5. Selfie, blank image, and colorful photo are still rejected', () => {
  const w = 320;
  const h = 240;
  const selfie = fillRgba(w, h, 205, 150, 120);
  const blank = fillRgba(w, h, 250, 250, 248);
  const photo = fillRgba(w, h, 40, 140, 220);

  assert.equal(precheckSketchPixels(selfie, w, h).ok, false);
  assert.equal(precheckSketchPixels(blank, w, h).ok, false);
  assert.equal(precheckSketchPixels(photo, w, h).ok, false);
});

test('6. Two different inputs produce two different drawings', () => {
  const p1 = buildProjectFromSpec(extractSpecFromTextDeterministic('from A1 to A9, 200 m NT', 'typed'));
  const p2 = buildProjectFromSpec(extractSpecFromTextDeterministic('from B2 to B8, 350 m GI', 'typed'));
  assert.notEqual(p1.startNode.id, p2.startNode.id);
  assert.notEqual(p1.endNode.id, p2.endNode.id);
  assert.notEqual(p1.segments[0].length, p2.segments[0].length);
  assert.notEqual(p1.segments[0].layingMethod, p2.segments[0].layingMethod);
});
