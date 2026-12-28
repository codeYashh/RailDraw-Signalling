import { CableDetail, LayingMethod } from './drawing';

export type InputSourceType = 'typed' | 'voice' | 'sketch';

export interface SpecPoint {
  id: string;
  label: string;
  kind: string | null;
  confidence: number;
}

export interface SpecConnection {
  from: string;
  to: string;
  confidence: number;
}

export interface SpecSegment {
  id: string;
  length_m: number | null;
  trenching_type: LayingMethod | null;
  depth_m: number | null;
  notes: string | null;
  confidence: number;
}

export interface SpecCable {
  cable_type: CableDetail['cableType'] | null;
  count: number | null;
  core_count: number | null;
  conductor_size: string | null;
  confidence: number;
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
