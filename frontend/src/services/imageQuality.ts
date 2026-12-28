import type { ImageQualityReport } from '../types/spec';

export const IMAGE_QUALITY_THRESHOLDS = {
  MIN_WIDTH: 200,
  MIN_HEIGHT: 150,
  MIN_STD_LUMINANCE: 10, // Below this => blank / flat single-color image
  MIN_MEAN_LUMINANCE: 28, // Below this => too dark
  MAX_MEAN_LUMINANCE: 252, // Above this => washed out / blank white
  MIN_LAPLACIAN_VARIANCE: 35, // Below this => too blurry
};

/**
 * Pure grayscale image quality validator (works in both Node tests and browser Canvas).
 * Checks minimum resolution, blank/uniform image, exposure (too dark/bright), and blur (Laplacian variance).
 */
export function evaluateGrayscaleQuality(
  gray: Uint8Array,
  width: number,
  height: number
): ImageQualityReport {
  const issues: string[] = [];

  if (width < IMAGE_QUALITY_THRESHOLDS.MIN_WIDTH || height < IMAGE_QUALITY_THRESHOLDS.MIN_HEIGHT) {
    issues.push(
      `Image resolution is too low (${width}x${height}). Please upload an image at least ${IMAGE_QUALITY_THRESHOLDS.MIN_WIDTH}x${IMAGE_QUALITY_THRESHOLDS.MIN_HEIGHT} px.`
    );
  }

  const n = Math.max(1, width * height);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += gray[i];
  }
  const mean = sum / n;

  let sqDiffSum = 0;
  for (let i = 0; i < n; i++) {
    const d = gray[i] - mean;
    sqDiffSum += d * d;
  }
  const std = Math.sqrt(sqDiffSum / n);

  // Discrete 3x3 Laplacian variance for blur estimation
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const lap =
        gray[idx - width] +
        gray[idx + width] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }
  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const lapVariance = lapCount > 0 ? Math.max(0, lapSqSum / lapCount - lapMean * lapMean) : 0;

  if (std < IMAGE_QUALITY_THRESHOLDS.MIN_STD_LUMINANCE) {
    issues.push('This image appears to be blank or uniform. Please upload a clear sketch with visible lines and labels.');
  } else {
    if (mean < IMAGE_QUALITY_THRESHOLDS.MIN_MEAN_LUMINANCE) {
      issues.push('This image is too dark to read. Please take a well-lit photo of your sketch.');
    } else if (mean > IMAGE_QUALITY_THRESHOLDS.MAX_MEAN_LUMINANCE) {
      issues.push('This image is overexposed or blank white. Please upload a clearer sketch photo.');
    }

    if (lapVariance < IMAGE_QUALITY_THRESHOLDS.MIN_LAPLACIAN_VARIANCE) {
      issues.push('This image is too blurry to read. Please upload a sharper, in-focus photo of your sketch.');
    }
  }

  return {
    ok: issues.length === 0,
    width,
    height,
    meanLuminance: Math.round(mean * 10) / 10,
    stdLuminance: Math.round(std * 10) / 10,
    sharpness: Math.round(lapVariance * 10) / 10,
    issues,
  };
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the uploaded image file.'));
    img.src = dataUrl;
  });
}

/**
 * Browser helper: runs basic quality checks on an uploaded image data URL using HTML5 canvas.
 */
export async function checkImageQuality(imageDataUrl: string): Promise<ImageQualityReport> {
  const img = await loadImage(imageDataUrl);
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;

  // Analyze at original size up to 640px wide for fast Laplacian calculation
  const scale = Math.min(1, 640 / Math.max(origW, origH, 1));
  const w = Math.max(1, Math.round(origW * scale));
  const h = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas context is unavailable for image quality checks.');
  }
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    gray[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  }

  const report = evaluateGrayscaleQuality(gray, origW, origH);
  // If we downscaled for speed, ensure resolution check uses original dimensions
  return {
    ...report,
    width: origW,
    height: origH,
  };
}
