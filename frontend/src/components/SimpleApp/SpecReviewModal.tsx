import React, { useMemo, useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Mic,
  ScanLine,
  RotateCw,
  Wand2,
} from 'lucide-react';
import { CableDetail, DrawingProject, LayingMethod } from '../../types/drawing';
import { DiagramSpec, SpecCable, SpecPoint, SpecSegment } from '../../types/spec';
import {
  balanceSegmentsToTotal,
  buildProjectFromSpec,
  parseSummaryBlock,
  validateDiagramSpec,
} from '../../services/diagramPipeline';
import {
  AbbreviationEntry,
  loadAbbreviations,
  saveAbbreviations,
} from '../../services/abbreviationMap';
import { CABLE_TYPES, CORE_COUNTS, LAYING_METHODS } from '../../constants/railwayData';
import { Button } from '../ui/Button';

interface SpecReviewModalProps {
  isOpen: boolean;
  initialSpec: DiagramSpec | null;
  previewImageUrl?: string | null;
  rotationLabel?: string;
  onRotateImage?: () => void;
  onClose: () => void;
  onConfirmProject: (project: DrawingProject, summary: string, confirmedSpec: DiagramSpec) => void;
}

function ConfidencePill({ value }: { value: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  const cls =
    pct >= 80
      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
      : pct >= 60
        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
        : 'bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/40';
  return (
    <span className={`px-1.5 py-0.5 rounded-full border text-[10px] font-mono font-bold ${cls}`}>
      {pct >= 60 ? `${pct}%` : 'Unclear'}
    </span>
  );
}

export const SpecReviewModal: React.FC<SpecReviewModalProps> = ({
  isOpen,
  initialSpec,
  previewImageUrl,
  rotationLabel,
  onRotateImage,
  onClose,
  onConfirmProject,
}) => {
  const [spec, setSpec] = useState<DiagramSpec | null>(initialSpec);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [activeEvidence, setActiveEvidence] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [summaryText, setSummaryText] = useState<string>('');
  const [showAbbrs, setShowAbbrs] = useState<boolean>(false);
  const [abbrs, setAbbrs] = useState<AbbreviationEntry[]>(() => loadAbbreviations());
  const [newAbbr, setNewAbbr] = useState<{ abbr: string; meaning: string }>({ abbr: '', meaning: '' });

  useEffect(() => {
    if (isOpen && initialSpec) {
      setSpec(JSON.parse(JSON.stringify(initialSpec)));
      setConfirmError(null);
    }
  }, [isOpen, initialSpec]);

  const validation = useMemo(() => (spec ? validateDiagramSpec(spec) : null), [spec]);

  if (!isOpen || !spec || !validation) return null;

  const SourceIcon =
    spec.source_type === 'voice' ? Mic : spec.source_type === 'sketch' ? ScanLine : FileText;

  const updatePoint = (idx: number, patch: Partial<SpecPoint>) => {
    const next = spec.points.map((p, i) => {
      if (i !== idx) return p;
      const updated = { ...p, ...patch, confidence: 1.0 };
      if (patch.id !== undefined && patch.label === undefined) {
        updated.label = patch.id;
      }
      return updated;
    });
    const allNamed = next.length >= 2 && next.every((p) => p.id.trim().length > 0);
    setSpec({
      ...spec,
      points: next,
      field_confidence: { ...spec.field_confidence, points: allNamed ? 1.0 : spec.field_confidence.points },
    });
  };

  const addPoint = () => {
    setSpec({
      ...spec,
      points: [...spec.points, { id: '', label: '', kind: null, confidence: 1.0 }],
    });
  };

  const removePoint = (idx: number) => {
    setSpec({
      ...spec,
      points: spec.points.filter((_, i) => i !== idx),
    });
  };

  const updateSegment = (idx: number, patch: Partial<SpecSegment>) => {
    const next = spec.segments.map((s, i) =>
      i === idx ? { ...s, ...patch, confidence: 1.0 } : s
    );
    const allComplete = next.every((s) => s.length_m !== null && s.length_m > 0 && s.trenching_type !== null);
    setSpec({
      ...spec,
      segments: next,
      field_confidence: { ...spec.field_confidence, segments: allComplete ? 1.0 : spec.field_confidence.segments },
    });
  };

  const addSegment = () => {
    setSpec({
      ...spec,
      segments: [
        ...spec.segments,
        {
          id: `seg-${Date.now()}`,
          length_m: null,
          trenching_type: null,
          depth_m: null,
          notes: null,
          confidence: 1.0,
        },
      ],
    });
  };

  const removeSegment = (idx: number) => {
    setSpec({
      ...spec,
      segments: spec.segments.filter((_, i) => i !== idx),
    });
  };

  const updateCable = (idx: number, patch: Partial<SpecCable>) => {
    const next = spec.cables.map((c, i) =>
      i === idx ? { ...c, ...patch, confidence: 1.0 } : c
    );
    const allComplete = next.every((c) => c.cable_type && c.count && c.core_count);
    setSpec({
      ...spec,
      cables: next,
      field_confidence: { ...spec.field_confidence, cables: allComplete ? 1.0 : spec.field_confidence.cables },
    });
  };

  const addCable = () => {
    setSpec({
      ...spec,
      cables: [
        ...spec.cables,
        {
          cable_type: null,
          count: null,
          core_count: null,
          conductor_size: null,
          confidence: 1.0,
        },
      ],
    });
  };

  const removeCable = (idx: number) => {
    setSpec({
      ...spec,
      cables: spec.cables.filter((_, i) => i !== idx),
    });
  };

  const handleConfirm = () => {
    setConfirmError(null);
    try {
      const cleanedPoints = spec.points.filter((p) => p.id.trim().length > 0);
      const finalSpec: DiagramSpec = {
        ...spec,
        points: cleanedPoints.map((p) => ({
          ...p,
          id: p.id.trim(),
          label: (p.label || p.id).trim(),
          confidence: 1.0,
        })),
        field_confidence: {
          points: 1.0,
          connections: 1.0,
          segments: 1.0,
          total_distance_m: 1.0,
          cables: 1.0,
        },
      };
      const project = buildProjectFromSpec(finalSpec);
      const totalLen = project.segments.reduce((acc, s) => acc + s.length, 0);
      onConfirmProject(
        project,
        `Generated from confirmed data (${project.startNode.id} to ${project.endNode.id}, ${totalLen} m).`,
        finalSpec
      );
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Please fix the highlighted fields.');
    }
  };

  const hasWarnings = (validation.warnings?.length || 0) > 0;
  const hasMismatch = validation.inconsistencies.length > 0;
  const warnInput = 'border-amber-500/80 ring-1 ring-amber-400/40 bg-amber-500/10';
  const canGenerate = validation.status !== 'unreadable';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-md animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spec-review-title"
    >
      <div className="w-full max-w-4xl bg-surface-card text-ink-primary rounded-3xl border border-line/70 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-5 py-3.5 flex items-center justify-between border-b border-line/50 bg-surface-subtle/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <SourceIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="spec-review-title" className="text-base font-bold truncate">
                Review &amp; Confirm Specification
              </h2>
              <p className="text-xs text-ink-muted truncate">
                Mandatory check • On-device only • Red fields need your input
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="liquid-glass-icon-btn min-h-[36px] min-w-[36px] p-1.5"
            aria-label="Close review modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Side-by-Side on desktop, stacked on phone */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
          {/* Left column: Original sketch or source text */}
          <div className="md:col-span-4 space-y-3">
            <div className="rounded-2xl border border-line/70 bg-surface-subtle/50 overflow-hidden">
              <div className="px-3 py-2 border-b border-line/50 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                <span>Original {spec.source_type} input</span>
                {onRotateImage && (
                  <button
                    type="button"
                    onClick={onRotateImage}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-surface-card border border-line/70 text-primary hover:bg-surface-hover normal-case tracking-normal text-[10px] font-bold"
                    title="Rotate sketch 90° clockwise"
                  >
                    <RotateCw className="w-3 h-3" />
                    <span>{rotationLabel || 'Rotate 90°'}</span>
                  </button>
                )}
              </div>
              {previewImageUrl ? (
                <div className="bg-[#0B121B] flex items-center justify-center max-h-[260px] overflow-hidden relative">
                  <img
                    src={previewImageUrl}
                    alt="Uploaded sketch with detected nodes"
                    className="max-h-[260px] w-full object-contain"
                  />
                  {activeEvidence && (
                    <div
                      className="absolute border-2 border-amber-400 bg-amber-400/20 rounded pointer-events-none"
                      style={{
                        left: `${Math.round(activeEvidence.x0 * 100)}%`,
                        top: `${Math.round(activeEvidence.y0 * 100)}%`,
                        width: `${Math.max(4, Math.round((activeEvidence.x1 - activeEvidence.x0) * 100))}%`,
                        height: `${Math.max(4, Math.round((activeEvidence.y1 - activeEvidence.y0) * 100))}%`,
                      }}
                    />
                  )}
                </div>
              ) : (
                <div className="p-3 text-ink-secondary whitespace-pre-wrap leading-relaxed max-h-[220px] overflow-y-auto">
                  {spec.raw_input || 'Guided Form Entry'}
                </div>
              )}
            </div>

            <div
              className={`p-3 rounded-2xl border flex items-start gap-2 ${
                hasWarnings
                  ? 'bg-amber-500/10 border-amber-500/35 text-ink-primary'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-ink-primary'
              }`}
            >
              {hasWarnings ? (
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p className="font-bold leading-snug">{validation.summaryMessage}</p>
                {(validation.warnings || []).map((msg, i) => (
                  <p key={i} className="text-amber-700 dark:text-amber-300">
                    • {msg}
                  </p>
                ))}
                {validation.notUnderstood && validation.notUnderstood.length > 0 && (
                  <p className="text-ink-muted pt-1">
                    <strong>Not understood (ignored):</strong> {validation.notUnderstood.join(', ')}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Right column: Editable Spec Form */}
          <div className="md:col-span-8 space-y-4">
            {confirmError && (
              <div className="p-3 rounded-2xl bg-status-error-bg border border-status-error-border text-status-error flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{confirmError}</span>
              </div>
            )}

            {/* Summary / Handwritten Notes Cross-Check */}
            <div className="rounded-2xl border border-line/60 bg-surface-subtle/40 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase tracking-wider text-[10px] text-ink-muted">
                  Summary / Notes Block Cross-Check (optional)
                </span>
                <button
                  type="button"
                  onClick={() => setShowAbbrs((v) => !v)}
                  className="text-[10px] font-bold text-primary hover:underline"
                >
                  {showAbbrs ? 'Hide Abbreviations' : 'Edit Abbreviations'}
                </button>
              </div>
              <textarea
                rows={2}
                value={summaryText}
                onChange={(e) => {
                  const val = e.target.value;
                  setSummaryText(val);
                  const parsed = parseSummaryBlock(val);
                  setSpec({ ...spec, summary_entries: parsed });
                }}
                placeholder="e.g. TL: 150+160+40 = 350 mtrs&#10;Cable = 285 m"
                className="w-full glass-input rounded-xl px-3 py-2 text-[11px] font-mono border border-line/70"
              />
              {showAbbrs && (
                <div className="pt-2 border-t border-line/50 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {abbrs.map((a, i) => (
                      <span
                        key={`${a.abbr}-${i}`}
                        className="px-2 py-0.5 rounded-full bg-surface-card border border-line/60 text-[10px]"
                      >
                        <strong>{a.abbr}</strong> = {a.meaning}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Abbr (e.g. BH)"
                      value={newAbbr.abbr}
                      onChange={(e) => setNewAbbr({ ...newAbbr, abbr: e.target.value })}
                      className="w-24 glass-input rounded-lg px-2 py-1 text-[10px] border border-line/70"
                    />
                    <input
                      type="text"
                      placeholder="Meaning"
                      value={newAbbr.meaning}
                      onChange={(e) => setNewAbbr({ ...newAbbr, meaning: e.target.value })}
                      className="flex-1 glass-input rounded-lg px-2 py-1 text-[10px] border border-line/70"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newAbbr.abbr.trim() || !newAbbr.meaning.trim()) return;
                        const next = [
                          ...abbrs,
                          { abbr: newAbbr.abbr.trim().toUpperCase(), meaning: newAbbr.meaning.trim(), category: 'other' as const },
                        ];
                        setAbbrs(next);
                        saveAbbreviations(next);
                        setNewAbbr({ abbr: '', meaning: '' });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-primary text-white text-[10px] font-bold"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Locations / Points */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold uppercase tracking-wider text-[11px] text-ink-muted">
                    Locations / Points ({spec.points.length})
                  </span>
                  <ConfidencePill value={spec.field_confidence.points} />
                </div>
                <button
                  type="button"
                  onClick={addPoint}
                  className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Point</span>
                </button>
              </div>
              <div className="space-y-2">
                {spec.points.map((pt, idx) => {
                  const isBad = !pt.id.trim() || pt.confidence < 0.6 || validation.duplicateLabels.includes(pt.id.trim());
                  return (
                    <div
                      key={idx}
                      className="flex items-center gap-2 p-2 rounded-xl border border-line/60 bg-surface-subtle/40"
                    >
                      <span className="text-[10px] font-bold text-ink-muted w-14 shrink-0">
                        {idx === 0 ? 'START' : idx === spec.points.length - 1 ? 'END' : `NODE ${idx + 1}`}
                      </span>
                      <input
                        type="text"
                        value={pt.id}
                        onFocus={() => setActiveEvidence(pt.evidence || null)}
                        onBlur={() => setActiveEvidence(null)}
                        onChange={(e) => updatePoint(idx, { id: e.target.value })}
                        placeholder={`Enter label for #${idx + 1} (e.g. L${idx + 1})`}
                        className={`flex-1 glass-input rounded-lg px-2.5 py-1.5 font-bold border ${
                          isBad ? warnInput : 'border-line/70'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => removePoint(idx)}
                        className="p-1.5 text-ink-muted hover:text-status-error"
                        aria-label="Remove point"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Total Distance vs Segment Sum */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold uppercase text-[10px] text-ink-muted">
                    Total Length (m) — optional check
                  </span>
                  <ConfidencePill value={spec.field_confidence.total_distance_m} />
                </div>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  value={spec.total_distance_m ?? ''}
                  onChange={(e) =>
                    setSpec({
                      ...spec,
                      total_distance_m: e.target.value === '' ? null : Number(e.target.value),
                      field_confidence: { ...spec.field_confidence, total_distance_m: 1.0 },
                    })
                  }
                  placeholder="Enter total metres"
                  className={`w-full glass-input rounded-xl px-3 py-2 font-bold border ${
                    hasMismatch ? warnInput : 'border-line/70'
                  }`}
                />
              </label>
              <div className="space-y-1">
                <span className="font-bold uppercase text-[10px] text-ink-muted">
                  Sum of Segments
                </span>
                <div className="flex items-center gap-2">
                  <div
                    className={`flex-1 px-3 py-2 rounded-xl border font-mono font-bold ${
                      hasMismatch ? warnInput : 'border-line/60 bg-surface-subtle/50'
                    }`}
                  >
                    {validation.computedSegmentSum !== null ? `${validation.computedSegmentSum} m` : 'Incomplete'}
                  </div>
                  {spec.total_distance_m !== null &&
                    spec.total_distance_m > 0 &&
                    spec.segments.length > 0 &&
                    (hasMismatch || spec.segments.some((s) => !s.length_m || s.length_m <= 0)) && (
                      <button
                        type="button"
                        onClick={() => {
                          const balanced = balanceSegmentsToTotal(spec.segments, spec.total_distance_m!);
                          setSpec({
                            ...spec,
                            segments: balanced,
                            field_confidence: { ...spec.field_confidence, segments: 1.0 },
                          });
                        }}
                        className="px-2.5 py-2 rounded-xl bg-primary text-white text-[11px] font-bold inline-flex items-center gap-1 hover:opacity-90 shrink-0 shadow-sm"
                        title="Adjust segment lengths to match the total distance (you can review before generating)"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Auto-Fix</span>
                      </button>
                    )}
                </div>
              </div>
            </div>

            {/* Route Segments */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold uppercase tracking-wider text-[11px] text-ink-muted">
                    Route Segments ({spec.segments.length})
                  </span>
                  <ConfidencePill value={spec.field_confidence.segments} />
                </div>
                <button
                  type="button"
                  onClick={addSegment}
                  className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Segment</span>
                </button>
              </div>
              <div className="space-y-2">
                {spec.segments.map((seg, idx) => {
                  const lenBad = seg.length_m === null || seg.length_m <= 0 || hasMismatch;
                  const typeBad = !seg.trenching_type;
                  return (
                    <div
                      key={seg.id || idx}
                      className="p-2.5 rounded-xl border border-line/60 bg-surface-subtle/40 flex flex-wrap items-center gap-2"
                    >
                      <input
                        type="number"
                        min={0.1}
                        step="0.1"
                        value={seg.length_m ?? ''}
                        onChange={(e) =>
                          updateSegment(idx, {
                            length_m: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        placeholder="Metres"
                        className={`w-24 glass-input rounded-lg px-2.5 py-1.5 font-bold border ${
                          lenBad ? warnInput : 'border-line/70'
                        }`}
                      />
                      <span className="text-ink-muted font-mono">m</span>
                      <select
                        value={seg.trenching_type || ''}
                        onChange={(e) =>
                          updateSegment(idx, {
                            trenching_type: (e.target.value || null) as LayingMethod | null,
                          })
                        }
                        className={`flex-1 min-w-[140px] glass-input rounded-lg px-2.5 py-1.5 font-medium border bg-surface-card ${
                          typeBad ? warnInput : 'border-line/70'
                        }`}
                      >
                        <option value="">Select laying type...</option>
                        {LAYING_METHODS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeSegment(idx)}
                        className="p-1.5 text-ink-muted hover:text-status-error"
                        aria-label="Remove segment"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
                {spec.segments.length === 0 && (
                  <p className="text-rose-600 dark:text-rose-400 font-medium">
                    Add at least one route segment with length and laying type.
                  </p>
                )}
              </div>
            </div>

            {/* Cables */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold uppercase tracking-wider text-[11px] text-ink-muted">
                    Cables ({spec.cables.length})
                  </span>
                  <ConfidencePill value={spec.field_confidence.cables} />
                </div>
                <button
                  type="button"
                  onClick={addCable}
                  className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Cable</span>
                </button>
              </div>
              <div className="space-y-2">
                {spec.cables.map((c, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl border border-line/60 bg-surface-subtle/40 grid grid-cols-2 sm:grid-cols-4 gap-2 items-center"
                  >
                    <input
                      type="number"
                      min={1}
                      value={c.count ?? ''}
                      onChange={(e) =>
                        updateCable(idx, {
                          count: e.target.value === '' ? null : Math.max(1, Number(e.target.value)),
                        })
                      }
                      placeholder="Nos."
                      className={`glass-input rounded-lg px-2.5 py-1.5 font-bold border ${
                        !c.count ? warnInput : 'border-line/70'
                      }`}
                    />
                    <select
                      value={c.core_count ?? ''}
                      onChange={(e) =>
                        updateCable(idx, {
                          core_count: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className={`glass-input rounded-lg px-2 py-1.5 font-bold border bg-surface-card ${
                        !c.core_count ? warnInput : 'border-line/70'
                      }`}
                    >
                      <option value="">Cores...</option>
                      {CORE_COUNTS.map((cc) => (
                        <option key={cc} value={cc}>
                          {cc}C
                        </option>
                      ))}
                    </select>
                    <select
                      value={c.cable_type || ''}
                      onChange={(e) =>
                        updateCable(idx, {
                          cable_type: (e.target.value || null) as CableDetail['cableType'] | null,
                        })
                      }
                      className={`glass-input rounded-lg px-2 py-1.5 font-medium border bg-surface-card ${
                        !c.cable_type ? warnInput : 'border-line/70'
                      }`}
                    >
                      <option value="">Type...</option>
                      {CABLE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => removeCable(idx)}
                      className="p-1.5 text-ink-muted hover:text-status-error justify-self-end"
                      aria-label="Remove cable"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {spec.cables.length === 0 && (
                  <p className="text-rose-600 dark:text-rose-400 font-medium">
                    Add cable count, core count, and type.
                  </p>
                )}
              </div>
            </div>
            {/* More details (optional) */}
            <details className="rounded-2xl border border-line/60 bg-surface-subtle/30 p-3">
              <summary className="font-bold text-ink-secondary cursor-pointer select-none">
                More details (optional)
              </summary>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="font-bold uppercase text-[10px] text-ink-muted">Station / Section</span>
                  <input
                    type="text"
                    value={spec.station_section || ''}
                    onChange={(e) => setSpec({ ...spec, station_section: e.target.value || null })}
                    placeholder="Optional"
                    className="w-full glass-input rounded-lg px-2.5 py-1.5 border border-line/70"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold uppercase text-[10px] text-ink-muted">Railway Zone</span>
                  <input
                    type="text"
                    value={spec.railway_zone || ''}
                    onChange={(e) => setSpec({ ...spec, railway_zone: e.target.value || null })}
                    placeholder="Optional"
                    className="w-full glass-input rounded-lg px-2.5 py-1.5 border border-line/70"
                  />
                </label>
              </div>
            </details>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line/50 bg-surface-subtle/50 flex items-center justify-between gap-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleConfirm}
            disabled={!canGenerate}
            className="shadow-md"
          >
            <span>Generate drawing</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
};
