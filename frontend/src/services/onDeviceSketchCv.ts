import type {
  DiagramSpec,
  ImageQualityReport,
  PipelineOutcome,
  SpecConnection,
  SpecPoint,
  SpecSegment,
} from '../types/spec';

export const ON_DEVICE_THRESHOLDS = {
  MIN_WIDTH: 200,
  MIN_HEIGHT: 150,
  MIN_STD_LUMINANCE: 7,
  MIN_MEAN_LUMINANCE: 80, // Allows indoor/shadowed paper photos while rejecting dark screenshots
  MAX_MEAN_LUMINANCE: 253,
  MIN_LAPLACIAN_VARIANCE: 18, // Allows soft phone camera / WhatsApp compression
  MAX_COLORFUL_PIXEL_RATIO: 0.30, // Allows blue/red ink, stamps, watermarks while rejecting color photos
  MAX_SKIN_TONE_RATIO: 0.22, // Allows desk edge/small warm paper cast while rejecting selfies
  MIN_LIGHT_PAPER_RATIO: 0.35, // Paper dominates even with shadows/borders
  MIN_STROKE_RATIO: 0.0018, // Detects thin pencil strokes while rejecting blank paper
  MAX_STROKE_RATIO: 0.34, // Allows notebook grid lines & dense sketches
};

export interface ExtendedSketchCheckReport extends ImageQualityReport {
  colorfulRatio: number;
  skinToneRatio: number;
  lightPaperRatio: number;
  strokeRatio: number;
  isPaperSketch: boolean;
}

export interface DetectedBox {
  index: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
  pixelCount: number;
  kind: 'circle_or_box';
}

export interface SketchGraphExtraction {
  spec: DiagramSpec;
  nodes: DetectedBox[];
  connections: Array<{ fromIdx: number; toIdx: number }>;
  check: ExtendedSketchCheckReport;
}

const NOT_A_SKETCH_MESSAGE =
  "This doesn't look like a hand-drawn diagram. Please photograph the sketch on plain paper in good light.";

/**
 * Converts RGBA to an ink-enhanced grayscale channel:
 * separates blue/black pen & pencil strokes from yellowish/shadowed paper.
 */
function buildInkEnhancedGray(
  rgba: Uint8ClampedArray | Uint8Array,
  total: number
): Uint8Array {
  const gray = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Boost contrast for blue ballpoint ink (b > r) and dark pencil
    const blueBoost = b > r + 18 ? Math.min(40, (b - r) * 0.7) : 0;
    const minC = Math.min(r, g, b);
    const val = Math.max(0, Math.min(255, Math.round(lum * 0.7 + minC * 0.3 - blueBoost)));
    gray[i] = val;
  }
  return gray;
}

/**
 * Suppresses page-edge scanner borders and tiny corner watermark pixels on a binary mask.
 */
function maskBordersAndCorners(mask: Uint8Array, width: number, height: number): void {
  const padX = Math.max(2, Math.round(width * 0.015));
  const padY = Math.max(2, Math.round(height * 0.015));
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    if (y < padY || y >= height - padY) {
      mask.fill(0, rowOff, rowOff + width);
    } else {
      for (let x = 0; x < padX; x++) {
        mask[rowOff + x] = 0;
        mask[rowOff + width - 1 - x] = 0;
      }
    }
  }
}

/**
 * Estimates small skew angle (-6° to +6°) by maximizing horizontal line projection variance.
 */
export function estimateSkewAngle(mask: Uint8Array, width: number, height: number): number {
  let bestAngle = 0;
  let bestScore = -1;
  const stepY = Math.max(1, Math.floor(height / 140));
  const stepX = Math.max(1, Math.floor(width / 180));

  for (let deg = -6; deg <= 6; deg += 1) {
    const rad = (deg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const rowCounts = new Float32Array(height);
    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        if (!mask[y * width + x]) continue;
        const ry = Math.round(y + (x - width / 2) * sinA);
        if (ry >= 0 && ry < height) rowCounts[ry] += 1;
      }
    }
    let sq = 0;
    for (let i = 0; i < height; i++) {
      sq += rowCounts[i] * rowCounts[i];
    }
    if (sq > bestScore) {
      bestScore = sq;
      bestAngle = deg;
    }
  }
  return bestAngle;
}

/**
 * Computes adaptive-thresholded ink stroke mask (1 = dark stroke, 0 = paper)
 * after grayscale conversion and light 3x3 box denoising.
 */
function buildAdaptiveStrokeMask(
  gray: Uint8Array,
  width: number,
  height: number,
  meanLum: number
): Uint8Array {
  // 3x3 light denoise
  const smooth = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      let cnt = 0;
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(height - 1, y + 1);
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          acc += gray[yy * width + xx];
          cnt++;
        }
      }
      smooth[y * width + x] = Math.round(acc / cnt);
    }
  }

  // Integral image for fast shadow-resistant local mean
  const integral = new Uint32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    for (let x = 0; x < width; x++) {
      rowSum += smooth[y * width + x];
      integral[(y + 1) * (width + 1) + (x + 1)] =
        integral[y * (width + 1) + (x + 1)] + rowSum;
    }
  }

  const mask = new Uint8Array(width * height);
  const radius = Math.max(8, Math.round(Math.min(width, height) * 0.04));
  const bias = meanLum > 175 ? 18 : 14;
  const maxInkLum = Math.min(185, meanLum - 14);

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const localSum =
        integral[(y1 + 1) * (width + 1) + (x1 + 1)] -
        integral[y0 * (width + 1) + (x1 + 1)] -
        integral[(y1 + 1) * (width + 1) + x0] +
        integral[y0 * (width + 1) + x0];
      const localMean = localSum / area;
      const v = smooth[y * width + x];
      mask[y * width + x] = v < localMean - bias && v < maxInkLum ? 1 : 0;
    }
  }

  return mask;
}

/**
 * Pure on-device pre-check on RGBA pixel buffer.
 * Rejects: low-res, blank, too dark, overexposed, blurry, colorful photos, selfies/skin-heavy photos,
 * and dark/dense UI screenshots.
 */
export function precheckSketchPixels(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): ExtendedSketchCheckReport {
  const issues: string[] = [];
  const total = Math.max(1, width * height);

  if (width < ON_DEVICE_THRESHOLDS.MIN_WIDTH || height < ON_DEVICE_THRESHOLDS.MIN_HEIGHT) {
    issues.push(
      `Image resolution is too low (${width}x${height}). Minimum required is ${ON_DEVICE_THRESHOLDS.MIN_WIDTH}x${ON_DEVICE_THRESHOLDS.MIN_HEIGHT} px.`
    );
  }

  const gray = new Uint8Array(total);
  let sumLum = 0;
  let colorful = 0;
  let skinTone = 0;
  let lightPaper = 0;

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    gray[i] = lum;
    sumLum += lum;

    if (lum >= 145) lightPaper++;

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
    if (sat > 0.28 && maxC > 45) colorful++;

    // YCbCr skin-tone detector (conservative selfie / portrait rejection)
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    if (lum > 70 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && sat > 0.15) {
      skinTone++;
    }
  }

  const mean = sumLum / total;
  let sqDiff = 0;
  for (let i = 0; i < total; i++) {
    const d = gray[i] - mean;
    sqDiff += d * d;
  }
  const std = Math.sqrt(sqDiff / total);

  // Laplacian variance for blur detection
  let lapSum = 0;
  let lapSq = 0;
  let lapN = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const lap =
        gray[idx - width] + gray[idx + width] + gray[idx - 1] + gray[idx + 1] - 4 * gray[idx];
      lapSum += lap;
      lapSq += lap * lap;
      lapN++;
    }
  }
  const lapMean = lapN > 0 ? lapSum / lapN : 0;
  const lapVar = lapN > 0 ? Math.max(0, lapSq / lapN - lapMean * lapMean) : 0;

  const colorfulRatio = colorful / total;
  const skinToneRatio = skinTone / total;
  const lightPaperRatio = lightPaper / total;

  const mask = buildAdaptiveStrokeMask(gray, width, height, mean);
  let strokeCount = 0;
  for (let i = 0; i < total; i++) {
    if (mask[i]) strokeCount++;
  }
  const strokeRatio = strokeCount / total;

  if (std < ON_DEVICE_THRESHOLDS.MIN_STD_LUMINANCE || strokeRatio < ON_DEVICE_THRESHOLDS.MIN_STROKE_RATIO) {
    issues.push('This image appears to be blank paper with no visible diagram strokes.');
  } else {
    if (mean < ON_DEVICE_THRESHOLDS.MIN_MEAN_LUMINANCE) {
      issues.push(NOT_A_SKETCH_MESSAGE);
    }
    if (mean > ON_DEVICE_THRESHOLDS.MAX_MEAN_LUMINANCE) {
      issues.push('This image is too washed out or blank. Please take a clearer photo.');
    }
    if (lapVar < ON_DEVICE_THRESHOLDS.MIN_LAPLACIAN_VARIANCE) {
      issues.push('This image is too blurry to read. Please photograph the sketch clearly in focus.');
    }
    if (skinToneRatio > ON_DEVICE_THRESHOLDS.MAX_SKIN_TONE_RATIO) {
      issues.push(NOT_A_SKETCH_MESSAGE);
    } else if (colorfulRatio > ON_DEVICE_THRESHOLDS.MAX_COLORFUL_PIXEL_RATIO) {
      issues.push(NOT_A_SKETCH_MESSAGE);
    } else if (lightPaperRatio < ON_DEVICE_THRESHOLDS.MIN_LIGHT_PAPER_RATIO) {
      issues.push(NOT_A_SKETCH_MESSAGE);
    } else if (strokeRatio > ON_DEVICE_THRESHOLDS.MAX_STROKE_RATIO) {
      issues.push(NOT_A_SKETCH_MESSAGE);
    }
  }

  return {
    ok: issues.length === 0,
    width,
    height,
    meanLuminance: Math.round(mean * 10) / 10,
    stdLuminance: Math.round(std * 10) / 10,
    sharpness: Math.round(lapVar * 10) / 10,
    colorfulRatio: Math.round(colorfulRatio * 1000) / 1000,
    skinToneRatio: Math.round(skinToneRatio * 1000) / 1000,
    lightPaperRatio: Math.round(lightPaperRatio * 1000) / 1000,
    strokeRatio: Math.round(strokeRatio * 1000) / 1000,
    isPaperSketch: issues.length === 0,
    issues: Array.from(new Set(issues)),
  };
}

/**
 * Pure on-device graph extraction from a pre-checked sketch RGBA buffer.
 * Detects closed circular/rectangular node regions and verifying connecting ink strokes.
 * NEVER invents text labels, distances, trench types, or cable counts — leaves unread values null
 * with low confidence so the user MUST fill/confirm them on the mandatory Review & Edit screen.
 */
export function extractSketchGraphPixels(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  sourceName: string = 'sketch.jpg'
): PipelineOutcome<SketchGraphExtraction> {
  const check = precheckSketchPixels(rgba, width, height);
  if (!check.ok) {
    return {
      ok: false,
      code: 'NOT_A_SKETCH',
      message: check.issues[0] || NOT_A_SKETCH_MESSAGE,
    };
  }

  const total = width * height;
  const gray = buildInkEnhancedGray(rgba, total);
  let sum = 0;
  for (let i = 0; i < total; i++) {
    sum += gray[i];
  }
  const mask = buildAdaptiveStrokeMask(gray, width, height, sum / total);
  maskBordersAndCorners(mask, width, height);

  // Connected-component analysis on stroke pixels
  const visited = new Uint8Array(total);
  const minNodeDim = Math.max(14, Math.round(Math.min(width, height) * 0.055));
  const maxNodeW = Math.round(width * 0.42);
  const maxNodeH = Math.round(height * 0.55);

  const candidates: DetectedBox[] = [];
  const stack: number[] = [];

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const start = y * width + x;
      if (!mask[start] || visited[start]) continue;

      let x0 = x;
      let y0 = y;
      let x1 = x;
      let y1 = y;
      let count = 0;

      stack.push(start);
      visited[start] = 1;

      while (stack.length > 0) {
        const idx = stack.pop()!;
        const cx = idx % width;
        const cy = (idx - cx) / width;
        count++;
        if (cx < x0) x0 = cx;
        if (cx > x1) x1 = cx;
        if (cy < y0) y0 = cy;
        if (cy > y1) y1 = cy;

        // 8-neighborhood
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (mask[nIdx] && !visited[nIdx]) {
              visited[nIdx] = 1;
              stack.push(nIdx);
            }
          }
        }
      }

      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      const aspect = bw / Math.max(1, bh);

      // Hollow closed shape filter (box or circle): reasonable size, compact aspect ratio, low fill ratio
      if (
        bw >= minNodeDim &&
        bh >= minNodeDim &&
        bw <= maxNodeW &&
        bh <= maxNodeH &&
        aspect >= 0.35 &&
        aspect <= 3.0
      ) {
        const fillRatio = count / (bw * bh);
        if (fillRatio >= 0.04 && fillRatio <= 0.45) {
          candidates.push({
            index: candidates.length,
            x0,
            y0,
            x1,
            y1,
            cx: Math.round((x0 + x1) / 2),
            cy: Math.round((y0 + y1) / 2),
            width: bw,
            height: bh,
            pixelCount: count,
            kind: 'circle_or_box',
          });
        }
      }
    }
  }

  // Fallback for connected single-component sketches (lines touching boxes):
  // find vertical band intersections along dominant horizontal line(s).
  let nodes: DetectedBox[] = [];
  if (candidates.length >= 2) {
    nodes = candidates.sort((a, b) => a.cx - b.cx).slice(0, 10);
  } else {
    // Column-density peak detector specifically looking for hollow node columns
    const colDensity = new Float32Array(width);
    for (let x = 0; x < width; x++) {
      let c = 0;
      for (let y = Math.round(height * 0.1); y < Math.round(height * 0.9); y++) {
        if (mask[y * width + x]) c++;
      }
      colDensity[x] = c / Math.max(1, height * 0.8);
    }

    const threshold = Math.max(0.08, check.strokeRatio * 2.4);
    const groups: Array<{ x0: number; x1: number }> = [];
    let inGroup = false;
    let gStart = 0;
    for (let x = Math.round(width * 0.03); x < Math.round(width * 0.97); x++) {
      if (colDensity[x] >= threshold) {
        if (!inGroup) {
          inGroup = true;
          gStart = x;
        }
      } else if (inGroup) {
        groups.push({ x0: gStart, x1: x - 1 });
        inGroup = false;
      }
    }
    if (inGroup) groups.push({ x0: gStart, x1: Math.round(width * 0.97) });

    // Merge left/right vertical walls belonging to the same box/circle without merging adjacent boxes
    const merged: Array<{ x0: number; x1: number }> = [];
    const mergeGap = Math.min(38, Math.max(12, Math.round(width * 0.08)));
    for (const g of groups) {
      if (merged.length > 0 && g.x0 - merged[merged.length - 1].x1 <= mergeGap) {
        merged[merged.length - 1].x1 = g.x1;
      } else {
        merged.push({ ...g });
      }
    }

    for (const m of merged) {
      let minY = height;
      let maxY = 0;
      let pcnt = 0;
      for (let y = 0; y < height; y++) {
        for (let x = m.x0; x <= m.x1; x++) {
          if (mask[y * width + x]) {
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            pcnt++;
          }
        }
      }
      if (maxY - minY >= minNodeDim && m.x1 - m.x0 >= Math.max(8, minNodeDim * 0.5)) {
        nodes.push({
          index: nodes.length,
          x0: m.x0,
          y0: minY,
          x1: m.x1,
          y1: maxY,
          cx: Math.round((m.x0 + m.x1) / 2),
          cy: Math.round((minY + maxY) / 2),
          width: m.x1 - m.x0 + 1,
          height: maxY - minY + 1,
          pixelCount: pcnt,
          kind: 'circle_or_box',
        });
      }
    }
  }

  // Re-index left-to-right
  nodes = nodes.sort((a, b) => a.cx - b.cx).map((n, i) => ({ ...n, index: i }));

  if (nodes.length < 2) {
    return {
      ok: false,
      code: 'UNREADABLE',
      message:
        'Could not read a diagram from this image. Draw locations as clear circles or boxes connected by straight lines on plain white paper.',
    };
  }

  // Check for dark ink line connecting each adjacent pair of nodes
  const connections: Array<{ fromIdx: number; toIdx: number }> = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const startX = Math.min(width - 1, a.x1 + 2);
    const endX = Math.max(startX + 1, b.x0 - 2);
    const span = Math.max(1, endX - startX);
    let colsWithInk = 0;
    const bandHalf = Math.max(10, Math.round(Math.max(a.height, b.height) * 0.45));

    for (let x = startX; x <= endX; x++) {
      const t = (x - startX) / span;
      const expectedY = Math.round(a.cy + t * (b.cy - a.cy));
      let hit = false;
      for (let y = Math.max(0, expectedY - bandHalf); y <= Math.min(height - 1, expectedY + bandHalf); y++) {
        if (mask[y * width + x]) {
          hit = true;
          break;
        }
      }
      if (hit) colsWithInk++;
    }

    // Require at least 45% continuity along the span (or very close adjacent boxes)
    if (span <= 8 || colsWithInk / span >= 0.45) {
      connections.push({ fromIdx: i, toIdx: i + 1 });
    }
  }

  if (connections.length === 0) {
    return {
      ok: false,
      code: 'UNREADABLE',
      message:
        'Could not read a diagram from this image. Found boxes/circles, but no connecting route line between them.',
    };
  }

  // Build DRAFT spec with EMPTY labels/lengths/types/cables (never invent data!)
  // Attach normalized evidence bounding boxes so tapping a field highlights its spot on the sketch.
  const points: SpecPoint[] = nodes.map((n) => ({
    id: '',
    label: '',
    kind: n.kind,
    confidence: 0.35, // Unread on-device without handwriting OCR — user MUST confirm
    evidence: {
      x0: Math.max(0, Math.min(1, n.x0 / Math.max(1, width))),
      y0: Math.max(0, Math.min(1, n.y0 / Math.max(1, height))),
      x1: Math.max(0, Math.min(1, n.x1 / Math.max(1, width))),
      y1: Math.max(0, Math.min(1, n.y1 / Math.max(1, height))),
      source: 'cv',
    },
  }));

  const specConnections: SpecConnection[] = connections.map((c) => ({
    from: `NODE_${c.fromIdx + 1}`,
    to: `NODE_${c.toIdx + 1}`,
    confidence: 0.75,
  }));

  const segments: SpecSegment[] = connections.map((_, idx) => ({
    id: `seg-cv-${idx + 1}`,
    length_m: null,
    trenching_type: null,
    depth_m: null,
    notes: null,
    confidence: 0.3, // User must enter exact length & laying method written on sketch
  }));

  const spec: DiagramSpec = {
    source_type: 'sketch',
    raw_input: sourceName,
    points,
    connections: specConnections,
    segments,
    total_distance_m: null,
    cables: [],
    labels_notes: [],
    station_section: null,
    work_name: null,
    railway_zone: null,
    division: null,
    field_confidence: {
      points: 0.35,
      connections: 0.75,
      segments: 0.3,
      total_distance_m: 0,
      cables: 0,
    },
  };

  return {
    ok: true,
    data: {
      spec,
      nodes,
      connections,
      check,
    },
  };
}

/**
 * Pure RGBA pixel rotation by 0, 90, 180, or 270 degrees clockwise.
 */
export function rotateRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  degrees: 0 | 90 | 180 | 270
): { data: Uint8ClampedArray; width: number; height: number } {
  if (degrees === 0) {
    return { data: new Uint8ClampedArray(rgba), width, height };
  }
  const outW = degrees === 90 || degrees === 270 ? height : width;
  const outH = degrees === 90 || degrees === 270 ? width : height;
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let nx = x;
      let ny = y;
      if (degrees === 90) {
        nx = height - 1 - y;
        ny = x;
      } else if (degrees === 180) {
        nx = width - 1 - x;
        ny = height - 1 - y;
      } else if (degrees === 270) {
        nx = y;
        ny = width - 1 - x;
      }
      const src = (y * width + x) * 4;
      const dst = (ny * outW + nx) * 4;
      out[dst] = rgba[src];
      out[dst + 1] = rgba[src + 1];
      out[dst + 2] = rgba[src + 2];
      out[dst + 3] = rgba[src + 3];
    }
  }
  return { data: out, width: outW, height: outH };
}

/**
 * Tries 0°, 90°, 180°, and 270° rotations and picks the orientation with the
 * best extracted sketch graph score (number of nodes, connections, and landscape layout preference).
 */
export function chooseBestSketchOrientation(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  fileName: string = 'sketch.jpg'
): {
  bestAngle: 0 | 90 | 180 | 270;
  outcome: PipelineOutcome<SketchGraphExtraction>;
  rotated: { data: Uint8ClampedArray<ArrayBufferLike>; width: number; height: number };
} {
  const angles: Array<0 | 90 | 180 | 270> = [0, 90, 180, 270];
  let bestAngle: 0 | 90 | 180 | 270 = 0;
  let bestScore = -1;
  let bestOutcome: PipelineOutcome<SketchGraphExtraction> | null = null;
  let bestRotated: { data: Uint8ClampedArray<ArrayBufferLike>; width: number; height: number } = {
    data: new Uint8ClampedArray(rgba),
    width,
    height,
  };

  for (const angle of angles) {
    const rot = rotateRgba(rgba, width, height, angle);
    const out = extractSketchGraphPixels(rot.data, rot.width, rot.height, fileName);
    if (!out.ok) {
      if (angle === 0) bestOutcome = out;
      continue;
    }
    // Prefer strong node+connection counts, and prefer horizontal/landscape route layouts
    const landscapeBonus = rot.width >= rot.height ? 2 : 0;
    const nodeSpan =
      out.data.nodes.length >= 2
        ? (out.data.nodes[out.data.nodes.length - 1].cx - out.data.nodes[0].cx) / Math.max(1, rot.width)
        : 0;
    const angleTieBreak = angle === 0 ? 0.2 : 0;
    const score =
      out.data.connections.length * 10 +
      out.data.nodes.length * 4 +
      nodeSpan * 3 +
      landscapeBonus +
      angleTieBreak;

    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
      bestOutcome = out;
      bestRotated = rot;
    }
  }

  if (!bestOutcome) {
    bestOutcome = extractSketchGraphPixels(rgba, width, height, fileName);
  }

  return { bestAngle, outcome: bestOutcome, rotated: bestRotated };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the uploaded image file.'));
    img.src = src;
  });
}

/**
 * Browser on-device sketch analyzer: runs completely offline on HTML5 Canvas.
 * Supports automatic 0/90/180/270° rotation detection for sideways-scanned drawings.
 * Returns the extraction result plus an annotated overlay data URL showing detected nodes and lines.
 */
export async function analyzeSketchOnDevice(
  imageDataUrl: string,
  fileName: string = 'sketch.jpg',
  options: { autoRotate?: boolean } = {}
): Promise<
  PipelineOutcome<
    SketchGraphExtraction & {
      overlayDataUrl: string;
      rotatedDataUrl: string;
      appliedRotation: 0 | 90 | 180 | 270;
      maskDataUrl?: string;
      debugStats?: {
        width: number;
        height: number;
        appliedRotation: 0 | 90 | 180 | 270;
        skewDeg: number;
        nodesDetected: number;
        connectionsDetected: number;
        check: ExtendedSketchCheckReport;
      };
    }
  >
> {
  let img: HTMLImageElement;
  try {
    img = await loadImage(imageDataUrl);
  } catch (err) {
    return {
      ok: false,
      code: 'INVALID_IMAGE',
      message: err instanceof Error ? err.message : 'Could not read image file.',
    };
  }

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (origW < ON_DEVICE_THRESHOLDS.MIN_WIDTH || origH < ON_DEVICE_THRESHOLDS.MIN_HEIGHT) {
    return {
      ok: false,
      code: 'INVALID_IMAGE',
      message: `Image resolution is too low (${origW}x${origH}). Please upload a photo at least ${ON_DEVICE_THRESHOLDS.MIN_WIDTH}x${ON_DEVICE_THRESHOLDS.MIN_HEIGHT} px.`,
    };
  }

  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(origW, origH));
  const w = Math.max(ON_DEVICE_THRESHOLDS.MIN_WIDTH, Math.round(origW * scale));
  const h = Math.max(ON_DEVICE_THRESHOLDS.MIN_HEIGHT, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { ok: false, code: 'INVALID_IMAGE', message: 'Canvas is unavailable on this device.' };
  }

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Yield briefly so the UI progress indicator can paint
  await new Promise((r) => setTimeout(r, 16));

  let appliedRotation: 0 | 90 | 180 | 270 = 0;
  let outcome: PipelineOutcome<SketchGraphExtraction>;
  let finalW = w;
  let finalH = h;
  let finalData: Uint8ClampedArray<ArrayBufferLike> = new Uint8ClampedArray(data);

  if (options.autoRotate !== false) {
    const picked = chooseBestSketchOrientation(data, w, h, fileName);
    appliedRotation = picked.bestAngle;
    outcome = picked.outcome;
    finalW = picked.rotated.width;
    finalH = picked.rotated.height;
    finalData = picked.rotated.data;
  } else {
    outcome = extractSketchGraphPixels(data, w, h, fileName);
  }

  if (!outcome.ok) return outcome;

  // Build rotated clean image canvas
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = finalW;
  rotCanvas.height = finalH;
  const rctx = rotCanvas.getContext('2d')!;
  rctx.putImageData(new ImageData(new Uint8ClampedArray(finalData), finalW, finalH), 0, 0);
  const rotatedDataUrl = rotCanvas.toDataURL('image/jpeg', 0.88);

  // Draw overlay highlighting detected nodes & route connections
  const ov = document.createElement('canvas');
  ov.width = finalW;
  ov.height = finalH;
  const octx = ov.getContext('2d')!;
  octx.drawImage(rotCanvas, 0, 0);

  octx.strokeStyle = '#0EA5E9';
  octx.lineWidth = Math.max(3, Math.round(finalH * 0.008));
  for (const c of outcome.data.connections) {
    const a = outcome.data.nodes[c.fromIdx];
    const b = outcome.data.nodes[c.toIdx];
    octx.beginPath();
    octx.moveTo(a.cx, a.cy);
    octx.lineTo(b.cx, b.cy);
    octx.stroke();
  }

  for (let i = 0; i < outcome.data.nodes.length; i++) {
    const n = outcome.data.nodes[i];
    octx.fillStyle = 'rgba(244, 63, 94, 0.16)';
    octx.strokeStyle = '#E11D48';
    octx.lineWidth = 2.5;
    octx.fillRect(n.x0, n.y0, n.width, n.height);
    octx.strokeRect(n.x0, n.y0, n.width, n.height);

    octx.fillStyle = '#E11D48';
    octx.fillRect(n.x0, Math.max(0, n.y0 - 20), 28, 18);
    octx.fillStyle = '#FFFFFF';
    octx.font = 'bold 11px sans-serif';
    octx.fillText(`#${i + 1}`, n.x0 + 5, Math.max(13, n.y0 - 7));
  }

  return {
    ok: true,
    data: {
      ...outcome.data,
      overlayDataUrl: ov.toDataURL('image/jpeg', 0.88),
      rotatedDataUrl,
      appliedRotation,
      maskDataUrl: (() => {
        const g = buildInkEnhancedGray(finalData, finalW * finalH);
        let s = 0;
        for (let i = 0; i < g.length; i++) s += g[i];
        const m = buildAdaptiveStrokeMask(g, finalW, finalH, s / Math.max(1, g.length));
        maskBordersAndCorners(m, finalW, finalH);
        const mc = document.createElement('canvas');
        mc.width = finalW;
        mc.height = finalH;
        const mctx = mc.getContext('2d')!;
        const imgd = mctx.createImageData(finalW, finalH);
        for (let i = 0; i < m.length; i++) {
          const v = m[i] ? 15 : 248;
          const p = i * 4;
          imgd.data[p] = v;
          imgd.data[p + 1] = v;
          imgd.data[p + 2] = v;
          imgd.data[p + 3] = 255;
        }
        mctx.putImageData(imgd, 0, 0);
        return mc.toDataURL('image/png');
      })(),
      debugStats: {
        width: finalW,
        height: finalH,
        appliedRotation,
        skewDeg: (() => {
          const g = buildInkEnhancedGray(finalData, finalW * finalH);
          let s = 0;
          for (let i = 0; i < g.length; i++) s += g[i];
          const m = buildAdaptiveStrokeMask(g, finalW, finalH, s / Math.max(1, g.length));
          return estimateSkewAngle(m, finalW, finalH);
        })(),
        nodesDetected: outcome.data.nodes.length,
        connectionsDetected: outcome.data.connections.length,
        check: outcome.data.check,
      },
    },
  };
}
