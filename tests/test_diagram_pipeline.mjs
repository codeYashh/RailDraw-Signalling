import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { evaluateGrayscaleQuality } from '../frontend/src/services/imageQuality.ts';
import {
  validateSketchImage,
  extractSpecFromSketch,
  extractSpecFromTextDeterministic,
  validateDiagramSpec,
  buildProjectFromSpec,
} from '../frontend/src/services/diagramPipeline.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeGeminiResponse(jsonObj) {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify(jsonObj) }],
          },
        },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('1. Selfie or random object photo is rejected by vision validation', async () => {
  const mockFetch = async () =>
    makeGeminiResponse({
      is_technical_sketch: false,
      confidence: 0.96,
      reason: 'Photo appears to be a human selfie.',
    });

  const res = await validateSketchImage(VALID_PNG_DATA_URL, {
    apiKey: 'test-key-only',
    useBackendProxy: false,
    skipQualityCheck: true,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'NOT_A_SKETCH');
  assert.match(res.message, /doesn't look like a hand-drawn diagram/i);
});

test('1b. Low-confidence sketch (< 0.6) is rejected', async () => {
  const mockFetch = async () =>
    makeGeminiResponse({
      is_technical_sketch: true,
      confidence: 0.45,
      reason: 'Very ambiguous scribbles.',
    });

  const res = await validateSketchImage(VALID_PNG_DATA_URL, {
    apiKey: 'test-key-only',
    useBackendProxy: false,
    skipQualityCheck: true,
    fetchImpl: mockFetch,
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'NOT_A_SKETCH');
});

test('2. Blank, dark, low-res, and blurry images are rejected', () => {
  // Blank white image (300x200)
  const blank = new Uint8Array(300 * 200).fill(255);
  const blankReport = evaluateGrayscaleQuality(blank, 300, 200);
  assert.equal(blankReport.ok, false);
  assert.match(blankReport.issues.join(' '), /blank/i);

  // Low resolution image (100x80)
  const tiny = new Uint8Array(100 * 80).fill(128);
  const tinyReport = evaluateGrayscaleQuality(tiny, 100, 80);
  assert.equal(tinyReport.ok, false);
  assert.match(tinyReport.issues.join(' '), /resolution/i);

  // Blurry smooth gradient image (300x200, sufficient std but near-zero Laplacian variance)
  const blurry = new Uint8Array(300 * 200);
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 300; x++) {
      blurry[y * 300 + x] = Math.round(60 + (x / 299) * 140);
    }
  }
  const blurryReport = evaluateGrayscaleQuality(blurry, 300, 200);
  assert.equal(blurryReport.ok, false);
  assert.match(blurryReport.issues.join(' '), /blurry/i);

  // Crisp high-contrast line sketch (300x200) should PASS
  const crisp = new Uint8Array(300 * 200).fill(245);
  for (let x = 20; x < 280; x++) {
    for (let dy = -1; dy <= 1; dy++) crisp[(100 + dy) * 300 + x] = 15;
  }
  for (let y = 60; y < 140; y++) {
    for (let x = 30; x <= 32; x++) crisp[y * 300 + x] = 15;
    for (let x = 268; x <= 270; x++) crisp[y * 300 + x] = 15;
  }
  const crispReport = evaluateGrayscaleQuality(crisp, 300, 200);
  assert.equal(crispReport.ok, true, `Expected crisp sketch to pass, got: ${crispReport.issues.join('; ')}`);
});

test('3. Two different hand sketches produce two different diagrams matching each sketch', async () => {
  const sketchA = {
    points: [
      { id: 'S1', label: 'S1', kind: null, confidence: 0.95 },
      { id: 'S4', label: 'S4', kind: null, confidence: 0.95 },
    ],
    connections: [{ from: 'S1', to: 'S4', confidence: 0.95 }],
    segments: [
      { length_m: 120, trenching_type: 'Normal Trenching', depth_m: 1.0, notes: null, confidence: 0.9 },
      { length_m: 30, trenching_type: 'GI Pipe', depth_m: 1.2, notes: null, confidence: 0.9 },
    ],
    total_distance_m: 150,
    cables: [{ cable_type: 'Power', count: 2, core_count: 4, conductor_size: '10 sq mm', confidence: 0.9 }],
    labels_notes: ['East yard feed'],
    station_section: 'Alpha - Beta',
    work_name: null,
    railway_zone: 'Central Railway (CR)',
    division: null,
    field_confidence: { points: 0.95, connections: 0.95, segments: 0.9, total_distance_m: 0.9, cables: 0.9 },
  };

  const sketchB = {
    points: [
      { id: 'K10', label: 'K10', kind: null, confidence: 0.92 },
      { id: 'K18', label: 'K18', kind: null, confidence: 0.92 },
    ],
    connections: [{ from: 'K10', to: 'K18', confidence: 0.92 }],
    segments: [
      { length_m: 45, trenching_type: 'Trenchless-HDD', depth_m: 1.5, notes: null, confidence: 0.9 },
      { length_m: 355, trenching_type: 'Normal Trenching', depth_m: 1.0, notes: null, confidence: 0.9 },
    ],
    total_distance_m: 400,
    cables: [{ cable_type: 'Optical Fibre', count: 1, core_count: 24, conductor_size: null, confidence: 0.9 }],
    labels_notes: ['OFC trunk'],
    station_section: 'Gamma - Delta',
    work_name: null,
    railway_zone: 'Western Railway (WR)',
    division: null,
    field_confidence: { points: 0.92, connections: 0.92, segments: 0.9, total_distance_m: 0.9, cables: 0.9 },
  };

  const resA = await extractSpecFromSketch(VALID_PNG_DATA_URL, 'sketch_a.png', {
    apiKey: 'test-key-only',
    useBackendProxy: false,
    fetchImpl: async () => makeGeminiResponse(sketchA),
  });
  const resB = await extractSpecFromSketch(VALID_PNG_DATA_URL, 'sketch_b.png', {
    apiKey: 'test-key-only',
    useBackendProxy: false,
    fetchImpl: async () => makeGeminiResponse(sketchB),
  });

  assert.equal(resA.ok, true);
  assert.equal(resB.ok, true);

  const projA = buildProjectFromSpec(resA.data);
  const projB = buildProjectFromSpec(resB.data);

  assert.notEqual(projA.startNode.id, projB.startNode.id);
  assert.notEqual(projA.endNode.id, projB.endNode.id);
  assert.equal(projA.startNode.id, 'S1');
  assert.equal(projB.startNode.id, 'K10');
  assert.equal(projA.segments.reduce((a, s) => a + s.length, 0), 150);
  assert.equal(projB.segments.reduce((a, s) => a + s.length, 0), 400);
  assert.equal(projA.cables[0].cableType, 'Power');
  assert.equal(projB.cables[0].cableType, 'Optical Fibre');
});

test('4. Typed prompt, voice transcript, and sketch describing the same route yield equivalent specs', async () => {
  const typedSpec = extractSpecFromTextDeterministic(
    'Cable route from P2 to P9, 250 m: 50 m GI pipe, 200 m normal trenching, 3 cables of 12 core signalling',
    'typed'
  );
  const voiceSpec = extractSpecFromTextDeterministic(
    'Cable route from P2 to P9, two hundred fifty meters: fifty meters GI pipe, two hundred meters normal trenching, three cables of twelve core signalling',
    'voice'
  );
  const sketchRes = await extractSpecFromSketch(VALID_PNG_DATA_URL, 'p2_p9.png', {
    apiKey: 'test-key-only',
    useBackendProxy: false,
    fetchImpl: async () =>
      makeGeminiResponse({
        points: [
          { id: 'P2', label: 'P2', kind: null, confidence: 0.9 },
          { id: 'P9', label: 'P9', kind: null, confidence: 0.9 },
        ],
        connections: [{ from: 'P2', to: 'P9', confidence: 0.9 }],
        segments: [
          { length_m: 50, trenching_type: 'GI Pipe', depth_m: null, notes: null, confidence: 0.9 },
          { length_m: 200, trenching_type: 'Normal Trenching', depth_m: null, notes: null, confidence: 0.9 },
        ],
        total_distance_m: 250,
        cables: [{ cable_type: 'Signalling', count: 3, core_count: 12, conductor_size: null, confidence: 0.9 }],
        labels_notes: [],
        station_section: null,
        work_name: null,
        railway_zone: null,
        division: null,
        field_confidence: { points: 0.9, connections: 0.9, segments: 0.9, total_distance_m: 0.9, cables: 0.9 },
      }),
  });
  assert.equal(sketchRes.ok, true);

  const simplify = (s) => ({
    points: s.points.map((p) => p.id),
    segments: s.segments.map((seg) => ({ len: seg.length_m, type: seg.trenching_type })),
    total: s.total_distance_m,
    cables: s.cables.map((c) => ({ type: c.cable_type, count: c.count, core: c.core_count })),
  });

  assert.deepEqual(simplify(typedSpec), simplify(voiceSpec));
  assert.deepEqual(simplify(typedSpec), simplify(sketchRes.data));
});

test('5. Incomplete or inconsistent input asks for missing details instead of inventing them', () => {
  const partial = extractSpecFromTextDeterministic('Cable route from A1 to A5', 'typed');
  const valPartial = validateDiagramSpec(partial);
  assert.equal(valPartial.status, 'needs_review');
  assert.ok(valPartial.missingFields.length >= 2);
  assert.throws(() => buildProjectFromSpec(partial));

  const mismatch = extractSpecFromTextDeterministic(
    'Cable route from A1 to A5, 300 m: 50 m GI pipe, 100 m normal trenching, 2 cables of 12 core signalling',
    'typed'
  );
  const valMismatch = validateDiagramSpec(mismatch);
  assert.equal(valMismatch.status, 'needs_review');
  assert.ok(valMismatch.inconsistencies.length === 1);
  assert.match(valMismatch.inconsistencies[0], /150 m.*300 m/i);
  assert.throws(() => buildProjectFromSpec(mismatch));

  const gibberish = extractSpecFromTextDeterministic('hello how are you today', 'typed');
  const valGibberish = validateDiagramSpec(gibberish);
  assert.equal(valGibberish.status, 'unreadable');
  assert.equal(valGibberish.summaryMessage, 'Could not read a diagram from this input');
});

test('6. Retries once on invalid JSON and returns error without fallback diagram', async () => {
  let calls = 0;
  const badFetch = async () => {
    calls++;
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: 'not valid json {{{' }] } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await validateSketchImage(VALID_PNG_DATA_URL, {
    apiKey: 'test-key-only',
    useBackendProxy: false,
    skipQualityCheck: true,
    fetchImpl: badFetch,
  });

  assert.equal(calls, 2, 'Must retry exactly once before failing');
  assert.equal(res.ok, false);
  assert.equal(res.code, 'INVALID_JSON');
});

test('7. No hardcoded sample diagram exists in production frontend code paths', () => {
  const prodFiles = [
    'frontend/src/App.tsx',
    'frontend/src/services/api.ts',
    'frontend/src/services/promptParser.ts',
    'frontend/src/services/sketchAnalyzer.ts',
    'frontend/src/services/diagramPipeline.ts',
    'frontend/src/constants/railwayData.ts',
    'frontend/src/components/Header.tsx',
    'frontend/src/components/SimpleApp/SketchImportModal.tsx',
    'frontend/src/components/SimpleApp/SpecReviewModal.tsx',
  ];

  const forbidden = [
    'SAMPLE_PROJECT_REFERENCE',
    'SAMPLE_PROJECT_YARD',
    'proj-sample-l1-l12',
    'Ghaziabad - Sahibabad Section',
    'R. K. Sharma',
    '500m Reference',
    'analyzeHandSketchOffline',
  ];

  for (const rel of prodFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const token of forbidden) {
      assert.equal(
        content.includes(token),
        false,
        `Forbidden sample/fallback token "${token}" found in ${rel}`
      );
    }
  }
});
