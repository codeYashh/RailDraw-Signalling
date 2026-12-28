import React, { useState, useEffect, useCallback } from 'react';
import { X, ScanLine, RefreshCw, AlertCircle, HelpCircle, RotateCw } from 'lucide-react';
import { analyzeSketchOnDevice } from '../../services/onDeviceSketchCv';
import { DiagramSpec } from '../../types/spec';
import { DrawingProject } from '../../types/drawing';
import { Button } from '../ui/Button';
import { SpecReviewModal } from './SpecReviewModal';

interface SketchImportModalProps {
  isOpen: boolean;
  imageDataUrl: string | null;
  fileName?: string;
  onClose: () => void;
  onGenerateProject: (project: DrawingProject, summary: string, confirmedSpec?: DiagramSpec) => void;
  onPickAnotherImage: () => void;
  onOpenHelp?: () => void;
}

function rotateDataUrl90(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalHeight || img.height;
      c.height = img.naturalWidth || img.width;
      const ctx = c.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      resolve(c.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('Could not rotate image'));
    img.src = dataUrl;
  });
}

export const SketchImportModal: React.FC<SketchImportModalProps> = ({
  isOpen,
  imageDataUrl,
  fileName,
  onClose,
  onGenerateProject,
  onPickAnotherImage,
  onOpenHelp,
}) => {
  const [stage, setStage] = useState<'idle' | 'analyzing' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [workingUrl, setWorkingUrl] = useState<string | null>(null);
  const [overlayUrl, setOverlayUrl] = useState<string | null>(null);
  const [maskUrl, setMaskUrl] = useState<string | null>(null);
  const [debugStats, setDebugStats] = useState<Record<string, unknown> | null>(null);
  const [showDebug, setShowDebug] = useState<boolean>(false);
  const [appliedRotation, setAppliedRotation] = useState<0 | 90 | 180 | 270>(0);
  const [draftSpec, setDraftSpec] = useState<DiagramSpec | null>(null);
  const [showReview, setShowReview] = useState<boolean>(false);

  const runOnDevice = useCallback(
    async (srcUrl: string, autoRotate: boolean) => {
      setStage('analyzing');
      setError(null);
      setOverlayUrl(null);
      setDraftSpec(null);
      setShowReview(false);

      const outcome = await analyzeSketchOnDevice(srcUrl, fileName || 'hand_sketch.jpg', {
        autoRotate,
      });
      if (!outcome.ok) {
        setStage('error');
        setError(outcome.message);
        return;
      }

      setWorkingUrl(outcome.data.rotatedDataUrl);
      setOverlayUrl(outcome.data.overlayDataUrl);
      setMaskUrl(outcome.data.maskDataUrl || null);
      setDebugStats(outcome.data.debugStats || null);
      setAppliedRotation(outcome.data.appliedRotation);
      setDraftSpec(outcome.data.spec);
      setStage('ready');
      setShowReview(true);
    },
    [fileName]
  );

  useEffect(() => {
    if (!isOpen || !imageDataUrl) return;
    setWorkingUrl(imageDataUrl);
    runOnDevice(imageDataUrl, true);
  }, [isOpen, imageDataUrl, runOnDevice]);

  const handleManualRotate = async () => {
    const base = workingUrl || imageDataUrl;
    if (!base) return;
    try {
      const next = await rotateDataUrl90(base);
      setWorkingUrl(next);
      await runOnDevice(next, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rotate image.');
      setStage('error');
      setShowReview(false);
    }
  };

  if (!isOpen) return null;

  if (showReview && draftSpec) {
    return (
      <div className="contents">
        <SpecReviewModal
          isOpen={true}
          initialSpec={draftSpec}
          previewImageUrl={showDebug && maskUrl ? maskUrl : overlayUrl || workingUrl || imageDataUrl}
          rotationLabel={appliedRotation ? `Auto ${appliedRotation}° • Rotate` : 'Rotate 90°'}
          onRotateImage={handleManualRotate}
          onClose={() => {
            setShowReview(false);
            onClose();
          }}
          onConfirmProject={(project, summary, confirmedSpec) => {
            setShowReview(false);
            onGenerateProject(project, summary, confirmedSpec);
          }}
        />
        {debugStats && (
          <button
            type="button"
            onClick={() => setShowDebug((v) => !v)}
            className="fixed bottom-3 left-3 z-[60] px-2.5 py-1 rounded-full bg-black/70 text-[10px] font-mono text-white/80 hover:text-white border border-white/20"
            title="Toggle hidden CV debug mask view"
          >
            {showDebug ? 'CV Mask ON' : 'CV Debug'}
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-md animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sketch-import-title"
    >
      <div className="w-full max-w-lg bg-surface-card text-ink-primary rounded-3xl border border-line/70 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 flex items-center justify-between border-b border-line/50 bg-surface-subtle/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <ScanLine className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="sketch-import-title" className="text-base font-bold truncate">
                On-Device Sketch Scanner
              </h2>
              <p className="text-xs text-ink-muted truncate">
                100% Offline • Auto-rotates sideways scans
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="liquid-glass-icon-btn min-h-[36px] min-w-[36px] p-1.5"
            aria-label="Close sketch scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="rounded-2xl border border-line/70 bg-[#0B121B] flex items-center justify-center min-h-[180px] max-h-[260px] overflow-hidden relative">
            {(workingUrl || imageDataUrl) && (
              <img
                src={workingUrl || imageDataUrl || ''}
                alt="Uploaded sketch"
                className="max-h-[260px] w-auto object-contain"
              />
            )}
            {stage === 'analyzing' && (
              <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-white">
                <RefreshCw className="w-6 h-6 animate-spin text-sky-400" />
                <span className="text-xs font-bold">
                  Checking quality, orientation &amp; detecting nodes...
                </span>
              </div>
            )}
          </div>

          {stage === 'error' && error && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-status-error-bg border border-status-error-border text-status-error text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Could not read a diagram from this image</p>
                <p>{error}</p>
              </div>
            </div>
          )}

          {stage === 'error' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" onClick={handleManualRotate}>
                <RotateCw className="w-4 h-4 text-primary" />
                <span>Rotate 90° &amp; Retry</span>
              </Button>
              {onOpenHelp && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenHelp();
                  }}
                >
                  <HelpCircle className="w-4 h-4 text-primary" />
                  <span>Sketching Guide</span>
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-line/50 bg-surface-subtle/50 flex items-center justify-between gap-3">
          <Button variant="secondary" size="sm" onClick={onPickAnotherImage}>
            Choose Another Photo
          </Button>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
};
