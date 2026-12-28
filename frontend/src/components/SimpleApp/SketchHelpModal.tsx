import React from 'react';
import { X, HelpCircle, Play, CheckCircle2, Camera } from 'lucide-react';
import { Button } from '../ui/Button';

interface SketchHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onTryExample: () => void;
}

export const SketchHelpModal: React.FC<SketchHelpModalProps> = ({
  isOpen,
  onClose,
  onTryExample,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-md animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sketch-help-title"
    >
      <div className="w-full max-w-xl bg-surface-card text-ink-primary rounded-3xl border border-line/70 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 flex items-center justify-between border-b border-line/50 bg-surface-subtle/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 id="sketch-help-title" className="text-base font-bold">
                Sketching Convention &amp; Tips
              </h2>
              <p className="text-xs text-ink-muted">
                100% Offline • No Internet or API Key Needed
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="liquid-glass-icon-btn min-h-[36px] min-w-[36px] p-1.5"
            aria-label="Close help"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {/* Visual Example Sketch */}
          <div className="rounded-2xl border border-line/70 bg-white p-4 text-slate-900 shadow-inner">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-2">
              Example Hand Sketch Convention (Plain White Paper)
            </div>
            <svg
              viewBox="0 0 520 140"
              className="w-full h-auto"
              role="img"
              aria-label="Example sketch showing BOX-A and BOX-B connected by segments labelled 20m TL, 50m GI, 430m NT and cable 7x12C"
            >
              {/* Node 1 */}
              <rect x="20" y="42" width="66" height="44" rx="4" fill="none" stroke="#1e293b" strokeWidth="2.5" />
              <text x="53" y="69" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0f172a">L1</text>

              {/* Connecting lines with segment labels */}
              <line x1="86" y1="64" x2="176" y2="64" stroke="#1e293b" strokeWidth="2.5" strokeDasharray="6,4" />
              <text x="131" y="54" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0369a1">20m TL</text>

              <line x1="176" y1="64" x2="276" y2="64" stroke="#1e293b" strokeWidth="4" />
              <line x1="176" y1="59" x2="176" y2="69" stroke="#1e293b" strokeWidth="2" />
              <line x1="276" y1="59" x2="276" y2="69" stroke="#1e293b" strokeWidth="2" />
              <text x="226" y="54" textAnchor="middle" fontSize="11" fontWeight="700" fill="#b45309">50m GI</text>

              <line x1="276" y1="64" x2="434" y2="64" stroke="#1e293b" strokeWidth="2.5" />
              <text x="355" y="54" textAnchor="middle" fontSize="11" fontWeight="700" fill="#047857">430m NT</text>

              {/* Node 2 */}
              <circle cx="466" cy="64" r="30" fill="none" stroke="#1e293b" strokeWidth="2.5" />
              <text x="466" y="69" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0f172a">L2</text>

              {/* Cable count written once */}
              <text x="260" y="106" textAnchor="middle" fontSize="13" fontWeight="700" fill="#1e293b">
                Cable: 7x12C Signalling
              </text>
              <text x="260" y="124" textAnchor="middle" fontSize="10" fill="#64748b">
                NT = Normal Trenching  •  GI = GI Pipe  •  TL = Trenchless / HDD
              </text>
            </svg>
          </div>

          {/* Rules */}
          <div className="space-y-2.5">
            <h3 className="font-bold text-sm text-ink-primary flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span>How to draw for reliable offline reading</span>
            </h3>
            <ul className="space-y-1.5 text-ink-secondary pl-1 leading-relaxed">
              <li>• <strong>Locations:</strong> Draw each location box/station as a clear <strong>circle or box</strong> with its label inside or beside it (e.g. <code>L1</code>, <code>L2</code>, <code>S12</code>).</li>
              <li>• <strong>Connections:</strong> Connect locations with firm, dark <strong>straight lines</strong>.</li>
              <li>• <strong>Segments:</strong> Write length &amp; method along each line: <code>430m NT</code>, <code>50m GI</code>, <code>20m TL</code>.</li>
              <li>• <strong>Cable count:</strong> Write once below the route (e.g. <code>7x12C</code> or <code>7 nos 12 core</code>).</li>
            </ul>
          </div>

          {/* Photo Tips */}
          <div className="p-3.5 rounded-2xl bg-surface-subtle/70 border border-line/60 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5 text-ink-primary">
              <Camera className="w-4 h-4 text-primary" />
              <span>Photo Tips (फ़ोटो लेते समय ध्यान रखें)</span>
            </div>
            <p className="text-ink-secondary leading-relaxed">
              Use plain white paper, bright even lighting, dark pen, and keep the camera flat and steady. Avoid shadows, colorful backgrounds, selfies, or blurry photos—RailDraw rejects non-sketch images automatically.
            </p>
          </div>

          {/* Example Note */}
          <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 leading-relaxed">
            <strong>Example Only:</strong> The button below loads a sample into the editable Review Form so you can see how the pipeline works. It is kept completely separate from real sketches.
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line/50 bg-surface-subtle/50 flex items-center justify-between gap-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              onClose();
              onTryExample();
            }}
          >
            <Play className="w-3.5 h-3.5" />
            <span>Try Example (Sample Only)</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
