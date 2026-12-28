import { DrawingProject } from '../types/drawing';
import {
  extractSpecFromTextDeterministic,
  validateDiagramSpec,
  buildProjectFromSpec,
} from './diagramPipeline';

export interface DimensionProposal {
  specifiedTotal: number;
  segmentsSum: number;
  difference: number;
  issueSummary: string;
  adjustedProject: DrawingProject;
  adjustedExplanation: string;
  adjustedSegmentsSummary: string;
  sumMatchedProject: DrawingProject;
  sumMatchedExplanation: string;
  sumMatchedSegmentsSummary: string;
}

export interface ParseResult {
  project: DrawingProject | null;
  summary: string;
  hindiSummary: string;
  error?: string;
  dimensionProposal?: DimensionProposal;
}

/**
 * Legacy wrapper around the strict unified extraction & validation pipeline.
 * Never clones a sample project and never invents missing locations, lengths, or cables.
 */
export function parseNaturalLanguagePrompt(
  prompt: string,
  _currentProject?: DrawingProject
): ParseResult {
  const spec = extractSpecFromTextDeterministic(prompt, 'typed');
  const validation = validateDiagramSpec(spec);

  if (validation.status === 'unreadable') {
    return {
      project: null,
      summary: '',
      hindiSummary: '',
      error: 'Could not read a diagram from this input',
    };
  }

  if (validation.status === 'needs_review') {
    const reasons = [
      ...validation.duplicateLabels.map((l) => `Duplicate label: ${l}`),
      ...validation.inconsistencies,
      ...validation.missingFields.map((f) => `Missing: ${f}`),
    ];
    return {
      project: null,
      summary: validation.summaryMessage,
      hindiSummary: '',
      error: `${validation.summaryMessage} (${reasons.join(' • ')})`,
    };
  }

  const project = buildProjectFromSpec(spec);
  const totalLength = project.segments.reduce((a, b) => a + (Number(b.length) || 0), 0);
  const segSummary = project.segments.map((s) => `${s.length}m ${s.layingMethod}`).join(' + ');
  const summary = `${project.startNode.id} → ${project.endNode.id} • ${totalLength} m • ${segSummary}`;
  const hindiSummary = `${project.startNode.id} से ${project.endNode.id} • कुल लम्बाई: ${totalLength} मीटर`;

  return { project, summary, hindiSummary };
}
