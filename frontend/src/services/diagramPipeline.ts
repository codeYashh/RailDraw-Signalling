import type {
  CableDetail,
  DrawingProject,
  LayingMethod,
  LocationNode,
  PlacedSymbol,
  RouteSegment,
} from '../types/drawing';
import type {
  DiagramSpec,
  InputSourceType,
  PipelineOutcome,
  SpecCable,
  SpecConnection,
  SpecPoint,
  SpecSegment,
  SpecSummaryEntry,
  SpecValidationResult,
} from '../types/spec';
import { createEmptyProject, LAYING_METHODS } from '../constants/railwayData.ts';
import { lookupAbbreviation } from './abbreviationMap.ts';

const FIELD_CONFIDENCE_THRESHOLD = 0.6;

export const ALLOWED_LAYING_METHODS: LayingMethod[] = [
  'Normal Trenching',
  'Trenchless-HDD',
  'GI Pipe',
  'RCC Pipe',
  'HDPE Pipe',
  'Cable Trough',
  'Cable Tray',
  'Along Bridge',
  'Culvert crossing',
  'Road crossing',
  'Track crossing',
  'Rail crossing',
];

export const ALLOWED_CABLE_TYPES: CableDetail['cableType'][] = [
  'Signalling',
  'Power',
  'Telecom',
  'Optical Fibre',
  'Axle Counter',
  'Block',
];

function defaultDepthForMethod(method: LayingMethod): number {
  const found = LAYING_METHODS.find((m) => m.id === method);
  return found ? found.defaultDepth : 1.0;
}

function defaultCoverForMethod(method: LayingMethod): string {
  switch (method) {
    case 'Trenchless-HDD':
      return 'HDPE Casing Pipe (HDD)';
    case 'GI Pipe':
    case 'Rail crossing':
    case 'Culvert crossing':
      return '100mm GI Pipe Class B';
    case 'RCC Pipe':
    case 'Track crossing':
    case 'Road crossing':
      return '150mm RCC Pipe NP-2';
    case 'HDPE Pipe':
      return '110mm DWC HDPE Pipe';
    case 'Cable Trough':
      return 'Precast RCC Cable Trough';
    case 'Cable Tray':
      return 'Hot-Dip Galvanized Cable Tray';
    case 'Along Bridge':
      return 'Perforated GI Cable Tray';
    default:
      return 'Class II Bricks laid flat';
  }
}

export function normalizeLayingMethod(raw: string | null | undefined): LayingMethod | null {
  if (!raw) return null;
  const t = raw.toLowerCase().trim();
  if (!t) return null;
  if (
    t === 'tl' ||
    t === 'hdd' ||
    t.includes('hdd') ||
    t.includes('trenchless') ||
    t.includes('bore') ||
    t.includes('ट्रेंचलेस') ||
    t.includes('एचडीडी')
  ) {
    return 'Trenchless-HDD';
  }
  if (t.includes('track') || t.includes('ट्रैक') || t.includes('पटरी')) return 'Track crossing';
  if (t.includes('rail') || t.includes('रेल')) return 'Rail crossing';
  if (t.includes('road') || t.includes('lc') || t.includes('level crossing') || t.includes('सड़क') || t.includes('रोड')) {
    return 'Road crossing';
  }
  if (t.includes('culvert') || t.includes('nala') || t.includes('drain') || t.includes('कल्वर्ट') || t.includes('नाला')) {
    return 'Culvert crossing';
  }
  if (t.includes('bridge') || t.includes('पुल') || t.includes('ब्रिज')) return 'Along Bridge';
  if (t.includes('trough') || t.includes('ट्रफ')) return 'Cable Trough';
  if (t.includes('tray') || t.includes('ट्रे')) return 'Cable Tray';
  if (t.includes('hdpe') || t.includes('dwc') || t.includes('एचडीपीई')) return 'HDPE Pipe';
  if (t.includes('rcc') || t.includes('आरसीसी')) return 'RCC Pipe';
  if (t === 'gi' || t.includes('gi pipe') || t.includes('जीआई')) return 'GI Pipe';
  if (
    t === 'nt' ||
    t === 'ot' ||
    t.includes('open trench') ||
    t.includes('trench') ||
    t.includes('ट्रेंच') ||
    t.includes('खाई') ||
    t.includes('मिट्टी')
  ) {
    return 'Normal Trenching';
  }
  const abbrMatch = lookupAbbreviation(raw);
  if (abbrMatch?.layingMethod) {
    return abbrMatch.layingMethod;
  }
  return null;
}

function normalizeCableType(raw: string | null | undefined): CableDetail['cableType'] | null {
  if (!raw) return null;
  const t = raw.toLowerCase().trim();
  if (t.includes('power') || t.includes('पावर')) return 'Power';
  if (t.includes('optical') || t.includes('ofc') || t.includes('fibre') || t.includes('fiber')) return 'Optical Fibre';
  if (t.includes('telecom') || t.includes('quad') || t.includes('दूरसंचार')) return 'Telecom';
  if (t.includes('axle') || t.includes('ssdac') || t.includes('msdac')) return 'Axle Counter';
  if (t.includes('block')) return 'Block';
  if (t.includes('signal') || t.includes('सिगनल')) return 'Signalling';
  return null;
}

function normalizeDevanagariDigits(text: string): string {
  const map: Record<string, string> = {
    '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
    '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  };
  return text.replace(/[०-९]/g, (ch) => map[ch] || ch);
}

function normalizeSpokenNumbers(text: string): string {
  const rules: [RegExp, string][] = [
    [/एस\s*(\d+)/gi, 'S$1'],
    [/पी\s*(\d+)/gi, 'P$1'],
    [/एल\s*(\d+)/gi, 'L$1'],
    [/एच\s*(\d+)/gi, 'H$1'],
    [/सी\s*(\d+)/gi, 'C$1'],
    [/\bnine\s+hundred\s*(?:and\s*)?fifty\b/gi, '950'],
    [/\beight\s+hundred\s*(?:and\s*)?fifty\b/gi, '850'],
    [/\bseven\s+hundred\s*(?:and\s*)?fifty\b/gi, '750'],
    [/\bsix\s+hundred\s*(?:and\s*)?fifty\b/gi, '650'],
    [/\bfive\s+hundred\s*(?:and\s*)?fifty\b/gi, '550'],
    [/\bfour\s+hundred\s*(?:and\s*)?fifty\b/gi, '450'],
    [/\bfour\s+hundred\s*(?:and\s*)?thirty\b/gi, '430'],
    [/\bthree\s+hundred\s*(?:and\s*)?fifty\b/gi, '350'],
    [/\btwo\s+hundred\s*(?:and\s*)?fifty\b/gi, '250'],
    [/\bone\s+hundred\s*(?:and\s*)?fifty\b/gi, '150'],
    [/\bone\s+hundred\s*(?:and\s*)?twenty\b/gi, '120'],
    [/\bone\s+thousand\b/gi, '1000'],
    [/\btwo\s+thousand\b/gi, '2000'],
    [/\bnine\s+hundred\b/gi, '900'],
    [/\beight\s+hundred\b/gi, '800'],
    [/\bseven\s+hundred\b/gi, '700'],
    [/\bsix\s+hundred\b/gi, '600'],
    [/\bfive\s+hundred\b/gi, '500'],
    [/\bfour\s+hundred\b/gi, '400'],
    [/\bthree\s+hundred\b/gi, '300'],
    [/\btwo\s+hundred\b/gi, '200'],
    [/\bone\s+hundred\b/gi, '100'],
    [/एक\s*हजार|एक\s*हज़ार/gi, '1000'],
    [/दो\s*हजार|दो\s*हज़ार/gi, '2000'],
    [/पाँच\s*सौ|पांच\s*सौ/gi, '500'],
    [/चार\s*सौ\s*तीस/gi, '430'],
    [/चार\s*सौ/gi, '400'],
    [/तीन\s*सौ/gi, '300'],
    [/दो\s*सौ/gi, '200'],
    [/एक\s*सौ\s*पचास|डेढ़\s*सौ/gi, '150'],
    [/एक\s*सौ/gi, '100'],
    [/\btwenty[\s-]five\b/gi, '25'],
    [/\btwenty[\s-]four\b/gi, '24'],
    [/\bthirty[\s-]six\b/gi, '36'],
    [/\bforty[\s-]eight\b/gi, '48'],
    [/\bninety\b/gi, '90'],
    [/\beighty\b/gi, '80'],
    [/\bseventy\b/gi, '70'],
    [/\bsixty\b/gi, '60'],
    [/\bfifty\b/gi, '50'],
    [/\bforty\b/gi, '40'],
    [/\bthirty\b/gi, '30'],
    [/\btwenty\b/gi, '20'],
    [/\bfifteen\b/gi, '15'],
    [/\btwelve\b/gi, '12'],
    [/\beleven\b/gi, '11'],
    [/\bten\b/gi, '10'],
    [/\bnine\b/gi, '9'],
    [/\beight\b/gi, '8'],
    [/\bseven\b/gi, '7'],
    [/\bsix\b/gi, '6'],
    [/\bfive\b/gi, '5'],
    [/\bfour\b/gi, '4'],
    [/\bthree\b/gi, '3'],
    [/\btwo\b/gi, '2'],
    [/\bone\b/gi, '1'],
    [/पचास/gi, '50'],
    [/चालीस/gi, '40'],
    [/तीस/gi, '30'],
    [/बीस/gi, '20'],
    [/बारह/gi, '12'],
    [/सात/gi, '7'],
    [/छह|छः/gi, '6'],
    [/पाँच|पांच/gi, '5'],
    [/चार/gi, '4'],
    [/तीन/gi, '3'],
    [/दो/gi, '2'],
    [/एक/gi, '1'],
  ];
  let out = text;
  for (const [pattern, rep] of rules) {
    out = out.replace(pattern, rep);
  }
  return out;
}

function cleanNodeLabel(raw: string): string {
  return raw
    .replace(/^(?:cable\s+route|signalling\s+route|route|drawing|plan|cable|draw|make|create|generate|show|a|the|केबल\s*का\s*नक्शा|केबल\s*रूट|नक्शा|बनाओ|दिखाओ)\s+/i, '')
    .replace(/एल\s*(\d+)/gi, 'L$1')
    .replace(/\s+/g, ' ')
    .replace(/\s+\d+\s*(?:mtrs?|mtr|m|meter|meters|metre|metres|km|मीटर|मी)\b.*$/i, '')
    .trim()
    .toUpperCase();
}

/**
 * 100% offline rule-based extractor for typed text & voice transcripts.
 * Supports: mtr, meter, m, km, no., nos, core, C, NT, GI, TL, HDD, RCC, HDPE, English & Hindi number words.
 * Extracts ONLY what is explicitly stated — returns null for every missing field.
 */
export function extractSpecFromTextDeterministic(
  rawText: string,
  sourceType: 'typed' | 'voice'
): DiagramSpec {
  const normalized = normalizeSpokenNumbers(normalizeDevanagariDigits(rawText.trim()));
  const lower = normalized.toLowerCase();

  const points: SpecPoint[] = [];
  const connections: SpecConnection[] = [];
  const segments: SpecSegment[] = [];
  const cables: SpecCable[] = [];
  const labels_notes: string[] = [];

  // 1. Start / End locations
  const hindiFromTo = normalized.match(
    /([a-zA-Z0-9\u0900-\u097F\s_-]+?)\s*से\s+([a-zA-Z0-9\u0900-\u097F\s_-]+?)\s*तक/i
  );
  const engFromTo =
    normalized.match(
      /(?:from|between)\s+([a-zA-Z0-9][a-zA-Z0-9\s./-]{0,28}?)\s+(?:to|and|->|–)\s+([a-zA-Z0-9][a-zA-Z0-9\s./-]{0,28}?)(?=\s*(?:,|;|\.|with\b|for\b|having\b|total\b|length\b|\d+\s*(?:mtrs?|mtr|m|meter|meters|metre|metres|km)\b|$))/i
    ) ||
    normalized.match(
      /^([a-zA-Z0-9][a-zA-Z0-9\s-]{0,18}?)\s+(?:to|->)\s+([a-zA-Z0-9][a-zA-Z0-9\s-]{0,22}?)(?=\s*(?:,|;|\.|with\b|for\b|\d+\s*(?:mtrs?|mtr|m|meter|meters|metre|metres|km)\b|$))/i
    );

  const matchPair = hindiFromTo || engFromTo;
  if (matchPair && matchPair[1] && matchPair[2]) {
    const p1 = cleanNodeLabel(matchPair[1]);
    const p2 = cleanNodeLabel(matchPair[2]);
    if (p1) points.push({ id: p1, label: p1, kind: null, confidence: 0.92 });
    if (p2) points.push({ id: p2, label: p2, kind: null, confidence: 0.92 });
    if (p1 && p2) connections.push({ from: p1, to: p2, confidence: 0.92 });
  }

  // Detect approximate markers like "around", "approx", "about", "roughly", "nearly", "~"
  const approxPrefix = /(?:around|approx\.?|approximately|about|roughly|nearly|lagbhag|लगभग|करीब|~)\s*/gi;
  const hasApproxNumbers = approxPrefix.test(lower);
  const cleanedApprox = lower.replace(approxPrefix, '');

  // 2. Explicit depth
  const depthMatch = cleanedApprox.match(
    /(?:depth\s*(?:of|is|=|:)?\s*(\d+(?:\.\d+)?)\s*(?:mtrs?|metrs?|mters?|meters?|metres?|m)|(\d+(?:\.\d+)?)\s*(?:mtrs?|metrs?|mters?|meters?|metres?|m)\s*(?:deep|depth))/i
  );
  const explicitDepth = depthMatch ? parseFloat(depthMatch[1] || depthMatch[2]) : null;

  // 3. Explicit segments (supports typos, variants, AND unitless numbers before a laying type)
  let assumedUnits = false;
  const consumedSpans: string[] = [];
  const segmentRegex =
    /\b(\d+(?:\.\d+)?)\s*(km|kms|kilometer|kilometers|kilometre|kilometres|mtrs?|metrs?|mters?|meters?|metres?|m|मीटर|मी)?\s*(?:of|in|via|by|का|पर|में)?\s*(trenchless(?:\s*-\s*hdd|\s*hdd)?|trenchles|trnchless|hdd|\btl\b|ट्रेंचलेस|एचडीडी|gi\s*pipes?|\bgi\b|जीआई\s*पाइप|rcc\s*pipes?|\brcc\b|आरसीसी\s*पाइप|hdpe(?:\s*pipes?)?|dwc(?:\s*pipes?)?|एचडीपीई|normal\s*trenching|normal\s*trenchnig|open\s*trenching|soil\s*trenching|trenching|trench|\bnt\b|नॉर्मल\s*ट्रेंचिंग|ट्रेंचिंग|ट्रेंच|खाई|मिट्टी\s*में|जमीन\s*में|track\s*crossings?|rail\s*crossings?|ट्रैक\s*क्रॉसिंग|रेल\s*क्रॉसिंग|पटरी\s*क्रॉसिंग|road\s*crossings?|सड़क\s*क्रॉसिंग|रोड\s*क्रॉसिंग|along\s*bridge|bridge(?:\s*crossing)?|पुल|ब्रिज|culvert(?:\s*crossings?)?|कल्वर्ट(?:\s*क्रॉसिंग)?|नाला|cable\s*trays?|केबल\s*ट्रे|ट्रे|cable\s*troughs?|केबल\s*ट्रफ|ट्रफ)/gi;

  let segMatch: RegExpExecArray | null;
  while ((segMatch = segmentRegex.exec(cleanedApprox)) !== null) {
    let length = parseFloat(segMatch[1]);
    const rawUnit = (segMatch[2] || '').toLowerCase();
    if (!rawUnit) assumedUnits = true;
    if (rawUnit.startsWith('km') || rawUnit.startsWith('kilo')) length *= 1000;
    const methodRaw = segMatch[3].replace(/trenchles|trnchless/i, 'trenchless').replace(/trenchnig/i, 'trenching');
    const method = normalizeLayingMethod(methodRaw);
    if (length > 0 && method) {
      consumedSpans.push(segMatch[0]);
      segments.push({
        id: `seg-${segments.length + 1}`,
        length_m: Math.round(length * 100) / 100,
        trenching_type: method,
        depth_m: explicitDepth,
        notes: hasApproxNumbers ? '~approx' : null,
        confidence: hasApproxNumbers || !rawUnit ? 0.55 : 0.9,
      });
    }
  }

  // 4. Explicit total distance (supports approximate words & unit typos)
  let totalDistance: number | null = null;
  const totalPatterns = [
    /(?:total\s*(?:length|distance)?|कुल\s*(?:लंबाई|दूरी)?)\s*(?:is|=|:)?\s*(\d+(?:\.\d+)?)\s*(km|kms|kilometer|kilometers|mtrs?|metrs?|mters?|meters?|metres?|m|मीटर)/i,
    /,\s*(\d+(?:\.\d+)?)\s*(km|kms|kilometer|kilometers|mtrs?|metrs?|mters?|meters?|metres?|m|मीटर)\s*(?::|,|\b(?:split|with|having)\b|$)/i,
    /(?:route|cable\s*route)\s+(?:of\s+)?(\d+(?:\.\d+)?)\s*(km|kms|mtrs?|metrs?|mters?|meters?|metres?|m|मीटर)\b/i,
  ];
  for (const pat of totalPatterns) {
    const m = cleanedApprox.match(pat);
    if (m && m[1]) {
      let val = parseFloat(m[1]);
      if ((m[2] || '').toLowerCase().startsWith('km')) val *= 1000;
      if (val > 0) {
        totalDistance = Math.round(val * 100) / 100;
        consumedSpans.push(m[0]);
        break;
      }
    }
  }

  // 5. Explicit cable details ("7 nos 12 core cables", "7x12C", "7 cables of 12 core signalling")
  const cablePatterns = [
    /(\d+)\s*(?:nos\.?|no\.?|nos|cables?|runs?|केबल|संख्या)\s*(?:x|\*|of|का|गुना)?\s*(\d+)\s*(?:c\b|core|cores|fibre|fiber|quad|कोर)(?:\s*(signalling|signaling|power|telecom|ofc|optical\s*fibre|axle\s*counter|block|सिगनलिंग|पावर))?/i,
    /(\d+)\s*(?:x|\*)\s*(\d+)\s*(?:c\b|core|cores|fibre|fiber|quad|कोर)(?:\s*(signalling|signaling|power|telecom|ofc|optical\s*fibre|axle\s*counter|block|सिगनलिंग|पावर))?/i,
  ];
  let cableMatch: RegExpMatchArray | null = null;
  for (const pat of cablePatterns) {
    const m = lower.match(pat);
    if (m) {
      cableMatch = m;
      break;
    }
  }
  const singleCoreMatch = !cableMatch
    ? lower.match(/(\d+)\s*(?:core|cores|fibre|fiber|quad|कोर)(?:\s*(signalling|signaling|power|telecom|ofc|optical\s*fibre|block))?/i)
    : null;

  if (cableMatch) {
    cables.push({
      cable_type: normalizeCableType(cableMatch[3]) || normalizeCableType(lower),
      count: parseInt(cableMatch[1], 10),
      core_count: parseInt(cableMatch[2], 10),
      conductor_size: null,
      confidence: 0.9,
    });
  } else if (singleCoreMatch) {
    cables.push({
      cable_type: normalizeCableType(singleCoreMatch[2]) || normalizeCableType(lower),
      count: null,
      core_count: parseInt(singleCoreMatch[1], 10),
      conductor_size: null,
      confidence: 0.7,
    });
  } else {
    const mentionedType = normalizeCableType(lower);
    if (mentionedType && /\b(cable|ofc|केबल)\b/i.test(lower)) {
      cables.push({
        cable_type: mentionedType,
        count: null,
        core_count: null,
        conductor_size: null,
        confidence: 0.55,
      });
    }
  }

  let railwayZone: string | null = null;
  if (lower.includes('northern railway') || lower.includes('उत्तर रेलवे')) railwayZone = 'Northern Railway (NR)';
  else if (lower.includes('western railway') || lower.includes('पश्चिम रेलवे')) railwayZone = 'Western Railway (WR)';
  else if (lower.includes('central railway') || lower.includes('मध्य रेलवे')) railwayZone = 'Central Railway (CR)';
  else if (lower.includes('southern railway') || lower.includes('दक्षिण रेलवे')) railwayZone = 'Southern Railway (SR)';
  else if (lower.includes('eastern railway') || lower.includes('पूर्व रेलवे')) railwayZone = 'Eastern Railway (ER)';

  // Track leftover unrecognized phrases for transparency ("Not understood" note)
  let leftover = cleanedApprox;
  if (matchPair?.[0]) leftover = leftover.replace(matchPair[0].toLowerCase(), ' ');
  for (const span of consumedSpans) leftover = leftover.replace(span.toLowerCase(), ' ');
  if (cableMatch?.[0]) leftover = leftover.replace(cableMatch[0].toLowerCase(), ' ');
  if (singleCoreMatch?.[0]) leftover = leftover.replace(singleCoreMatch[0].toLowerCase(), ' ');
  const ignoredNoise = new Set([
    'cable', 'cables', 'route', 'plan', 'drawing', 'signalling', 'signaling', 'power',
    'telecom', 'ofc', 'from', 'to', 'between', 'and', 'with', 'of', 'in', 'the', 'a', 'an',
    'is', 'for', 'total', 'length', 'distance', 'approx', 'around', 'about', 'roughly',
    'nearly', 'split', 'having', 'please', 'draw', 'make', 'create', 'show', 'generate',
    'northern', 'western', 'central', 'southern', 'eastern', 'railway', 'nos', 'no', 'core',
  ]);
  const notUnderstood = Array.from(
    new Set(
      leftover
        .split(/[,;:.!?()]+/)
        .map((part) => part.trim())
        .filter((part) => {
          if (!part) return false;
          const words = part.split(/\s+/).filter((w) => w.length > 1 && !ignoredNoise.has(w));
          return words.length > 0;
        })
    )
  ).slice(0, 4);

  return {
    source_type: sourceType,
    raw_input: rawText.trim(),
    points,
    connections,
    segments,
    total_distance_m: totalDistance,
    cables,
    labels_notes,
    station_section: null,
    work_name: null,
    railway_zone: railwayZone,
    division: null,
    not_understood: notUnderstood,
    assumed_units: assumedUnits,
    field_confidence: {
      points: points.length >= 2 ? 0.92 : points.length === 1 ? 0.5 : 0,
      connections: connections.length > 0 ? 0.92 : 0,
      segments: segments.length > 0 ? (hasApproxNumbers || assumedUnits ? 0.55 : 0.9) : 0,
      total_distance_m: totalDistance !== null ? (hasApproxNumbers ? 0.55 : 0.9) : 0,
      cables:
        cables.length > 0 && cables[0].count !== null && cables[0].core_count !== null && cables[0].cable_type !== null
          ? 0.9
          : cables.length > 0
            ? 0.55
            : 0,
    },
  };
}

/**
 * Offline wrapper for typed text or voice transcript. Never calls any cloud API or backend.
 */
export async function extractSpecFromText(
  rawText: string,
  sourceType: 'typed' | 'voice'
): Promise<PipelineOutcome<DiagramSpec>> {
  const cleaned = rawText.trim();
  if (!cleaned) {
    return {
      ok: false,
      code: 'UNREADABLE',
      message: 'Please enter or speak a railway cable route description.',
    };
  }
  return {
    ok: true,
    data: extractSpecFromTextDeterministic(cleaned, sourceType),
  };
}

/**
 * Creates a blank editable Spec for the Guided Form (most reliable path).
 */
export function createGuidedSpec(): DiagramSpec {
  return {
    source_type: 'typed',
    raw_input: 'Guided Form Entry',
    points: [
      { id: '', label: '', kind: 'location_box_single', confidence: 1.0 },
      { id: '', label: '', kind: 'location_box_single', confidence: 1.0 },
    ],
    connections: [],
    segments: [
      {
        id: `seg-${Date.now()}`,
        length_m: null,
        trenching_type: null,
        depth_m: null,
        notes: null,
        confidence: 1.0,
      },
    ],
    total_distance_m: null,
    cables: [
      {
        cable_type: null,
        count: null,
        core_count: null,
        conductor_size: null,
        confidence: 1.0,
      },
    ],
    labels_notes: [],
    station_section: null,
    work_name: null,
    railway_zone: null,
    division: null,
    field_confidence: {
      points: 1.0,
      connections: 1.0,
      segments: 1.0,
      total_distance_m: 1.0,
      cables: 1.0,
    },
  };
}

/**
 * Explicitly labelled EXAMPLE ONLY spec for the Help screen's "Try Example" button.
 * NEVER called by any parser, extractor, catch block, or fallback path.
 */
export function createHelpExampleSpec(): DiagramSpec {
  return {
    source_type: 'typed',
    raw_input: '[EXAMPLE ONLY] Cable route from BOX-A to BOX-B, 300 m, 30 m TL, 70 m GI, 200 m NT, 4x12C Signalling',
    points: [
      { id: 'BOX-A', label: 'BOX-A', kind: 'location_box_single', confidence: 1.0 },
      { id: 'BOX-B', label: 'BOX-B', kind: 'location_box_single', confidence: 1.0 },
    ],
    connections: [{ from: 'BOX-A', to: 'BOX-B', confidence: 1.0 }],
    segments: [
      { id: 'ex-1', length_m: 30, trenching_type: 'Trenchless-HDD', depth_m: 1.5, notes: 'Example crossing', confidence: 1.0 },
      { id: 'ex-2', length_m: 70, trenching_type: 'GI Pipe', depth_m: 1.2, notes: 'Example casing', confidence: 1.0 },
      { id: 'ex-3', length_m: 200, trenching_type: 'Normal Trenching', depth_m: 1.0, notes: 'Example trench', confidence: 1.0 },
    ],
    total_distance_m: 300,
    cables: [
      { cable_type: 'Signalling', count: 4, core_count: 12, conductor_size: '1.5 sq mm', confidence: 1.0 },
    ],
    labels_notes: ['EXAMPLE ONLY — replace with your actual site measurements'],
    station_section: 'Example Section',
    work_name: 'EXAMPLE CABLE ROUTE (NOT REAL SITE DATA)',
    railway_zone: null,
    division: null,
    field_confidence: {
      points: 1.0,
      connections: 1.0,
      segments: 1.0,
      total_distance_m: 1.0,
      cables: 1.0,
    },
  };
}

/**
 * Permissive non-blocking Spec validator.
 * Converts missing fields, low-confidence values, duplicate labels, and total mismatches
 * into non-blocking warnings so users can always generate a drawing from whatever details
 * are available. Only completely empty / unreadable input returns status: 'unreadable'.
 */
export function validateDiagramSpec(spec: DiagramSpec): SpecValidationResult {
  const missingFields: string[] = [];
  const inconsistencies: string[] = [];
  const duplicateLabels: string[] = [];
  const lowConfidenceFields: string[] = [];
  const warnings: string[] = [];

  const hasAnySignal =
    spec.points.length > 0 ||
    spec.connections.length > 0 ||
    spec.segments.length > 0 ||
    spec.total_distance_m !== null ||
    spec.cables.length > 0 ||
    spec.labels_notes.length > 0;

  if (!hasAnySignal) {
    return {
      status: 'unreadable',
      missingFields: [],
      inconsistencies: [],
      duplicateLabels: [],
      lowConfidenceFields: [],
      warnings: [],
      notUnderstood: spec.not_understood || [],
      hasUnverifiedValues: false,
      summaryMessage: 'Could not read a diagram from this input',
      computedSegmentSum: null,
    };
  }

  const nonEmptyPoints = spec.points.filter((p) => p.id.trim().length > 0);
  const seen = new Set<string>();
  for (const pt of nonEmptyPoints) {
    const key = pt.id.trim().toUpperCase();
    if (seen.has(key)) {
      if (!duplicateLabels.includes(pt.id.trim())) {
        duplicateLabels.push(pt.id.trim());
        warnings.push(`Duplicate location label: ${pt.id.trim()}`);
      }
    } else {
      seen.add(key);
    }
  }

  if (nonEmptyPoints.length === 0) {
    warnings.push('No location labels entered — drawing will show "-" for missing points.');
  } else if (nonEmptyPoints.length === 1) {
    warnings.push('Only one location label entered — the other end will show "-".');
  }

  if (spec.assumed_units) {
    warnings.push('Assumed metres (m) where no unit was given.');
  }

  let computedSum: number | null = null;
  const validSegments = spec.segments.filter((s) => s.length_m !== null && s.length_m > 0);
  if (validSegments.length === 0 && (spec.total_distance_m === null || spec.total_distance_m <= 0)) {
    warnings.push('No lengths entered — drawing will be generated without distance labels.');
  } else if (validSegments.length > 0) {
    computedSum = Math.round(validSegments.reduce((acc, s) => acc + (s.length_m || 0), 0) * 100) / 100;
    if (
      spec.total_distance_m !== null &&
      spec.total_distance_m > 0 &&
      Math.abs(computedSum - spec.total_distance_m) > 0.5
    ) {
      const msg = `Segments add up to ${computedSum} m but the total says ${spec.total_distance_m} m.`;
      inconsistencies.push(msg);
      warnings.push(msg);
    }
  }

  // Cross-check against handwritten summary block entries (never silently fix numbers)
  let summaryTotalMismatch: SpecValidationResult['summaryTotalMismatch'] = null;
  if (spec.summary_entries && spec.summary_entries.length > 0) {
    for (const entry of spec.summary_entries) {
      if (entry.components_m.length >= 2 && entry.total_m !== null) {
        const compSum = Math.round(entry.components_m.reduce((a, b) => a + b, 0) * 100) / 100;
        if (Math.abs(compSum - entry.total_m) > 0.5) {
          const msg = `Summary "${entry.label}" components add up to ${compSum} m, but written total is ${entry.total_m} m.`;
          inconsistencies.push(msg);
          warnings.push(msg);
        }
      }
      if (
        computedSum !== null &&
        entry.total_m !== null &&
        (entry.normalized_type === 'trench' || entry.normalized_type === 'other') &&
        Math.abs(computedSum - entry.total_m) > 0.5
      ) {
        const diff = Math.round((computedSum - entry.total_m) * 100) / 100;
        summaryTotalMismatch = {
          label: entry.label,
          summaryTotal: entry.total_m,
          segmentSum: computedSum,
          diff,
        };
        const msg = `Drawing segments sum (${computedSum} m) does not match summary "${entry.label}" (${entry.total_m} m) — diff ${diff > 0 ? '+' : ''}${diff} m.`;
        inconsistencies.push(msg);
        warnings.push(msg);
      }
    }
  }

  const fc = spec.field_confidence;
  if (spec.points.some((p) => p.confidence < FIELD_CONFIDENCE_THRESHOLD) || (spec.points.length > 0 && fc.points < FIELD_CONFIDENCE_THRESHOLD)) {
    lowConfidenceFields.push('points');
  }
  if (spec.segments.some((s) => s.confidence < FIELD_CONFIDENCE_THRESHOLD) || (spec.segments.length > 0 && fc.segments < FIELD_CONFIDENCE_THRESHOLD)) {
    lowConfidenceFields.push('segments');
  }
  if (spec.total_distance_m !== null && fc.total_distance_m < FIELD_CONFIDENCE_THRESHOLD) {
    lowConfidenceFields.push('total distance');
  }
  if (spec.cables.length > 0 && fc.cables < FIELD_CONFIDENCE_THRESHOLD) {
    lowConfidenceFields.push('cables');
  }

  const hasUnverifiedValues =
    lowConfidenceFields.length > 0 ||
    spec.points.some((p) => !p.id.trim()) ||
    Boolean(spec.assumed_units);

  if (hasUnverifiedValues) {
    warnings.push('Some values are approximate or unverified — highlighted in yellow.');
  }

  const pointText =
    nonEmptyPoints.length >= 2
      ? `${nonEmptyPoints[0].label || nonEmptyPoints[0].id} to ${nonEmptyPoints[nonEmptyPoints.length - 1].label || nonEmptyPoints[nonEmptyPoints.length - 1].id}`
      : nonEmptyPoints.length === 1
        ? nonEmptyPoints[0].label || nonEmptyPoints[0].id
        : 'unspecified route';
  const distText =
    computedSum !== null
      ? `${computedSum} m`
      : spec.total_distance_m !== null
        ? `${spec.total_distance_m} m`
        : 'no distance';

  const summaryMessage =
    warnings.length > 0
      ? `Ready to draw (${pointText}, ${distText}) with ${warnings.length} warning(s).`
      : `Ready to draw: ${pointText}, ${distText}.`;

  return {
    status: 'valid',
    missingFields,
    inconsistencies,
    duplicateLabels,
    lowConfidenceFields,
    warnings,
    notUnderstood: spec.not_understood || [],
    hasUnverifiedValues,
    summaryMessage,
    computedSegmentSum: computedSum,
    summaryTotalMismatch,
  };
}

/**
 * Transparent user-triggered helper that balances segment lengths so they sum exactly
 * to a target total distance. Marks adjusted segments with "Auto-balanced — verify".
 * NEVER called automatically behind the user's back.
 */
export function balanceSegmentsToTotal(
  segments: SpecSegment[],
  targetTotal: number
): SpecSegment[] {
  if (!segments.length || !Number.isFinite(targetTotal) || targetTotal <= 0) {
    return segments;
  }

  const round1 = (v: number) => Math.round(v * 10) / 10;
  const cloned = segments.map((s) => ({ ...s }));
  const missingIndices: number[] = [];
  let knownSum = 0;

  cloned.forEach((s, i) => {
    if (s.length_m === null || s.length_m <= 0) {
      missingIndices.push(i);
    } else {
      knownSum += s.length_m;
    }
  });

  // Case 1: Fill missing segment lengths evenly from remaining total
  if (missingIndices.length > 0 && knownSum < targetTotal) {
    const remaining = round1(targetTotal - knownSum);
    let assigned = 0;
    missingIndices.forEach((idx, pos) => {
      const len =
        pos === missingIndices.length - 1
          ? Math.max(0.5, round1(remaining - assigned))
          : Math.max(0.5, Math.floor((remaining / missingIndices.length) * 10) / 10);
      assigned = round1(assigned + len);
      cloned[idx].length_m = len;
      cloned[idx].notes = 'Auto-balanced — verify';
      cloned[idx].confidence = 1.0;
    });
    return cloned;
  }

  // Case 2: All lengths present but sum != targetTotal -> adjust longest Normal Trenching first
  const currentSum = round1(cloned.reduce((acc, s) => acc + (s.length_m || 0), 0));
  const diff = round1(targetTotal - currentSum);
  if (Math.abs(diff) <= 0.01) return cloned;

  let adjustIdx = -1;
  cloned.forEach((s, i) => {
    if (s.trenching_type === 'Normal Trenching') {
      if (adjustIdx === -1 || (s.length_m || 0) > (cloned[adjustIdx].length_m || 0)) {
        adjustIdx = i;
      }
    }
  });

  if (adjustIdx >= 0 && (cloned[adjustIdx].length_m || 0) + diff >= 1) {
    cloned[adjustIdx].length_m = round1((cloned[adjustIdx].length_m || 0) + diff);
    cloned[adjustIdx].notes = 'Auto-balanced — verify';
    cloned[adjustIdx].confidence = 1.0;
    return cloned;
  }

  // Case 3: Proportional scaling across all segments
  const ratio = targetTotal / Math.max(0.1, currentSum);
  let running = 0;
  return cloned.map((s, idx) => {
    if (idx === cloned.length - 1) {
      return {
        ...s,
        length_m: Math.max(0.5, round1(targetTotal - running)),
        notes: 'Auto-balanced — verify',
        confidence: 1.0,
      };
    }
    const nextLen = Math.max(0.5, round1((s.length_m || 1) * ratio));
    running = round1(running + nextLen);
    return {
      ...s,
      length_m: nextLen,
      notes: 'Auto-balanced — verify',
      confidence: 1.0,
    };
  });
}

/**
 * Deterministic rendering builder: converts whatever reasonable details were extracted
 * or entered into a DrawingProject. Never invents sample values (missing values are left
 * blank or shown as "-"), and flags approximate/low-confidence values clearly.
 */
export function buildProjectFromSpec(spec: DiagramSpec): DrawingProject {
  const validation = validateDiagramSpec(spec);
  if (validation.status === 'unreadable') {
    throw new Error('Could not read a diagram from this input');
  }

  const project = createEmptyProject();
  const pointsList = spec.points.length > 0 ? spec.points : [];
  const startRaw = pointsList[0];
  const endRaw = pointsList.length > 1 ? pointsList[pointsList.length - 1] : undefined;
  const intermediateRaw = pointsList.length > 2 ? pointsList.slice(1, -1) : [];

  const formatNodeId = (pt: SpecPoint | undefined): string => {
    if (!pt || !pt.id.trim()) return '-';
    const base = pt.id.trim();
    return pt.confidence < FIELD_CONFIDENCE_THRESHOLD && !base.startsWith('~') ? `~${base}` : base;
  };

  const startNode: LocationNode = {
    id: formatNodeId(startRaw),
    name: startRaw?.label?.trim() || formatNodeId(startRaw),
    type: startRaw?.kind || 'location_box_single',
  };
  const endNode: LocationNode = {
    id: formatNodeId(endRaw),
    name: endRaw?.label?.trim() || formatNodeId(endRaw),
    type: endRaw?.kind || 'location_box_single',
  };
  const intermediateNodes: LocationNode[] = intermediateRaw.map((pt) => {
    const id = formatNodeId(pt);
    return {
      id,
      name: pt.label?.trim() || id,
      type: pt.kind || 'location_box_single',
    };
  });

  // Use individual segment values; if none exist but total exists, create 1 segment; if no lengths exist, keep empty!
  const positiveSegs = spec.segments.filter((s) => s.length_m !== null && s.length_m > 0);
  const sourceSegs: SpecSegment[] =
    positiveSegs.length > 0
      ? positiveSegs
      : spec.total_distance_m !== null && spec.total_distance_m > 0
        ? [
            {
              id: 'seg-1',
              length_m: spec.total_distance_m,
              trenching_type: 'Normal Trenching',
              depth_m: 1.0,
              notes: null,
              confidence: spec.field_confidence.total_distance_m,
            },
          ]
        : [];

  const segments: RouteSegment[] = sourceSegs.map((s, idx) => {
    const method: LayingMethod = s.trenching_type || 'Normal Trenching';
    const isApprox = s.confidence < FIELD_CONFIDENCE_THRESHOLD;
    const remarks = [
      isApprox ? `~${s.length_m}m (unverified)` : '',
      s.notes || '',
    ]
      .filter(Boolean)
      .join(' • ');
    return {
      id: `seg-${idx + 1}`,
      length: s.length_m!,
      layingMethod: method,
      depth: s.depth_m !== null && s.depth_m >= 0 ? s.depth_m : defaultDepthForMethod(method),
      coverType: defaultCoverForMethod(method),
      remarks,
    };
  });

  const totalLen = Math.round(segments.reduce((acc, s) => acc + s.length, 0) * 100) / 100;

  // Keep only specified cable entries; never invent missing cable rows
  const cables: CableDetail[] = spec.cables
    .filter((c) => c.cable_type || c.count || c.core_count)
    .map((c, idx) => {
      const cableType = c.cable_type || 'Signalling';
      const count = c.count && c.count > 0 ? c.count : 0;
      const coreCount = c.core_count && c.core_count > 0 ? c.core_count : 0;
      return {
        id: `cab-${idx + 1}`,
        cableType,
        count,
        coreCount,
        conductorSize: c.conductor_size || '',
        isArmoured: true,
        cableTag: count > 0 && coreCount > 0 ? `${count}×${coreCount}C` : '-',
        function: `${cableType} Cable`,
      };
    });

  const placedSymbols: PlacedSymbol[] = [];
  let accum = 0;
  segments.forEach((seg, idx) => {
    const mid = accum + seg.length / 2;
    accum += seg.length;
    const xPos = 180 + Math.min(620, Math.round((mid / Math.max(1, totalLen)) * 620));
    if (seg.layingMethod === 'Road crossing') {
      placedSymbols.push({
        id: `sym_rd_${idx}`,
        symbolType: 'road_crossing',
        label: 'RD',
        x: xPos,
        y: 190,
        scale: 1,
        rotation: 0,
      });
    } else if (seg.layingMethod === 'Track crossing' || seg.layingMethod === 'Rail crossing') {
      placedSymbols.push({
        id: `sym_trk_${idx}`,
        symbolType: 'track_crossing',
        label: 'TRK',
        x: xPos,
        y: 190,
        scale: 1,
        rotation: 0,
      });
    }
  });

  const shortFrom = startNode.id.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase() || 'PT1';
  const shortTo = endNode.id.replace(/[^A-Z0-9]/gi, '').slice(0, 8).toUpperCase() || 'PT2';
  const year = new Date().getFullYear();

  const footerNote = validation.hasUnverifiedValues
    ? 'Contains approximate/unverified values'
    : 'Generated from user-confirmed data';

  project.id = `proj-${spec.source_type}-${Date.now()}`;
  project.name =
    totalLen > 0
      ? `${startNode.id} to ${endNode.id} (${totalLen}m)`
      : `${startNode.id} to ${endNode.id}`;
  project.startNode = startNode;
  project.endNode = endNode;
  project.intermediateNodes = intermediateNodes;
  project.segments = segments;
  project.cables = cables;
  project.placedSymbols = placedSymbols;
  project.metadata.railwayZone = spec.railway_zone || '';
  project.metadata.division = spec.division || '';
  project.metadata.stationSection = spec.station_section || '';
  project.metadata.workName =
    spec.work_name ||
    (totalLen > 0
      ? `CABLE ROUTE PLAN BETWEEN ${startNode.id} AND ${endNode.id} (${totalLen} m)`
      : `CABLE ROUTE PLAN BETWEEN ${startNode.id} AND ${endNode.id}`);
  project.metadata.drawingNumber = spec.metadata?.drawing_number || `${shortFrom}-${shortTo}/${year}/01`;
  project.metadata.date = spec.metadata?.date || project.metadata.date;
  project.metadata.preparedBy = spec.metadata?.drawn_by || spec.metadata?.cable_jointer || project.metadata.preparedBy;
  project.settings.customNotes = [footerNote, ...spec.labels_notes];
  project.sourceSpec = spec;

  return project;
}

/**
 * Parses engineering sum expressions such as:
 *   "14+45+30+196 = 285 mtrs"
 *   "150 + 160 + 40 = 350 m"
 *   "14+45+30+196 mts"
 */
export function parseEngineeringSum(raw: string): {
  components: number[];
  writtenTotal: number | null;
  computedSum: number;
  unit: string;
} | null {
  const cleaned = normalizeDevanagariDigits(raw).trim();
  const match = cleaned.match(
    /(\d+(?:\.\d+)?(?:\s*\+\s*\d+(?:\.\d+)?)+)(?:\s*=\s*(\d+(?:\.\d+)?))?\s*(km|kms|mtrs?|mts?|meters?|metres?|m|cm)?/i
  );
  if (!match) return null;
  const parts = match[1]
    .split('+')
    .map((p) => parseFloat(p.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (parts.length < 2) return null;
  const unitRaw = (match[3] || 'm').toLowerCase();
  const factor = unitRaw.startsWith('km') ? 1000 : unitRaw === 'cm' ? 0.01 : 1;
  const components = parts.map((n) => Math.round(n * factor * 100) / 100);
  const computedSum = Math.round(components.reduce((a, b) => a + b, 0) * 100) / 100;
  const writtenTotal = match[2] ? Math.round(parseFloat(match[2]) * factor * 100) / 100 : null;
  return { components, writtenTotal, computedSum, unit: unitRaw };
}

/**
 * Parses handwritten summary / quantities block lines such as:
 *   "Trench = 350 mtrs"
 *   "Cable = 285 m"
 *   "TL: 150+160+40 = 350 m"
 *   "6 Quad Cable = 210 m"
 */
export function parseSummaryBlock(summaryText: string): SpecSummaryEntry[] {
  if (!summaryText || !summaryText.trim()) return [];
  const lines = summaryText
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter(Boolean);

  const entries: SpecSummaryEntry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const sumParsed = parseEngineeringSum(rawLine);
    const singleMatch = rawLine.match(
      /^([A-Za-z0-9\s./-]+?)\s*[:=\-]\s*(\d+(?:\.\d+)?)\s*(km|kms|mtrs?|mts?|meters?|metres?|m|cm)?\b/i
    );

    if (!sumParsed && !singleMatch) continue;

    const labelPart = (singleMatch ? singleMatch[1] : rawLine.split(/[:=]/)[0] || 'Summary').trim();
    const low = labelPart.toLowerCase();
    let normalizedType: SpecSummaryEntry['normalized_type'] = 'other';
    const maybeMethod = normalizeLayingMethod(labelPart);
    if (low === 'trench' || low === 'total' || low.startsWith('total ') || low === 'total trench') {
      normalizedType = 'trench';
    } else if (maybeMethod) {
      normalizedType = maybeMethod;
    } else if (low.includes('cable') || low.includes('quad') || low.includes('ofc')) {
      normalizedType = 'cable';
    } else if (low.includes('trench') || low.includes('total')) {
      normalizedType = 'trench';
    }

    const totalM = sumParsed
      ? sumParsed.writtenTotal ?? sumParsed.computedSum
      : singleMatch
        ? Math.round(
            parseFloat(singleMatch[2]) *
              ((singleMatch[3] || '').toLowerCase().startsWith('km')
                ? 1000
                : (singleMatch[3] || '').toLowerCase() === 'cm'
                  ? 0.01
                  : 1) *
              100
          ) / 100
        : null;

    entries.push({
      id: `sum-${i + 1}`,
      label: labelPart,
      normalized_type: normalizedType,
      components_m: sumParsed ? sumParsed.components : totalM !== null ? [totalM] : [],
      total_m: totalM,
      raw_line: rawLine,
      confidence: 0.85,
    });
  }
  return entries;
}

/**
 * Merges the three extraction sources:
 *  (a) CV graph structure (nodes, connections, landmarks)
 *  (b) OCR / typed text labels near elements
 *  (c) Handwritten summary / notes block
 * Never invents missing values; highlights mismatches as non-blocking warnings.
 */
export function mergeSketchSources(
  cvSpec: DiagramSpec,
  labelsText: string = '',
  summaryText: string = ''
): DiagramSpec {
  const merged: DiagramSpec = {
    ...cvSpec,
    points: cvSpec.points.map((p) => ({ ...p })),
    connections: cvSpec.connections.map((c) => ({ ...c })),
    segments: cvSpec.segments.map((s) => ({ ...s })),
    cables: cvSpec.cables.map((c) => ({ ...c })),
    labels_notes: [...cvSpec.labels_notes],
    summary_entries: [...(cvSpec.summary_entries || [])],
  };

  if (labelsText.trim()) {
    const textSpec = extractSpecFromTextDeterministic(labelsText, 'typed');
    if (merged.points.every((p) => !p.id.trim()) && textSpec.points.length > 0) {
      merged.points = textSpec.points.map((p, idx) => ({
        ...p,
        evidence: cvSpec.points[idx]?.evidence,
      }));
    }
    if (textSpec.segments.length > 0) {
      merged.segments = textSpec.segments;
    }
    if (textSpec.cables.length > 0) {
      merged.cables = textSpec.cables;
    }
    if (textSpec.total_distance_m !== null) {
      merged.total_distance_m = textSpec.total_distance_m;
    }
    if (textSpec.railway_zone) merged.railway_zone = textSpec.railway_zone;
  }

  if (summaryText.trim()) {
    const summaryEntries = parseSummaryBlock(summaryText);
    if (summaryEntries.length > 0) {
      merged.summary_entries = summaryEntries;
      merged.labels_notes.push(
        ...summaryEntries.map((e) => `${e.label}: ${e.total_m ?? '?'} m`)
      );
      if (merged.total_distance_m === null) {
        const trenchEntry = summaryEntries.find((e) => e.normalized_type === 'trench');
        if (trenchEntry && trenchEntry.total_m !== null) {
          merged.total_distance_m = trenchEntry.total_m;
        }
      }
    }
  }

  return merged;
}
