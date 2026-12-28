import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  precheckSketchPixels,
  extractSketchGraphPixels,
} from '../frontend/src/services/onDeviceSketchCv.ts';
import {
  extractSpecFromTextDeterministic,
  validateDiagramSpec,
  buildProjectFromSpec,
} from '../frontend/src/services/diagramPipeline.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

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
      const top = (Math.min(h - 1, y0 + t) * w + Math.max(0, Math.min(w - 1, x))) * 4;
      const bot = (Math.max(0, y1 - t) * w + Math.max(0, Math.min(w - 1, x))) * 4;
      buf[top] = buf[top + 1] = buf[top + 2] = 20;
      buf[bot] = buf[bot + 1] = buf[bot + 2] = 20;
    }
    for (let y = y0; y <= y1; y++) {
      const left = (Math.max(0, Math.min(h - 1, y)) * w + Math.min(w - 1, x0 + t)) * 4;
      const right = (Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, x1 - t)) * 4;
      buf[left] = buf[left + 1] = buf[left + 2] = 20;
      buf[right] = buf[right + 1] = buf[right + 2] = 20;
    }
  }
}

function drawHLine(buf, w, h, x0, x1, y, thickness = 3) {
  for (let dy = -Math.floor(thickness / 2); dy <= Math.floor(thickness / 2); dy++) {
    const yy = Math.max(0, Math.min(h - 1, y + dy));
    for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
      const p = (yy * w + x) * 4;
      buf[p] = buf[p + 1] = buf[p + 2] = 20;
    }
  }
}

/**
 * Generates a realistic synthetic hand-drawn route sketch on plain white paper
 * with `nodeCount` hollow box nodes connected by horizontal ink lines.
 */
function makeSketch(nodeCount, w = 480, h = 240) {
  const buf = fillRgba(w, h, 246, 245, 242);
  const boxW = 36;
  const boxH = 44;
  const cy = Math.round(h / 2);
  const margin = 30;
  const usable = w - 2 * margin - boxW;
  const step = nodeCount > 1 ? usable / (nodeCount - 1) : 0;

  const boxes = [];
  for (let i = 0; i < nodeCount; i++) {
    const x0 = Math.round(margin + i * step);
    const x1 = x0 + boxW;
    drawRectOutline(buf, w, h, x0, cy - boxH / 2, x1, cy + boxH / 2, 3);
    boxes.push({ x0, x1 });
  }
  for (let i = 0; i < boxes.length - 1; i++) {
    drawHLine(buf, w, h, boxes[i].x1 + 1, boxes[i + 1].x0 - 1, cy, 3);
  }
  return buf;
}

test('1. Selfie, colorful photo, dark screenshot, blank paper, and blurry image are ALL rejected', () => {
  const w = 320;
  const h = 240;

  // Selfie (skin-tone pixels + dark hair border)
  const selfie = fillRgba(w, h, 205, 150, 120);
  drawRectOutline(selfie, w, h, 80, 40, 240, 200, 6);
  const selfieCheck = precheckSketchPixels(selfie, w, h);
  assert.equal(selfieCheck.ok, false, 'Selfie must be rejected');

  // Random colorful object photo (high saturation green/blue/red stripes)
  const photo = fillRgba(w, h, 40, 140, 220);
  for (let y = 80; y < 180; y++) {
    for (let x = 60; x < 260; x++) {
      const p = (y * w + x) * 4;
      photo[p] = 220;
      photo[p + 1] = 60;
      photo[p + 2] = 40;
    }
  }
  const photoCheck = precheckSketchPixels(photo, w, h);
  assert.equal(photoCheck.ok, false, 'Colorful object photo must be rejected');

  // Dark UI screenshot
  const screenshot = fillRgba(w, h, 18, 22, 30);
  drawRectOutline(screenshot, w, h, 20, 20, 300, 220, 3);
  drawHLine(screenshot, w, h, 40, 280, 80, 2);
  const screenCheck = precheckSketchPixels(screenshot, w, h);
  assert.equal(screenCheck.ok, false, 'Dark screenshot must be rejected');

  // Blank paper
  const blank = fillRgba(w, h, 250, 250, 248);
  const blankCheck = precheckSketchPixels(blank, w, h);
  assert.equal(blankCheck.ok, false, 'Blank paper must be rejected');

  // Blurry smooth gradient
  const blurry = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = Math.round(140 + (x / (w - 1)) * 100);
      const p = (y * w + x) * 4;
      blurry[p] = blurry[p + 1] = blurry[p + 2] = v;
      blurry[p + 3] = 255;
    }
  }
  const blurryCheck = precheckSketchPixels(blurry, w, h);
  assert.equal(blurryCheck.ok, false, 'Blurry image must be rejected');
});

test('2. 5 different hand sketches produce 5 different Specs and drawings', () => {
  const configs = [
    { nodes: 2, labels: ['A1', 'A2'], segLens: [100], type: 'Normal Trenching', cables: { count: 2, core_count: 6, cable_type: 'Power' } },
    { nodes: 3, labels: ['B1', 'B2', 'B3'], segLens: [40, 160], type: 'GI Pipe', cables: { count: 3, core_count: 12, cable_type: 'Signalling' } },
    { nodes: 4, labels: ['C1', 'C2', 'C3', 'C4'], segLens: [25, 75, 200], type: 'Trenchless-HDD', cables: { count: 1, core_count: 24, cable_type: 'Optical Fibre' } },
    { nodes: 5, labels: ['D1', 'D2', 'D3', 'D4', 'D5'], segLens: [50, 60, 90, 150], type: 'RCC Pipe', cables: { count: 4, core_count: 8, cable_type: 'Telecom' } },
    { nodes: 3, labels: ['E10', 'E11', 'E12'], segLens: [30, 420], type: 'Cable Trough', cables: { count: 6, core_count: 12, cable_type: 'Block' } },
  ];

  const projects = [];
  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const pixels = makeSketch(cfg.nodes, i === 4 ? 520 : 480, 240);
    const extracted = extractSketchGraphPixels(pixels, i === 4 ? 520 : 480, 240, `sketch_${i + 1}.png`);
    assert.equal(extracted.ok, true, `Sketch ${i + 1} failed extraction: ${extracted.message || ''}`);
    assert.equal(extracted.data.nodes.length, cfg.nodes, `Sketch ${i + 1} node count mismatch`);
    assert.equal(extracted.data.connections.length, cfg.nodes - 1, `Sketch ${i + 1} connection count mismatch`);

    // On-device CV must NOT invent labels/lengths/cables
    assert.equal(extracted.data.spec.points[0].id, '');
    assert.equal(extracted.data.spec.segments[0].length_m, null);
    assert.equal(extracted.data.spec.cables.length, 0);

    // User completes/confirms the Spec in the mandatory Review screen
    const confirmedSpec = {
      ...extracted.data.spec,
      points: cfg.labels.map((lbl) => ({ id: lbl, label: lbl, kind: 'location_box_single', confidence: 1 })),
      segments: cfg.segLens.map((len, idx) => ({
        id: `seg-${idx + 1}`,
        length_m: len,
        trenching_type: cfg.type,
        depth_m: 1.0,
        notes: null,
        confidence: 1,
      })),
      total_distance_m: cfg.segLens.reduce((a, b) => a + b, 0),
      cables: [{ ...cfg.cables, conductor_size: null, confidence: 1 }],
      field_confidence: { points: 1, connections: 1, segments: 1, total_distance_m: 1, cables: 1 },
    };

    const project = buildProjectFromSpec(confirmedSpec);
    projects.push(project);
    assert.ok(project.settings.customNotes.includes('Generated from user-confirmed data'));
  }

  // All 5 drawings must have distinct signatures (no two identical!)
  const signatures = new Set(
    projects.map((p) => `${p.startNode.id}->${p.endNode.id}|${p.segments.map((s) => `${s.length}:${s.layingMethod}`).join(',')}`)
  );
  assert.equal(signatures.size, 5, 'All 5 sketches must produce 5 distinct drawings');
});

test('3. Typed, voiced, and confirmed sketch specs for the same route are equivalent', () => {
  const typed = extractSpecFromTextDeterministic(
    'cable route from L1 to L12, 500 m, 20 m trenchless, 50 m GI pipe, 430 m normal trenching, 7 nos 12 core signalling cables',
    'typed'
  );
  const voice = extractSpecFromTextDeterministic(
    'cable route from L1 to L12, five hundred meters, twenty meters trenchless, fifty meters GI pipe, four hundred thirty meters normal trenching, seven nos twelve core signalling cables',
    'voice'
  );
  const sketched = {
    source_type: 'sketch',
    raw_input: 'route.jpg',
    points: [
      { id: 'L1', label: 'L1', kind: null, confidence: 1 },
      { id: 'L12', label: 'L12', kind: null, confidence: 1 },
    ],
    connections: [{ from: 'L1', to: 'L12', confidence: 1 }],
    segments: [
      { id: 's1', length_m: 20, trenching_type: 'Trenchless-HDD', depth_m: null, notes: null, confidence: 1 },
      { id: 's2', length_m: 50, trenching_type: 'GI Pipe', depth_m: null, notes: null, confidence: 1 },
      { id: 's3', length_m: 430, trenching_type: 'Normal Trenching', depth_m: null, notes: null, confidence: 1 },
    ],
    total_distance_m: 500,
    cables: [{ cable_type: 'Signalling', count: 7, core_count: 12, conductor_size: null, confidence: 1 }],
    labels_notes: [],
    station_section: null,
    work_name: null,
    railway_zone: null,
    division: null,
    field_confidence: { points: 1, connections: 1, segments: 1, total_distance_m: 1, cables: 1 },
  };

  const norm = (s) => ({
    points: s.points.map((p) => p.id),
    segments: s.segments.map((seg) => [seg.length_m, seg.trenching_type]),
    total: s.total_distance_m,
    cables: s.cables.map((c) => [c.count, c.core_count, c.cable_type]),
  });

  assert.deepEqual(norm(typed), norm(voice));
  assert.deepEqual(norm(typed), norm(sketched));
});

test('4. Incomplete input asks for missing data and blocks generation', () => {
  const incomplete = extractSpecFromTextDeterministic('cable route from X1 to X9', 'typed');
  const v = validateDiagramSpec(incomplete);
  assert.equal(v.status, 'needs_review');
  assert.ok(v.missingFields.length >= 2);
  assert.throws(() => buildProjectFromSpec(incomplete));
});

test('5. Segment lengths that do not add up to total are blocked with clear mismatch message', () => {
  const badSum = extractSpecFromTextDeterministic(
    'cable route from L1 to L12, 500 m, 20 m TL, 50 m GI, 400 m NT, 7x12C Signalling',
    'typed'
  );
  const v = validateDiagramSpec(badSum);
  assert.equal(v.status, 'needs_review');
  assert.ok(v.inconsistencies.length === 1);
  assert.match(v.inconsistencies[0], /470 m.*500 m/i);
  assert.throws(() => buildProjectFromSpec(badSum));
});

test('6. No hardcoded sample diagrams and no cloud API keys in production frontend', () => {
  const files = [
    'frontend/src/App.tsx',
    'frontend/src/services/api.ts',
    'frontend/src/services/diagramPipeline.ts',
    'frontend/src/services/onDeviceSketchCv.ts',
    'frontend/src/services/promptParser.ts',
    'frontend/src/services/sketchAnalyzer.ts',
    'frontend/src/components/SimpleApp/SketchImportModal.tsx',
    'frontend/src/components/SimpleApp/SpecReviewModal.tsx',
  ];
  const forbidden = [
    'SAMPLE_PROJECT_REFERENCE',
    'SAMPLE_PROJECT_YARD',
    'proj-sample-l1-l12',
    'generativelanguage.googleapis.com',
    'GEMINI_API_KEY',
    'AIza',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const token of forbidden) {
      assert.equal(content.includes(token), false, `Forbidden token "${token}" found in ${rel}`);
    }
  }
});
