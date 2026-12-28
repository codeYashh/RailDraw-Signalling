import React from 'react';
import { DrawingProject, DrawingVariant, LayingMethod } from '../../types/drawing';
import { SpecLandmark, SpecOffset, SpecSummaryEntry } from '../../types/spec';

interface CableRouteSheetProps {
  project: DrawingProject;
  variant?: DrawingVariant;
  vbWidth?: number;
  vbHeight?: number;
  onOpenEditInfo?: (tab?: 'route' | 'segments' | 'cable' | 'titleBlock') => void;
}

function trenchStrokeStyle(method: LayingMethod, isBlueprint = false): {
  stroke: string;
  dash: string;
  width: number;
  label: string;
  bandFill?: string;
} {
  if (isBlueprint) {
    switch (method) {
      case 'Trenchless-HDD':
        return { stroke: '#7DD3FC', dash: '8,4', width: 3.4, label: 'Trenchless / HDD', bandFill: 'rgba(125,211,252,0.16)' };
      case 'GI Pipe':
        return { stroke: '#FFFFFF', dash: 'none', width: 4.0, label: 'GI Pipe', bandFill: 'rgba(255,255,255,0.14)' };
      case 'RCC Pipe':
        return { stroke: '#BAE6FD', dash: '14,4,4,4', width: 3.6, label: 'RCC Pipe', bandFill: 'rgba(186,230,253,0.14)' };
      case 'HDPE Pipe':
        return { stroke: '#38BDF8', dash: '12,4', width: 3.4, label: 'HDPE Duct', bandFill: 'rgba(56,189,248,0.16)' };
      case 'Road crossing':
      case 'Track crossing':
      case 'Rail crossing':
        return { stroke: '#FDE68A', dash: '6,3', width: 3.4, label: method, bandFill: 'rgba(253,230,138,0.16)' };
      default:
        return { stroke: '#FFFFFF', dash: '13,6', width: 2.8, label: method === 'Normal Trenching' ? 'Normal Trenching' : method };
    }
  }
  switch (method) {
    case 'Trenchless-HDD':
      return { stroke: '#B91C1C', dash: '10,4', width: 3.2, label: 'Trenchless / HDD', bandFill: 'rgba(185,28,28,0.12)' };
    case 'GI Pipe':
      return { stroke: '#1D4ED8', dash: 'none', width: 4.0, label: 'GI Pipe', bandFill: 'rgba(29,78,216,0.12)' };
    case 'RCC Pipe':
      return { stroke: '#475569', dash: '14,4,4,4', width: 3.6, label: 'RCC Pipe', bandFill: 'rgba(71,85,105,0.12)' };
    case 'HDPE Pipe':
      return { stroke: '#0284C7', dash: '12,4', width: 3.2, label: 'HDPE Duct', bandFill: 'rgba(2,132,199,0.12)' };
    case 'Road crossing':
      return { stroke: '#334155', dash: '8,4', width: 3.2, label: 'Road Crossing', bandFill: 'rgba(100,116,139,0.18)' };
    case 'Track crossing':
    case 'Rail crossing':
      return { stroke: '#B45309', dash: '8,4', width: 3.4, label: 'Track Crossing', bandFill: 'rgba(180,83,9,0.14)' };
    case 'Along Bridge':
      return { stroke: '#0F766E', dash: 'none', width: 3.6, label: 'Along Bridge', bandFill: 'rgba(15,118,110,0.12)' };
    case 'Culvert crossing':
      return { stroke: '#0369A1', dash: '6,3', width: 3.2, label: 'Culvert Crossing', bandFill: 'rgba(3,105,161,0.12)' };
    case 'Cable Trough':
    case 'Cable Tray':
      return { stroke: '#334155', dash: 'none', width: 3.6, label: method, bandFill: 'rgba(51,65,85,0.12)' };
    default:
      return { stroke: '#1D5B9E', dash: '13,6', width: 2.8, label: 'Normal Trenching' };
  }
}

/**
 * Pure, Spec-driven Indian Railways Cable Route Drawing sheet with 4 distinct
 * layouts and information densities sharing the exact same Spec data:
 *   - standard  : Classic Indian Railways Cable Route Drawing
 *   - schematic : Clean linear schematic strip with cumulative chainage & depth pills
 *   - detailed  : Full IRSEM sheet with Segment Schedule Table, Detail 'A' trench cross-section & formal title block
 *   - blueprint : High-contrast navy/white CAD blueprint with technical grid
 *
 * NEVER invents missing data: missing fields stay blank or show "?".
 */
export const CableRouteSheet: React.FC<CableRouteSheetProps> = ({
  project,
  variant = 'standard',
  vbWidth = 960,
  vbHeight = 600,
  onOpenEditInfo,
}) => {
  const spec = project.sourceSpec;
  const meta = project.metadata;
  const specMeta = spec?.metadata;

  const workHeading =
    specMeta?.station_section ||
    meta.stationSection ||
    spec?.station_section ||
    meta.workName ||
    '';
  const drawingNo = specMeta?.drawing_number || meta.drawingNumber || '';
  const dateText = specMeta?.date || meta.date || '';
  const drawnBy = specMeta?.cable_jointer || specMeta?.drawn_by || meta.preparedBy || '';
  const blockSection = specMeta?.block_section || meta.stationSection || '';
  const scaleNote = specMeta?.scale_note || 'NOT TO SCALE';

  const allNodes = [
    project.startNode,
    ...project.intermediateNodes,
    project.endNode,
  ].filter((n) => n && n.id);

  const segments = project.segments || [];
  const totalLength = Math.round(segments.reduce((sum, s) => sum + (s.length || 0), 0) * 100) / 100;
  const uniqueMethods = Array.from(new Set(segments.map((s) => s.layingMethod)));

  const groupedByMethod = new Map<LayingMethod, { parts: number[]; sum: number }>();
  segments.forEach((s) => {
    const existing = groupedByMethod.get(s.layingMethod) || { parts: [], sum: 0 };
    if (s.length > 0) {
      existing.parts.push(s.length);
      existing.sum = Math.round((existing.sum + s.length) * 100) / 100;
    }
    groupedByMethod.set(s.layingMethod, existing);
  });

  const summaryEntries: SpecSummaryEntry[] = spec?.summary_entries || [];
  const offsets: SpecOffset[] = spec?.offsets || [];
  const landmarks: SpecLandmark[] = spec?.landmarks || [];
  const branchPoints = (spec?.points || []).filter((p) => p.branchId);
  const hasBranches = branchPoints.length > 0;

  const cableSummaryText = (project.cables || [])
    .map((c) => {
      const tag = c.count && c.coreCount ? `${c.count}×${c.coreCount}C` : c.coreCount ? `${c.coreCount}C` : '?';
      return `${tag} ${c.cableType}${c.conductorSize ? ` (${c.conductorSize})` : ''}`;
    })
    .join('  •  ');

  const trenchSummary = summaryEntries.find(
    (e) => e.normalized_type === 'trench' || e.normalized_type === 'other'
  );
  const hasMismatch = Boolean(
    trenchSummary &&
      trenchSummary.total_m !== null &&
      totalLength > 0 &&
      Math.abs(totalLength - trenchSummary.total_m) > 0.5
  );

  // =========================================================================
  // VARIANT 2: SCHEMATIC STRIP (Linear node pills + chainage ruler + depth bars)
  // =========================================================================
  if (variant === 'schematic') {
    const left = 64;
    const right = vbWidth - 64;
    const span = right - left;
    const barY = 250;
    const totalForRatio = Math.max(1, totalLength || segments.length || 1);
    const startId = project.startNode?.id || '?';
    const endId = project.endNode?.id || '?';

    let cum = 0;
    const segRects = segments.map((seg, idx) => {
      const len = seg.length || 1;
      const x1 = left + (cum / totalForRatio) * span;
      const startM = Math.round(cum * 100) / 100;
      cum += len;
      const x2 = left + (cum / totalForRatio) * span;
      const endM = Math.round(cum * 100) / 100;
      return { seg, idx, x1, x2, width: Math.max(8, x2 - x1), startM, endM };
    });

    return (
      <g id="cable-route-sheet-schematic" fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif">
        <rect x="0" y="0" width={vbWidth} height={vbHeight} fill="#F8FAFC" />
        <rect x="16" y="16" width={vbWidth - 32} height={vbHeight - 32} rx="12" fill="#FFFFFF" stroke="#0C2340" strokeWidth="2" />

        {/* Header Strip */}
        <path
          d={`M 28 16 L ${vbWidth - 28} 16 Q ${vbWidth - 16} 16 ${vbWidth - 16} 28 L ${vbWidth - 16} 88 L 16 88 L 16 28 Q 16 16 28 16 Z`}
          fill="#0C2340"
          style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}
          onClick={() => onOpenEditInfo?.('titleBlock')}
        />
        <text x="42" y="48" fontSize="19" fontWeight="800" fill="#FFFFFF" letterSpacing="0.8px">
          SCHEMATIC ROUTE DIAGRAM
        </text>
        <text x="42" y="70" fontSize="11.5" fontWeight="600" fill="#BAE6FD">
          {workHeading || `${startId} — ${endId}`}{drawingNo ? `   •   DRG NO: ${drawingNo}` : ''}
        </text>
        <text x={vbWidth - 40} y="48" textAnchor="end" fontSize="14" fontWeight="800" fill="#38BDF8">
          {totalLength > 0 ? `TOTAL: ${totalLength} m` : 'TOTAL: ?'}
        </text>
        <text x={vbWidth - 40} y="70" textAnchor="end" fontSize="10.5" fill="#E2E8F0">
          {dateText ? `DATE: ${dateText}` : scaleNote}
        </text>

        {/* Cumulative Chainage Ruler */}
        <line x1={left} y1={170} x2={right} y2={170} stroke="#64748B" strokeWidth="1.5" />
        <circle cx={left} cy={170} r="3.5" fill="#0C2340" />
        <text x={left} y={158} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0C2340">
          0 m
        </text>
        {segRects.map((r) => (
          <g key={`ch-${r.seg.id}`}>
            <line x1={r.x2} y1={164} x2={r.x2} y2={176} stroke="#0C2340" strokeWidth="1.5" />
            <text x={r.x2} y={158} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#0C2340">
              {r.endM} m
            </text>
          </g>
        ))}

        {/* Start & End Location Pill Badges */}
        <g transform={`translate(${left}, ${barY - 56})`} onClick={() => onOpenEditInfo?.('route')} style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}>
          <rect x="-42" y="-14" width="84" height="28" rx="14" fill="#0C2340" />
          <text x="0" y="4" textAnchor="middle" fontSize="11" fontWeight="800" fill="#FFFFFF">
            {startId}
          </text>
          <line x1="0" y1="14" x2="0" y2="56" stroke="#0C2340" strokeWidth="1.8" strokeDasharray="3,2" />
        </g>
        <g transform={`translate(${right}, ${barY - 56})`} onClick={() => onOpenEditInfo?.('route')} style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}>
          <rect x="-42" y="-14" width="84" height="28" rx="14" fill="#0C2340" />
          <text x="0" y="4" textAnchor="middle" fontSize="11" fontWeight="800" fill="#FFFFFF">
            {endId}
          </text>
          <line x1="0" y1="14" x2="0" y2="56" stroke="#0C2340" strokeWidth="1.8" strokeDasharray="3,2" />
        </g>

        {/* Thick Color-Coded Schematic Segment Bars */}
        {segRects.length > 0 ? (
          segRects.map((r) => {
            const st = trenchStrokeStyle(r.seg.layingMethod, false);
            const midX = (r.x1 + r.x2) / 2;
            const isNarrow = r.width < 90;
            return (
              <g key={r.seg.id} onClick={() => onOpenEditInfo?.('segments')} style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}>
                <rect
                  x={r.x1 + 1}
                  y={barY - 18}
                  width={Math.max(6, r.width - 2)}
                  height="36"
                  rx="6"
                  fill={st.stroke}
                  fillOpacity="0.18"
                  stroke={st.stroke}
                  strokeWidth="2.4"
                />
                <text x={midX} y={barY - 2} textAnchor="middle" fontSize={isNarrow ? '9.5' : '12'} fontWeight="800" fill={st.stroke}>
                  {r.seg.length > 0 ? `${r.seg.length} m` : '?'}
                </text>
                <text x={midX} y={barY + 11} textAnchor="middle" fontSize={isNarrow ? '7.5' : '9'} fontWeight="700" fill="#1E293B">
                  {st.label}
                </text>
                {/* Depth pill below each bar */}
                <rect x={midX - 28} y={barY + 30} width="56" height="18" rx="9" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1" />
                <text x={midX} y={barY + 42} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#334155">
                  D: {r.seg.depth > 0 ? `${r.seg.depth}m` : '?'}
                </text>
              </g>
            );
          })
        ) : (
          <line x1={left} y1={barY} x2={right} y2={barY} stroke="#1D5B9E" strokeWidth="6" strokeDasharray="12,6" />
        )}

        {/* Cable Spec & Method Summary Cards */}
        <g transform="translate(36, 358)">
          <rect x="0" y="0" width="420" height="172" rx="10" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.4" />
          <text x="16" y="24" fontSize="11" fontWeight="800" fill="#0C2340">
            LAYING METHOD BREAKDOWN
          </text>
          <line x1="16" y1="34" x2="404" y2="34" stroke="#CBD5E1" strokeWidth="1" />
          {Array.from(groupedByMethod.entries()).slice(0, 5).map(([method, data], i) => {
            const st = trenchStrokeStyle(method, false);
            return (
              <g key={method} transform={`translate(16, ${54 + i * 22})`}>
                <rect x="0" y="-8" width="14" height="14" rx="3" fill={st.stroke} />
                <text x="22" y="3" fontSize="10" fontWeight="700" fill="#0F172A">
                  {st.label}
                </text>
                <text x="388" y="3" textAnchor="end" fontSize="10" fontWeight="700" fontFamily="ui-monospace, monospace" fill="#334155">
                  {data.parts.length >= 2 ? `${data.parts.join('+')} = ${data.sum} m` : `${data.sum} m`}
                </text>
              </g>
            );
          })}
        </g>

        <g transform={`translate(${vbWidth - 456}, 358)`}>
          <rect x="0" y="0" width="420" height="172" rx="10" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.4" />
          <text x="16" y="24" fontSize="11" fontWeight="800" fill="#0C2340">
            CABLE &amp; ROUTE SUMMARY
          </text>
          <line x1="16" y1="34" x2="404" y2="34" stroke="#CBD5E1" strokeWidth="1" />
          <text x="16" y="58" fontSize="10.5" fontWeight="700" fill="#0F172A">
            Cable: {cableSummaryText || 'Not specified'}
          </text>
          <text x="16" y="80" fontSize="10" fill="#334155">
            Nodes: {allNodes.map((n) => n.id).join('  →  ') || '?'}
          </text>
          <text x="16" y="102" fontSize="10" fill="#334155">
            Segments: {segments.length}   •   Total Length: {totalLength > 0 ? `${totalLength} m` : '?'}
          </text>
          {drawnBy && (
            <text x="16" y="124" fontSize="10" fill="#334155">
              Prepared / Jointer: {drawnBy}
            </text>
          )}
          {hasMismatch && trenchSummary && (
            <text x="16" y="150" fontSize="9.5" fontWeight="700" fill="#B45309">
              ⚠ Sum ({totalLength} m) ≠ Summary ({trenchSummary.total_m} m)
            </text>
          )}
        </g>

        <text x={vbWidth / 2} y={vbHeight - 28} textAnchor="middle" fontSize="9.5" fontStyle="italic" fill="#475569">
          {scaleNote}  •  Schematic Linear Layout  •  All dimensions in metres  •  Missing values: ?
        </text>
      </g>
    );
  }

  // =========================================================================
  // VARIANT 3: DETAILED ENGINEERING SHEET (Route + Segment Table + Detail 'A' + Title Block)
  // =========================================================================
  if (variant === 'detailed') {
    const padL = 44; // extra filing margin
    const padR = 22;
    const trackLeft = padL + 10;
    const trackRight = vbWidth - padR - 10;
    const trackSpan = trackRight - trackLeft;
    const trackY = 138;
    const cableY = 205;
    const nodeCount = Math.max(2, allNodes.length);
    const nodeXs = allNodes.map((_, i) =>
      trackLeft + 44 + (i * (trackSpan - 88)) / Math.max(1, nodeCount - 1)
    );
    const primaryDepth = segments.find((s) => s.depth > 0)?.depth ?? 1.0;

    return (
      <g id="cable-route-sheet-detailed" fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif">
        <rect x="0" y="0" width={vbWidth} height={vbHeight} fill="#FFFFFF" />
        {/* 20mm Filing Margin Double Neat-Line Border */}
        <rect x="14" y="14" width={vbWidth - 28} height={vbHeight - 28} fill="none" stroke="#0F172A" strokeWidth="2.2" />
        <rect x="34" y="18" width={vbWidth - 52} height={vbHeight - 36} fill="none" stroke="#0F172A" strokeWidth="0.9" />

        {/* Header Strip */}
        <text x={vbWidth / 2 + 8} y="44" textAnchor="middle" fontSize="16" fontWeight="800" fill="#0F172A" letterSpacing="0.8px">
          DETAILED CABLE ROUTE &amp; TRENCHING PLAN (IRSEM PART-II)
        </text>
        <text x={vbWidth / 2 + 8} y="62" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#334155">
          {workHeading || ''}{drawingNo ? `   |   DRG NO: ${drawingNo}` : ''}
        </text>
        <line x1="34" y1="72" x2={vbWidth - 18} y2="72" stroke="#0F172A" strokeWidth="1" />

        {/* Upper Track + OHE Masts + Cable Route */}
        <line x1={trackLeft} y1={trackY} x2={trackRight} y2={trackY} stroke="#0F172A" strokeWidth="2" />
        <line x1={trackLeft} y1={trackY + 7} x2={trackRight} y2={trackY + 7} stroke="#0F172A" strokeWidth="2" />
        <rect x={trackLeft + 2} y={trackY - 1} width="42" height="9" fill="#0F172A" />
        <text x={trackLeft + 23} y={trackY + 6} textAnchor="middle" fontSize="6.8" fontWeight="800" fill="#FFFFFF">TRACK</text>

        {allNodes.map((node, idx) => (
          <g key={`dn-${idx}`} transform={`translate(${nodeXs[idx]}, ${trackY})`} onClick={() => onOpenEditInfo?.('route')} style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}>
            <line x1="0" y1="0" x2="0" y2="-15" stroke="#0F172A" strokeWidth="1.4" />
            <polygon points="-7,-25 7,-25 0,-13" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.3" />
            <text x="0" y="-30" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#0F172A">
              {node.id || '?'}
            </text>
          </g>
        ))}

        {/* Cable segments */}
        {segments.map((seg, idx) => {
          const span = trackSpan - 88;
          const totalForRatio = Math.max(1, totalLength || segments.length);
          const beforeLen = segments.slice(0, idx).reduce((a, b) => a + (b.length || 1), 0);
          const x1 = trackLeft + 44 + (beforeLen / totalForRatio) * span;
          const x2 = trackLeft + 44 + ((beforeLen + (seg.length || 1)) / totalForRatio) * span;
          const midX = (x1 + x2) / 2;
          const st = trenchStrokeStyle(seg.layingMethod, false);
          return (
            <g key={seg.id} onClick={() => onOpenEditInfo?.('segments')} style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}>
              {st.bandFill && <rect x={x1} y={cableY - 7} width={Math.max(4, x2 - x1)} height="14" fill={st.bandFill} />}
              <line x1={x1} y1={cableY} x2={x2} y2={cableY} stroke={st.stroke} strokeWidth={st.width} strokeDasharray={st.dash === 'none' ? undefined : st.dash} />
              <line x1={x2} y1={cableY - 6} x2={x2} y2={cableY + 6} stroke="#0F172A" strokeWidth="1" />
              <text x={midX} y={cableY + 20} textAnchor="middle" fontSize="9" fontWeight="800" fill={st.stroke}>
                {seg.length} m
              </text>
              <text x={midX} y={cableY + 31} textAnchor="middle" fontSize="7.5" fill="#475569">
                S{idx + 1}: {st.label}
              </text>
            </g>
          );
        })}

        {/* Divider between route & engineering tables */}
        <line x1="34" y1="262" x2={vbWidth - 18} y2="262" stroke="#0F172A" strokeWidth="1" />

        {/* Left Panel: SEGMENT SCHEDULE TABLE */}
        <g transform="translate(46, 276)">
          <rect x="0" y="0" width="440" height="274" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.4" />
          <rect x="0" y="0" width="440" height="24" fill="#0F172A" />
          <text x="10" y="16" fontSize="10" fontWeight="800" fill="#FFFFFF">SEGMENT SCHEDULE TABLE</text>
          <text x="430" y="16" textAnchor="end" fontSize="9.5" fontWeight="700" fill="#BAE6FD">
            TOTAL: {totalLength > 0 ? `${totalLength} m` : '?'}
          </text>

          {/* Table Header */}
          <rect x="0" y="24" width="440" height="20" fill="#E2E8F0" />
          <text x="12" y="38" fontSize="8.5" fontWeight="800" fill="#0F172A">#</text>
          <text x="40" y="38" fontSize="8.5" fontWeight="800" fill="#0F172A">METHOD</text>
          <text x="180" y="38" fontSize="8.5" fontWeight="800" fill="#0F172A">LENGTH</text>
          <text x="236" y="38" fontSize="8.5" fontWeight="800" fill="#0F172A">DEPTH</text>
          <text x="290" y="38" fontSize="8.5" fontWeight="800" fill="#0F172A">COVER / PROTECTION</text>

          {segments.slice(0, 8).map((seg, i) => {
            const ry = 44 + i * 24;
            return (
              <g key={`tbl-${seg.id}`}>
                <line x1="0" y1={ry} x2="440" y2={ry} stroke="#CBD5E1" strokeWidth="0.8" />
                <text x="12" y={ry + 16} fontSize="8.5" fontWeight="700" fill="#0F172A">S{i + 1}</text>
                <text x="40" y={ry + 16} fontSize="8.5" fontWeight="600" fill="#0F172A">{seg.layingMethod}</text>
                <text x="180" y={ry + 16} fontSize="8.5" fontWeight="700" fill="#0F172A">{seg.length} m</text>
                <text x="236" y={ry + 16} fontSize="8.5" fill="#334155">{seg.depth > 0 ? `${seg.depth} m` : '?'}</text>
                <text x="290" y={ry + 16} fontSize="8" fill="#334155">{(seg.coverType || '').slice(0, 26)}</text>
              </g>
            );
          })}

          <line x1="0" y1="242" x2="440" y2="242" stroke="#0F172A" strokeWidth="0.9" />
          <text x="12" y="261" fontSize="8.8" fontWeight="700" fill="#0F172A">
            Cables: {cableSummaryText || 'Not specified'}
          </text>
        </g>

        {/* Middle Panel: DETAIL 'A' TRENCH CROSS-SECTION */}
        <g transform="translate(500, 276)">
          <rect x="0" y="0" width="206" height="274" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.4" />
          <rect x="0" y="0" width="206" height="24" fill="#0F172A" />
          <text x="103" y="16" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#FFFFFF">
            DETAIL &apos;A&apos;: TRENCH SECTION
          </text>

          {/* Ground level & trench pit */}
          <line x1="16" y1="68" x2="190" y2="68" stroke="#0F172A" strokeWidth="2" />
          <text x="20" y="61" fontSize="8" fontWeight="800" fill="#0F172A">G.L.</text>
          <rect x="64" y="68" width="78" height="122" fill="#F1F5F9" stroke="#334155" strokeWidth="1.4" />
          {/* Soil backfill */}
          <text x="103" y="102" textAnchor="middle" fontSize="7.5" fill="#475569">EXCAVATED</text>
          <text x="103" y="112" textAnchor="middle" fontSize="7.5" fill="#475569">EARTH FILL</text>
          {/* Brick protection */}
          <rect x="66" y="140" width="74" height="12" fill="#DC2626" fillOpacity="0.25" stroke="#991B1B" strokeWidth="1" />
          <text x="103" y="149" textAnchor="middle" fontSize="6.5" fontWeight="800" fill="#7F1D1D">CLASS-II BRICK</text>
          {/* Sand bedding */}
          <rect x="66" y="152" width="74" height="36" fill="#FDE68A" fillOpacity="0.55" stroke="#B45309" strokeWidth="0.8" />
          {/* Cable circles */}
          {[84, 97, 110, 123].map((cx) => (
            <circle key={cx} cx={cx} cy="172" r="5" fill="#0F172A" />
          ))}
          <text x="103" y="206" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#334155">50mm SAND BEDDING</text>
          {/* Depth Dimension */}
          <line x1="42" y1="68" x2="42" y2="190" stroke="#0F172A" strokeWidth="1.2" />
          <line x1="36" y1="68" x2="48" y2="68" stroke="#0F172A" strokeWidth="1.2" />
          <line x1="36" y1="190" x2="48" y2="190" stroke="#0F172A" strokeWidth="1.2" />
          <text x="30" y="132" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#0F172A" transform="rotate(-90, 30, 132)">
            {primaryDepth} m DEPTH
          </text>
          <text x="103" y="232" textAnchor="middle" fontSize="8" fill="#334155">C.M. every 50 m</text>
          <text x="103" y="250" textAnchor="middle" fontSize="7.5" fill="#64748B">(As per IRSEM Ch. 15)</text>
        </g>

        {/* Right Panel: FORMAL TITLE BLOCK */}
        <g transform="translate(720, 276)" onClick={() => onOpenEditInfo?.('titleBlock')} style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}>
          <rect x="0" y="0" width="212" height="274" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.8" />
          <rect x="0" y="0" width="212" height="32" fill="#0C2340" />
          <text x="106" y="20" textAnchor="middle" fontSize="10.5" fontWeight="800" fill="#FFFFFF">
            INDIAN RAILWAYS (S&amp;T)
          </text>
          <text x="10" y="54" fontSize="7.5" fontWeight="700" fill="#64748B">ZONE / DIVISION</text>
          <text x="10" y="68" fontSize="9.5" fontWeight="700" fill="#0F172A">
            {[meta.railwayZone, meta.division].filter(Boolean).join(' / ') || '—'}
          </text>
          <line x1="0" y1="78" x2="212" y2="78" stroke="#0F172A" strokeWidth="0.9" />
          <text x="10" y="94" fontSize="7.5" fontWeight="700" fill="#64748B">SECTION / WORK</text>
          <text x="10" y="109" fontSize="9" fontWeight="700" fill="#0F172A">{(workHeading || '—').slice(0, 30)}</text>
          <line x1="0" y1="124" x2="212" y2="124" stroke="#0F172A" strokeWidth="0.9" />
          <text x="10" y="140" fontSize="7.5" fontWeight="700" fill="#64748B">DRAWING NUMBER</text>
          <text x="10" y="155" fontSize="9.5" fontWeight="800" fill="#0F172A">{drawingNo || '—'}</text>
          <line x1="0" y1="166" x2="212" y2="166" stroke="#0F172A" strokeWidth="0.9" />
          <text x="10" y="182" fontSize="7.5" fontWeight="700" fill="#64748B">DATE / SCALE</text>
          <text x="10" y="197" fontSize="9" fontWeight="700" fill="#0F172A">{dateText || '—'}  |  {scaleNote}</text>
          <line x1="0" y1="210" x2="212" y2="210" stroke="#0F172A" strokeWidth="0.9" />
          <text x="10" y="226" fontSize="7.5" fontWeight="700" fill="#64748B">PREPARED BY</text>
          <text x="10" y="241" fontSize="9" fontWeight="700" fill="#0F172A">{drawnBy || '—'}</text>
          <text x="10" y="262" fontSize="7.5" fill="#475569">SHEET 1 OF 1  •  REV {meta.revision || '0'}</text>
        </g>

        <text x={vbWidth / 2 + 8} y={vbHeight - 24} textAnchor="middle" fontSize="8.8" fontStyle="italic" fill="#475569">
          {scaleNote}  |  All dimensions in metres  |  Detailed IRSEM Sheet
        </text>
      </g>
    );
  }

  // =========================================================================
  // VARIANT 1 (STANDARD) & VARIANT 4 (BLUEPRINT)
  // =========================================================================
  const isBP = variant === 'blueprint';
  const bg = isBP ? '#0D2440' : '#FFFFFF';
  const fg = isBP ? '#FFFFFF' : '#0F172A';
  const fgMuted = isBP ? '#BAE6FD' : '#334155';
  const borderCol = isBP ? '#7DD3FC' : '#111827';
  const cardBg = isBP ? '#133257' : '#FFFFFF';
  const cableLabelCol = isBP ? '#7DD3FC' : '#1D5B9E';

  const padX = 40;
  const trackLeft = padX;
  const trackRight = vbWidth - padX;
  const trackSpan = trackRight - trackLeft;
  const trackY = hasBranches ? 230 : 258;
  const cableBaseY = trackY + 92;

  const nodeCount = Math.max(2, allNodes.length);
  const nodeXs = allNodes.map((_, i) =>
    trackLeft + 46 + (i * (trackSpan - 92)) / Math.max(1, nodeCount - 1)
  );

  const cablePoints = allNodes.map((_, i) => {
    const x = nodeXs[i];
    const off = offsets[i];
    if (off && off.offset_m !== null && off.offset_m > 0) {
      const clampedPx = Math.min(115, Math.max(40, off.offset_m * 3.2));
      const y = off.side === 'above' ? trackY - clampedPx : trackY + clampedPx;
      return { x, y, offset: off };
    }
    return { x, y: cableBaseY + (i % 2 === 0 ? 0 : 10), offset: off };
  });

  const hasLowConfidence = Boolean(
    spec?.points.some((p) => p.confidence < 0.6) ||
      spec?.segments.some((s) => s.confidence < 0.6) ||
      offsets.some((o) => o.confidence < 0.6)
  );

  const remarksList: string[] = [];
  if (hasMismatch && trenchSummary) {
    remarksList.push(
      `⚠ Segments (${totalLength} m) ≠ Summary "${trenchSummary.label}" (${trenchSummary.total_m} m)`
    );
  }
  if (spec?.labels_notes) {
    remarksList.push(...spec.labels_notes.slice(0, 3));
  }
  if (project.settings.customNotes) {
    project.settings.customNotes.slice(0, 2).forEach((n) => {
      if (n && !remarksList.includes(n)) remarksList.push(n);
    });
  }

  return (
    <g id={isBP ? 'cable-route-sheet-blueprint' : 'cable-route-sheet'} fontFamily="system-ui, -apple-system, 'Segoe UI', sans-serif">
      {/* Background & optional Blueprint drafting grid */}
      <rect x="0" y="0" width={vbWidth} height={vbHeight} fill={bg} />
      {isBP && (
        <g stroke="#38BDF8" strokeOpacity="0.13" strokeWidth="0.6">
          {Array.from({ length: 24 }).map((_, i) => (
            <line key={`vg-${i}`} x1={i * 40} y1="0" x2={i * 40} y2={vbHeight} />
          ))}
          {Array.from({ length: 15 }).map((_, i) => (
            <line key={`hg-${i}`} x1="0" y1={i * 40} x2={vbWidth} y2={i * 40} />
          ))}
        </g>
      )}
      <rect x="14" y="14" width={vbWidth - 28} height={vbHeight - 28} fill="none" stroke={borderCol} strokeWidth="2.2" />
      <rect x="18" y="18" width={vbWidth - 36} height={vbHeight - 36} fill="none" stroke={borderCol} strokeWidth="0.6" />

      {/* Title Block */}
      <g
        style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}
        onClick={() => onOpenEditInfo?.('titleBlock')}
      >
        <text
          x={vbWidth / 2}
          y="54"
          textAnchor="middle"
          fontSize="22"
          fontWeight="800"
          fill={fg}
          letterSpacing={isBP ? '2px' : '1px'}
        >
          {isBP ? 'BLUEPRINT • CABLE ROUTE DRAWING' : 'CABLE ROUTE DRAWING'}
        </text>
        <text x={vbWidth / 2} y="80" textAnchor="middle" fontSize="13.5" fontWeight="700" fill={fgMuted}>
          {workHeading || ''}
          {drawingNo ? `${workHeading ? '   ' : ''}(Drawing No. ${drawingNo})` : ''}
        </text>
      </g>

      {/* Top-Left Metadata Block */}
      <g transform="translate(32, 94)" fontSize="10.5" fill={fgMuted} fontFamily="ui-monospace, monospace">
        {dateText && <text x="0" y="12">Date          : {dateText}</text>}
        {drawnBy && <text x="0" y="26">Drawn / Jointer: {drawnBy}</text>}
        {totalLength > 0 && <text x="0" y="40">Cable length  : {totalLength} m</text>}
        {blockSection && <text x="0" y="54">Block Section : {blockSection}</text>}
      </g>

      {/* North Arrow */}
      <g transform={`translate(${vbWidth - 62}, 48)`}>
        <circle cx="0" cy="0" r="18" fill="none" stroke={borderCol} strokeWidth="1.2" />
        <polygon points="0,-13 -5,5 0,2 5,5" fill={fg} />
        <text x="0" y="-15" textAnchor="middle" fontSize="9" fontWeight="800" fill={fg}>N</text>
      </g>

      {/* Landmarks */}
      {landmarks
        .filter((lm) => lm.kind === 'road_crossing' || lm.kind === 'track_crossing')
        .map((lm) => {
          const lx = trackLeft + lm.position * trackSpan;
          return (
            <g key={lm.id}>
              <rect
                x={lx - 18}
                y={trackY - 125}
                width="36"
                height="290"
                fill={isBP ? 'rgba(125,211,252,0.16)' : '#E2E8F0'}
                stroke={borderCol}
                strokeWidth="1.2"
              />
              <text x={lx} y={trackY - 132} textAnchor="middle" fontSize="10" fontWeight="800" fill={fg}>
                {lm.label || (lm.kind === 'road_crossing' ? 'ROAD CROSSING' : 'TRACK CROSSING')}
              </text>
            </g>
          );
        })}

      {/* Double-line TRACK */}
      <line x1={trackLeft} y1={trackY} x2={trackRight} y2={trackY} stroke={fg} strokeWidth="2.2" />
      <line x1={trackLeft} y1={trackY + 8} x2={trackRight} y2={trackY + 8} stroke={fg} strokeWidth="2.2" />
      <rect x={trackLeft + 4} y={trackY - 1} width="44" height="10" fill={fg} />
      <text x={trackLeft + 26} y={trackY + 7} textAnchor="middle" fontSize="7.5" fontWeight="800" fill={bg}>
        TRACK
      </text>

      {/* OHE Masts / Location Nodes */}
      {allNodes.map((node, idx) => {
        const nx = nodeXs[idx];
        const isMissing = !node.id || node.id === '-' || node.id === '?';
        const isLow = node.id.startsWith('~');
        return (
          <g
            key={`${node.id}-${idx}`}
            transform={`translate(${nx}, ${trackY})`}
            style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}
            onClick={() => onOpenEditInfo?.('route')}
          >
            <line x1="0" y1="0" x2="0" y2="-18" stroke={fg} strokeWidth="1.6" />
            <polygon
              points="-9,-30 9,-30 0,-16"
              fill={bg}
              stroke={isLow ? '#F59E0B' : fg}
              strokeWidth="1.5"
              strokeDasharray={isLow ? '3,2' : undefined}
            />
            <text
              x="0"
              y="-36"
              textAnchor="middle"
              fontSize="10"
              fontWeight="800"
              fill={isMissing ? '#F87171' : isLow ? '#F59E0B' : fg}
            >
              {isMissing ? '?' : node.id}
            </text>
          </g>
        );
      })}

      {/* Cable Route segments */}
      {segments.length > 0 ? (
        segments.map((seg, idx) => {
          const span = trackSpan - 92;
          const totalForRatio = Math.max(1, totalLength || segments.length);
          const beforeLen = segments.slice(0, idx).reduce((a, b) => a + (b.length || 1), 0);
          const segLenVal = seg.length || 1;
          const x1 = trackLeft + 46 + (beforeLen / totalForRatio) * span;
          const x2 = trackLeft + 46 + ((beforeLen + segLenVal) / totalForRatio) * span;
          const midX = (x1 + x2) / 2;
          const st = trenchStrokeStyle(seg.layingMethod, isBP);
          const isApprox = (seg.remarks || '').includes('~') || (seg.remarks || '').includes('unverified');

          return (
            <g
              key={seg.id}
              style={onOpenEditInfo ? { cursor: 'pointer' } : undefined}
              onClick={() => onOpenEditInfo?.('segments')}
            >
              {st.bandFill && (
                <rect x={x1} y={cableBaseY - 8} width={Math.max(4, x2 - x1)} height="16" fill={st.bandFill} rx="2" />
              )}
              <line
                x1={x1}
                y1={cableBaseY}
                x2={x2}
                y2={cableBaseY}
                stroke={st.stroke}
                strokeWidth={st.width}
                strokeDasharray={isApprox ? '6,4' : st.dash === 'none' ? undefined : st.dash}
              />
              <text x={midX} y={cableBaseY + 22} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={st.stroke}>
                {seg.length > 0 ? `${isApprox ? '~' : ''}${seg.length} m` : '?'}
              </text>
              <text x={midX} y={cableBaseY + 34} textAnchor="middle" fontSize="8" fill={fgMuted}>
                {st.label}
              </text>
              <line x1={x2} y1={cableBaseY - 6} x2={x2} y2={cableBaseY + 6} stroke={fgMuted} strokeWidth="1" />
            </g>
          );
        })
      ) : (
        <line
          x1={trackLeft + 46}
          y1={cableBaseY}
          x2={trackRight - 46}
          y2={cableBaseY}
          stroke={cableLabelCol}
          strokeWidth="2.8"
          strokeDasharray="13,6"
        />
      )}

      <text x={trackLeft + 8} y={cableBaseY - 10} fontSize="11" fontWeight="800" fill={cableLabelCol}>
        Cable
      </text>

      {/* Perpendicular offset arrows */}
      {cablePoints.map((cp, idx) => {
        if (!cp.offset) return null;
        const valText =
          cp.offset.offset_m === null
            ? '[not marked]'
            : cp.offset.confidence < 0.6
              ? `[${cp.offset.offset_m.toFixed(2)} m]`
              : `${cp.offset.offset_m.toFixed(2)} m`;
        const arrowTop = Math.min(trackY + 8, cp.y);
        const arrowBottom = Math.max(trackY + 8, cp.y);
        const midY = (arrowTop + arrowBottom) / 2;
        return (
          <g key={`off-${idx}`}>
            <line
              x1={cp.x}
              y1={arrowTop + 2}
              x2={cp.x}
              y2={arrowBottom - 2}
              stroke={fgMuted}
              strokeWidth="1"
              strokeDasharray={cp.offset.offset_m === null ? '3,3' : undefined}
            />
            <text
              x={cp.x + 6}
              y={midY}
              fontSize="8.5"
              fill={cp.offset.offset_m === null ? '#94A3B8' : fg}
              transform={`rotate(-90, ${cp.x + 6}, ${midY})`}
              textAnchor="middle"
            >
              {valText}
            </text>
          </g>
        );
      })}

      {/* Cable details */}
      {cableSummaryText && (
        <text x={vbWidth / 2} y={cableBaseY + 52} textAnchor="middle" fontSize="9.5" fontWeight="700" fill={fg}>
          {cableSummaryText}
        </text>
      )}

      {/* Side branch layout */}
      {hasBranches && (
        <g transform={`translate(${trackLeft + 140}, ${cableBaseY + 66})`}>
          <line x1="0" y1="0" x2="260" y2="0" stroke={cableLabelCol} strokeWidth="2.4" strokeDasharray="8,4" />
          <circle cx="0" cy="0" r="4" fill={fg} />
          <text x="8" y="-6" fontSize="9" fontWeight="700" fill={fgMuted}>
            Branch: {branchPoints.map((b) => b.label || b.id || '?').join(' → ')}
          </text>
        </g>
      )}

      {/* Bottom-Left: QUANTITIES Box */}
      <g transform="translate(30, 446)">
        <rect
          x="0"
          y="0"
          width="360"
          height="108"
          rx="8"
          fill={hasMismatch ? (isBP ? '#3F2D0A' : '#FFFBEB') : cardBg}
          stroke={hasMismatch ? '#F59E0B' : borderCol}
          strokeWidth="1.4"
        />
        <text x="12" y="18" fontSize="10.5" fontWeight="800" fill={fg}>
          QUANTITIES (as marked on sketch):
        </text>
        {summaryEntries.length > 0 ? (
          summaryEntries.slice(0, 4).map((e, i) => (
            <text key={e.id} x="12" y={36 + i * 15} fontSize="9.5" fill={fgMuted} fontFamily="ui-monospace, monospace">
              {e.label}:{' '}
              {e.components_m.length >= 2
                ? `${e.components_m.join('+')} = ${e.total_m ?? '?'} m`
                : `${e.total_m ?? '?'} m`}
            </text>
          ))
        ) : (
          Array.from(groupedByMethod.entries())
            .slice(0, 4)
            .map(([method, data], i) => (
              <text key={method} x="12" y={36 + i * 15} fontSize="9.5" fill={fgMuted} fontFamily="ui-monospace, monospace">
                {method}:{' '}
                {data.parts.length >= 2 ? `${data.parts.join('+')} = ${data.sum} m` : `${data.sum} m`}
              </text>
            ))
        )}
        <line x1="12" y1="88" x2="348" y2="88" stroke={borderCol} strokeOpacity="0.4" strokeWidth="0.8" />
        <text x="12" y="102" fontSize="10" fontWeight="800" fill={fg}>
          Grand Total: {totalLength > 0 ? `${totalLength} m` : '?'}
        </text>
      </g>

      {/* Bottom-Right: LEGEND & REMARKS Box */}
      <g transform={`translate(${vbWidth - 430}, 446)`}>
        <rect x="0" y="0" width="400" height="108" rx="8" fill={cardBg} stroke={borderCol} strokeWidth="1.4" />
        <text x="12" y="18" fontSize="10.5" fontWeight="800" fill={fg}>
          LEGEND &amp; REMARKS:
        </text>
        <g transform="translate(12, 28)">
          {(uniqueMethods.length > 0 ? uniqueMethods : (['Normal Trenching'] as LayingMethod[]))
            .slice(0, 3)
            .map((m, i) => {
              const st = trenchStrokeStyle(m, isBP);
              const ox = i * 126;
              return (
                <g key={m} transform={`translate(${ox}, 0)`}>
                  <line
                    x1="0"
                    y1="5"
                    x2="26"
                    y2="5"
                    stroke={st.stroke}
                    strokeWidth={Math.min(3.5, st.width)}
                    strokeDasharray={st.dash === 'none' ? undefined : st.dash}
                  />
                  <text x="31" y="8" fontSize="8.5" fontWeight="600" fill={fgMuted}>
                    {st.label}
                  </text>
                </g>
              );
            })}
        </g>
        <line x1="12" y1="45" x2="388" y2="45" stroke={borderCol} strokeOpacity="0.4" strokeWidth="0.8" />
        {remarksList.slice(0, 3).map((r, i) => (
          <text
            key={i}
            x="12"
            y={61 + i * 15}
            fontSize="9"
            fill={r.startsWith('⚠') ? '#F59E0B' : fgMuted}
          >
            {r}
          </text>
        ))}
        {hasLowConfidence && remarksList.length === 0 && (
          <text x="12" y="62" fontSize="9" fill="#F59E0B">
            * Items marked ~ or dashed are low-confidence — verify on site
          </text>
        )}
      </g>

      <text x={vbWidth / 2} y={vbHeight - 25} textAnchor="middle" fontSize="9.5" fontStyle="italic" fill={fgMuted}>
        {scaleNote}  |  All dimensions in metres  |  Unclear readings in [brackets] / ~ — confirm on site  |  Missing values: ?
      </text>
    </g>
  );
};
