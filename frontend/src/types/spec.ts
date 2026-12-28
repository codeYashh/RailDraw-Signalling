import { CableDetail, LayingMethod } from './drawing';

export type InputSourceType = 'typed' | 'voice' | 'sketch';

export interface SpecEvidenceBox {
  /** Normalized 0..1 coordinates on the rotated sketch image */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  source: 'cv' | 'ocr' | 'notes' | 'user';
}

export interface SpecPoint {
  id: string;
  label: string;
  kind: string | null;
  confidence: number;
  evidence?: SpecEvidenceBox;
  /** Optional branch identifier if this node lies on a side branch */
  branchId?: string | null;
  /** Optional normalized coordinates for branch / multi-track layout */
  x?: number;
  y?: number;
}

export interface SpecConnection {
  from: string;
  to: string;
  confidence: number;
  branchId?: string | null;
}

export interface SpecSegment {
  id: string;
  length_m: number | null;
  trenching_type: LayingMethod | null;
  depth_m: number | null;
  notes: string | null;
  confidence: number;
  /** Original expression if parsed from a sum like "14+45+30+196" */
  raw_expression?: string | null;
  /** Component lengths if parsed from a sum */
  components_m?: number[];
  /** True if flagged by summary cross-check as a possible cause of mismatch */
  mismatch_suspect?: boolean;
  /** Optional branch identifier */
  branchId?: string | null;
  evidence?: SpecEvidenceBox;
}

export interface SpecOffset {
  id: string;
  mast_label: string;
  offset_m: number | null;
  side: 'above' | 'below';
  confidence: number;
  note?: string | null;
  evidence?: SpecEvidenceBox;
}

export interface SpecLandmark {
  id: string;
  kind:
    | 'road_crossing'
    | 'level_crossing'
    | 'track_crossing'
    | 'joint'
    | 'ssp_wall'
    | 'boundary'
    | 'temple'
    | 'water_tank'
    | 'over_run'
    | 'unknown_symbol';
  label: string;
  /** Normalized horizontal position 0..1 along route */
  position: number;
  side: 'above' | 'on' | 'below';
  confidence: number;
  evidence?: SpecEvidenceBox;
}

export interface SpecSummaryEntry {
  id: string;
  label: string;
  normalized_type: LayingMethod | 'cable' | 'trench' | 'other';
  components_m: number[];
  total_m: number | null;
  raw_line: string;
  confidence: number;
  evidence?: SpecEvidenceBox;
}

export interface SpecCable {
  cable_type: CableDetail['cableType'] | null;
  count: number | null;
  core_count: number | null;
  conductor_size: string | null;
  confidence: number;
  evidence?: SpecEvidenceBox;
}

export interface SpecMetadata {
  work_name?: string | null;
  station_section?: string | null;
  drawing_number?: string | null;
  drawn_by?: string | null;
  cable_jointer?: string | null;
  date?: string | null;
  block_section?: string | null;
  scale_note?: string | null;
}

export interface SpecFieldConfidence {
  points: number;
  connections: number;
  segments: number;
  total_distance_m: number;
  cables: number;
}

/**
 * Fixed structured extraction schema shared across typed text, voice transcript, and hand sketch.
 * Every field that is not explicitly visible or stated MUST be null — never guessed or invented.
 */
export interface DiagramSpec {
  source_type: InputSourceType;
  raw_input: string;
  points: SpecPoint[];
  connections: SpecConnection[];
  segments: SpecSegment[];
  total_distance_m: number | null;
  cables: SpecCable[];
  labels_notes: string[];
  station_section: string | null;
  work_name: string | null;
  railway_zone: string | null;
  division: string | null;
  field_confidence: SpecFieldConfidence;
  not_understood?: string[];
  assumed_units?: boolean;
  metadata?: SpecMetadata;
  offsets?: SpecOffset[];
  landmarks?: SpecLandmark[];
  summary_entries?: SpecSummaryEntry[];
}

export interface ImageQualityReport {
  ok: boolean;
  width: number;
  height: number;
  meanLuminance: number;
  stdLuminance: number;
  sharpness: number;
  issues: string[];
}

export interface SketchValidationResult {
  is_technical_sketch: boolean;
  confidence: number;
  reason: string;
  quality: ImageQualityReport;
}

export interface SpecValidationResult {
  status: 'valid' | 'needs_review' | 'unreadable';
  missingFields: string[];
  inconsistencies: string[];
  duplicateLabels: string[];
  lowConfidenceFields: string[];
  warnings?: string[];
  notUnderstood?: string[];
  hasUnverifiedValues?: boolean;
  summaryMessage: string;
  computedSegmentSum: number | null;
  summaryTotalMismatch?: {
    label: string;
    summaryTotal: number;
    segmentSum: number;
    diff: number;
  } | null;
}

export interface PipelineSuccess<T> {
  ok: true;
  data: T;
}

export interface PipelineFailure {
  ok: false;
  code:
    | 'INVALID_IMAGE'
    | 'NOT_A_SKETCH'
    | 'UNREADABLE'
    | 'NO_API_KEY'
    | 'NETWORK_ERROR'
    | 'TIMEOUT'
    | 'INVALID_JSON'
    | 'MODEL_ERROR';
  message: string;
}

export type PipelineOutcome<T> = PipelineSuccess<T> | PipelineFailure;
