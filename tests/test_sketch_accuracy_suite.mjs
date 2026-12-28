import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseBestSketchOrientation,
  extractSketchGraphPixels,
  precheckSketchPixels,
  rotateRgba,
} from '../frontend/src/services/onDeviceSketchCv.ts';
import {
  buildProjectFromSpec,
  mergeSketchSources,
  parseEngineeringSum,
  parseSummaryBlock,
  validateDiagramSpec,
} from '../frontend/src/services/diagramPipeline.ts';

function makeCanvas(w, h, bg = [248, 248, 245]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = 255;
  }
  return { data, width: w, height: h };
}

function drawRectOutline(buf, x0, y0, x1, y1, color = [25, 25, 30], thickness = 3) {
  const { data, width, height } = buf;
  const setPx = (x, y) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const p = (y * width + x) * 4;
    data[p] = color[0];
    data[p + 1] = color[1];
    data[p + 2] = color[2];
  };
  for (let t = 0; t < thickness; t++) {
    for (let x = x0; x <= x1; x++) {
      setPx(x, y0 + t);
      setPx(x, y1 - t);
    }
    for (let y = y0; y <= y1; y++) {
      setPx(x0 + t, y);
      setPx(x1 - t, y);
    }
  }
}

function drawLine(buf, x0, y0, x1, y1, color = [25, 25, 30], thickness = 3) {
  const { data, width, height } = buf;
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    for (let dy = -Math.floor(thickness / 2); dy <= Math.floor(thickness / 2); dy++) {
      for (let dx = -Math.floor(thickness / 2); dx <= Math.floor(thickness / 2); dx++) {
        const px = x + dx;
        const py = y + dy;
        if (px >= 0 && px < width && py >= 0 && py < height) {
          const p = (py * width + px) * 4;
          data[p] = color[0];
          data[p + 1] = color[1];
          data[p + 2] = color[2];
        }
      }
    }
  }
}

function makeSketchWithNodes(count, w = 420, h = 240, shadow = false, blueInk = false) {
  const buf = makeCanvas(w, h, [246, 245, 240]);
  if (shadow) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const shade = Math.round((x / w) * 45);
        const p = (y * w + x) * 4;
        buf.data[p] = Math.max(0, buf.data[p] - shade);
        buf.data[p + 1] = Math.max(0, buf.data[p + 1] - shade);
        buf.data[p + 2] = Math.max(0, buf.data[p + 2] - shade);
      }
    }
  }
  const color = blueInk ? [28, 68, 175] : [30, 30, 35];
  const gap = Math.floor((w - 80) / Math.max(1, count));
  const centers = [];
  for (let i = 0; i < count; i++) {
    const cx = 40 + i * gap + Math.floor(gap / 2);
    const cy = Math.floor(h / 2);
    drawRectOutline(buf, cx - 18, cy - 18, cx + 18, cy + 18, color, 3);
    centers.push({ cx, cy });
  }
  for (let i = 0; i < centers.length - 1; i++) {
    drawLine(buf, centers[i].cx + 18, centers[i].cy, centers[i + 1].cx - 18, centers[i + 1].cy, color, 3);
  }
  return buf;
}

test('1. Engineering sum parser parses component sums, totals and units', () => {
  const p1 = parseEngineeringSum('14+45+30+196 = 285 mtrs');
  assert.ok(p1);
  assert.deepEqual(p1.components, [14, 45, 30, 196]);
  assert.equal(p1.computedSum, 285);
  assert.equal(p1.writtenTotal, 285);

  const p2 = parseEngineeringSum('150 + 160 + 40 = 350 m');
  assert.ok(p2);
  assert.equal(p2.computedSum, 350);

  const p3 = parseEngineeringSum('10+20+30 mts');
  assert.ok(p3);
  assert.equal(p3.writtenTotal, null);
  assert.equal(p3.computedSum, 60);
});

test('2. Summary block parser & mismatch detection emit non-blocking warnings without silent fixes', () => {
  const entries = parseSummaryBlock('TL: 150+160+40 = 350 mtrs\nTrench = 350 m\nCable = 285 m');
  assert.equal(entries.length, 3);
  assert.equal(entries[0].total_m, 350);
  assert.equal(entries[0].normalized_type, 'Trenchless-HDD');

  const spec = mergeSketchSources(
    {
      source_type: 'sketch',
      raw_input: 'real_sketch.jpg',
      points: [
        { id: 'SPM', label: 'SPM', kind: 'location_box_single', confidence: 0.9 },
        { id: 'BTJ', label: 'BTJ', kind: 'location_box_single', confidence: 0.9 },
      ],
      connections: [{ from: 'SPM', to: 'BTJ', confidence: 0.9 }],
      segments: [
        { id: 's1', length_m: 150, trenching_type: 'Normal Trenching', depth_m: 1.0, notes: null, confidence: 0.9 },
        { id: 's2', length_m: 160, trenching_type: 'Trenchless-HDD', depth_m: 1.5, notes: null, confidence: 0.9 },
      ],
      total_distance_m: null,
      cables: [{ cable_type: 'Signalling', count: 2, core_count: 12, conductor_size: null, confidence: 0.9 }],
      labels_notes: [],
      station_section: 'SPM - BTJ',
      work_name: null,
      railway_zone: null,
      division: null,
      field_confidence: { points: 0.9, connections: 0.9, segments: 0.9, total_distance_m: 0, cables: 0.9 },
    },
    '',
    'Trench = 350 mtrs\nCable = 285 m'
  );

  const v = validateDiagramSpec(spec);
  assert.equal(v.status, 'valid'); // non-blocking!
  assert.ok(v.summaryTotalMismatch);
  assert.equal(v.summaryTotalMismatch.segmentSum, 310);
  assert.equal(v.summaryTotalMismatch.summaryTotal, 350);
  assert.equal(spec.segments[0].length_m, 150); // never silently altered
  assert.equal(spec.segments[1].length_m, 160);
});

test('3. Rotated scans (90, 180, 270 deg) resolve to the same node/connection count', () => {
  const base = makeSketchWithNodes(3);
  const baseRes = extractSketchGraphPixels(base.data, base.width, base.height, 'base.jpg');
  assert.ok(baseRes.ok);

  for (const angle of [90, 180, 270]) {
    const rot = rotateRgba(base.data, base.width, base.height, angle);
    const picked = chooseBestSketchOrientation(rot.data, rot.width, rot.height, `rot${angle}.jpg`);
    assert.ok(picked.outcome.ok, `failed at ${angle} deg`);
    assert.equal(picked.outcome.data.nodes.length, baseRes.data.nodes.length);
    assert.equal(picked.outcome.data.connections.length, baseRes.data.connections.length);
  }
});

test('4. Shadowed and blue-ink sketches still pass precheck and preserve evidence boxes', () => {
  const shadowed = makeSketchWithNodes(3, 420, 240, true, true);
  const res = extractSketchGraphPixels(shadowed.data, shadowed.width, shadowed.height, 'shadow_blue.jpg');
  assert.ok(res.ok, 'shadowed blue-ink sketch should be accepted');
  assert.equal(res.data.nodes.length, 3);
  for (const pt of res.data.spec.points) {
    assert.ok(pt.evidence, 'each detected node should have evidence bbox');
    assert.ok(pt.evidence.x1 > pt.evidence.x0 && pt.evidence.y1 > pt.evidence.y0);
  }
});

test('5. Selfie/skin-tone, colorful photo, and blank page are rejected', () => {
  const blank = makeCanvas(400, 240, [250, 250, 250]);
  assert.equal(precheckSketchPixels(blank.data, blank.width, blank.height).ok, false);

  const selfie = makeCanvas(400, 240, [215, 165, 130]);
  for (let y = 20; y < 200; y++) {
    for (let x = 80; x < 320; x++) {
      const p = (y * 400 + x) * 4;
      selfie.data[p] = 205 + ((x + y) % 15);
      selfie.data[p + 1] = 152 + ((x * 2) % 12);
      selfie.data[p + 2] = 118 + (y % 10);
    }
  }
  assert.equal(precheckSketchPixels(selfie.data, selfie.width, selfie.height).ok, false);

  const colorful = makeCanvas(400, 240, [20, 170, 90]);
  for (let y = 0; y < 240; y++) {
    for (let x = 0; x < 400; x++) {
      const p = (y * 400 + x) * 4;
      colorful.data[p] = (x * 3) % 255;
      colorful.data[p + 1] = (y * 4) % 255;
      colorful.data[p + 2] = 190;
    }
  }
  assert.equal(precheckSketchPixels(colorful.data, colorful.width, colorful.height).ok, false);
});

test('6. 5 different sketches produce 5 distinct Specs', () => {
  const counts = [2, 3, 4, 5, 6];
  const results = counts.map((n) => {
    const s = makeSketchWithNodes(n, 640, 260);
    const r = extractSketchGraphPixels(s.data, s.width, s.height, `sketch_${n}.jpg`);
    assert.ok(r.ok, `sketch_${n} failed: ${r.ok ? '' : r.message}`);
    return r.data.spec.points.length;
  });
  assert.deepEqual(results, counts);
});

test('7. Branch layout Spec builds cleanly with sourceSpec attached for CableRouteSheet', () => {
  const proj = buildProjectFromSpec({
    source_type: 'sketch',
    raw_input: 'branch_test.jpg',
    points: [
      { id: '47/5', label: '47/5', kind: 'ohe_mast', confidence: 0.9 },
      { id: '47/6', label: '47/6', kind: 'ohe_mast', confidence: 0.9 },
      { id: 'LC-47C', label: 'LC-47C', kind: 'lc_gate', confidence: 0.85, branchId: 'b1' },
    ],
    connections: [
      { from: '47/5', to: '47/6', confidence: 0.9 },
      { from: '47/5', to: 'LC-47C', confidence: 0.8, branchId: 'b1' },
    ],
    segments: [
      { id: 's1', length_m: 150, trenching_type: 'Normal Trenching', depth_m: 1.0, notes: null, confidence: 0.9 },
      { id: 's2', length_m: 45, trenching_type: 'Road crossing', depth_m: 1.5, notes: null, confidence: 0.9 },
    ],
    total_distance_m: 195,
    cables: [{ cable_type: 'Signalling', count: 2, core_count: 12, conductor_size: null, confidence: 0.9 }],
    labels_notes: ['OHE mast offset verified'],
    station_section: 'SPM - BTJ',
    work_name: 'SPM - BTJ Cable Route',
    railway_zone: null,
    division: null,
    field_confidence: { points: 0.9, connections: 0.9, segments: 0.9, total_distance_m: 0.9, cables: 0.9 },
    summary_entries: [
      { id: 'sum-1', label: 'Trench', normalized_type: 'trench', components_m: [150, 45], total_m: 195, raw_line: 'Trench: 150+45 = 195 m', confidence: 0.9 },
    ],
  });
  assert.ok(proj.sourceSpec);
  assert.equal(proj.sourceSpec.points.filter((p) => p.branchId).length, 1);
  assert.equal(proj.segments.reduce((a, b) => a + b.length, 0), 195);
});
