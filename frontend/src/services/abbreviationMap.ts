import type { LayingMethod } from '../types/drawing';

export interface AbbreviationEntry {
  abbr: string;
  meaning: string;
  category: 'trench' | 'cable' | 'landmark' | 'unit' | 'other';
  layingMethod?: LayingMethod;
}

export const DEFAULT_ABBREVIATIONS: AbbreviationEntry[] = [
  { abbr: 'NT', meaning: 'Normal Trenching', category: 'trench', layingMethod: 'Normal Trenching' },
  { abbr: 'OT', meaning: 'Open Trenching (Normal)', category: 'trench', layingMethod: 'Normal Trenching' },
  { abbr: 'TL', meaning: 'Trenchless / HDD', category: 'trench', layingMethod: 'Trenchless-HDD' },
  { abbr: 'HDD', meaning: 'Horizontal Directional Drilling', category: 'trench', layingMethod: 'Trenchless-HDD' },
  { abbr: 'GI', meaning: 'GI Pipe Encasement', category: 'trench', layingMethod: 'GI Pipe' },
  { abbr: 'RCC', meaning: 'RCC Pipe Encasement', category: 'trench', layingMethod: 'RCC Pipe' },
  { abbr: 'HDPE', meaning: 'HDPE / DWC Duct', category: 'trench', layingMethod: 'HDPE Pipe' },
  { abbr: 'DWC', meaning: 'Double-Wall Corrugated HDPE Pipe', category: 'trench', layingMethod: 'HDPE Pipe' },
  { abbr: 'TC', meaning: 'Track Crossing', category: 'trench', layingMethod: 'Track crossing' },
  { abbr: 'RC', meaning: 'Road Crossing', category: 'trench', layingMethod: 'Road crossing' },
  { abbr: 'CC', meaning: 'Culvert Crossing', category: 'trench', layingMethod: 'Culvert crossing' },
  { abbr: 'CT', meaning: 'Cable Trough', category: 'trench', layingMethod: 'Cable Trough' },
  { abbr: 'BR', meaning: 'Along Bridge', category: 'trench', layingMethod: 'Along Bridge' },
  { abbr: 'OHE', meaning: 'Overhead Equipment Mast', category: 'landmark' },
  { abbr: 'LC', meaning: 'Level Crossing Gate', category: 'landmark' },
  { abbr: 'SSP', meaning: 'Sub-Sectioning & Paralleling Post', category: 'landmark' },
  { abbr: 'TRD', meaning: 'Traction Distribution', category: 'landmark' },
  { abbr: 'J', meaning: 'Cable Joint', category: 'landmark' },
  { abbr: 'LB', meaning: 'Location Box (Apparatus Case)', category: 'landmark' },
  { abbr: 'JB', meaning: 'Junction Box', category: 'landmark' },
  { abbr: 'CM', meaning: 'Cable Route Marker', category: 'landmark' },
  { abbr: 'CRM', meaning: 'Cable Route Marker', category: 'landmark' },
  { abbr: 'CJM', meaning: 'Cable Joint Marker', category: 'landmark' },
  { abbr: 'OFC', meaning: 'Optical Fibre Cable', category: 'cable' },
  { abbr: 'Q', meaning: 'Quad Telecom Cable', category: 'cable' },
  { abbr: 'C', meaning: 'Core', category: 'unit' },
  { abbr: 'M', meaning: 'Metres', category: 'unit' },
  { abbr: 'MTR', meaning: 'Metres', category: 'unit' },
  { abbr: 'MTRS', meaning: 'Metres', category: 'unit' },
  { abbr: 'MTS', meaning: 'Metres', category: 'unit' },
];

const STORAGE_KEY = 'raildraw_abbreviations_v1';

export function loadAbbreviations(): AbbreviationEntry[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return DEFAULT_ABBREVIATIONS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_ABBREVIATIONS;
}

export function saveAbbreviations(entries: AbbreviationEntry[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // ignore storage errors
  }
}

export function lookupAbbreviation(
  token: string,
  entries: AbbreviationEntry[] = loadAbbreviations()
): AbbreviationEntry | undefined {
  const key = token.trim().toUpperCase().replace(/[.:]+$/, '');
  return entries.find((e) => e.abbr.toUpperCase() === key);
}
