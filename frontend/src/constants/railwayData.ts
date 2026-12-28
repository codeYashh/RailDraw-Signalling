import type { DrawingProject, LayingMethod } from '../types/drawing';

export const RAILWAY_ZONES = [
  'Northern Railway (NR)',
  'Western Railway (WR)',
  'Central Railway (CR)',
  'Eastern Railway (ER)',
  'Southern Railway (SR)',
  'South Central Railway (SCR)',
  'South Eastern Railway (SER)',
  'East Central Railway (ECR)',
  'East Coast Railway (ECoR)',
  'North Central Railway (NCR)',
  'North Eastern Railway (NER)',
  'Northeast Frontier Railway (NFR)',
  'North Western Railway (NWR)',
  'South East Central Railway (SECR)',
  'South Western Railway (SWR)',
  'West Central Railway (WCR)',
  'Metro Railway Kolkata',
  'RDSO Lucknow',
  'DFCCIL',
];

export const ZONE_DIVISIONS: Record<string, string[]> = {
  'Northern Railway (NR)': ['Delhi', 'Ambala', 'Firozpur', 'Lucknow (NR)', 'Moradabad'],
  'Western Railway (WR)': ['Mumbai Central', 'Vadodara', 'Ahmedabad', 'Ratlam', 'Rajkot', 'Bhavnagar'],
  'Central Railway (CR)': ['Mumbai CSMT', 'Bhusawal', 'Nagpur (CR)', 'Pune', 'Solapur'],
  'Eastern Railway (ER)': ['Howrah', 'Sealdah', 'Asansol', 'Malda'],
  'Southern Railway (SR)': ['Chennai', 'Tiruchchirappalli', 'Madurai', 'Palakkad', 'Salem', 'Thiruvananthapuram'],
  'South Central Railway (SCR)': ['Secunderabad', 'Hyderabad', 'Vijayawada', 'Guntakal', 'Guntur', 'Nanded'],
  'South Eastern Railway (SER)': ['Adra', 'Chakradharpur', 'Kharagpur', 'Ranchi'],
  'East Central Railway (ECR)': ['Danapur', 'Dhanbad', 'Pt. Deen Dayal Upadhyaya', 'Samastipur', 'Sonpur'],
  'East Coast Railway (ECoR)': ['Khurda Road', 'Sambalpur', 'Waltair'],
  'North Central Railway (NCR)': ['Prayagraj', 'Agra', 'Jhansi'],
  'North Eastern Railway (NER)': ['Izzatnagar', 'Lucknow (NER)', 'Varanasi'],
  'Northeast Frontier Railway (NFR)': ['Katihar', 'Alipurduar', 'Rangiya', 'Lumding', 'Tinsukia'],
  'North Western Railway (NWR)': ['Jaipur', 'Ajmer', 'Bikaner', 'Jodhpur'],
  'South East Central Railway (SECR)': ['Bilaspur', 'Raipur', 'Nagpur (SECR)'],
  'South Western Railway (SWR)': ['Hubballi', 'Bengaluru', 'Mysuru'],
  'West Central Railway (WCR)': ['Jabalpur', 'Bhopal', 'Kota'],
  'Metro Railway Kolkata': ['Kolkata Metro'],
  'RDSO Lucknow': ['Signal Directorate', 'Telecom Directorate'],
  'DFCCIL': ['WDFC', 'EDFC'],
};

export const S_AND_T_DESIGNATIONS = [
  'JE (Signal) / Drg',
  'JE (Signal) / Section',
  'SSE (Signal) / Drg',
  'SSE (Signal) / In-charge',
  'SSE (Telecom)',
  'ASTE / ADSTE',
  'DSTE / DSTE (Works)',
  'Sr. DSTE',
  'Sr. DSTE (Co-ord)',
  'Dy. CSTE (Project)',
  'Dy. CSTE (Construction)',
  'CSTE (Project)',
  'PCSTE',
];

export const LAYING_METHODS: { id: LayingMethod; name: string; description: string; defaultDepth: number; pipeType: string }[] = [
  { id: 'Normal Trenching', name: 'Normal Trenching', description: 'Excavated soil trench with 50mm sand bedding & bricks/RCC slab cover', defaultDepth: 1.0, pipeType: 'None' },
  { id: 'Trenchless-HDD', name: 'Trenchless / HDD', description: 'Horizontal Directional Drilling under railway tracks or multi-lane roads', defaultDepth: 1.5, pipeType: 'HDPE / MS Casing' },
  { id: 'GI Pipe', name: 'GI Pipe Casing', description: 'Galvanized Iron pipe (Class B / C) for bridges, culverts and exposed runs', defaultDepth: 1.0, pipeType: '100mm/150mm GI Pipe' },
  { id: 'RCC Pipe', name: 'RCC Pipe (NP2/NP3)', description: 'Reinforced concrete pipe sleeve for heavy axle loading crossings', defaultDepth: 1.2, pipeType: '150mm/200mm RCC Pipe' },
  { id: 'HDPE Pipe', name: 'HDPE Pipe (Double Walled)', description: 'High Density Polyethylene corrugated pipe for telecom/OFC & signalling', defaultDepth: 1.0, pipeType: '110mm DWC HDPE' },
  { id: 'Track crossing', name: 'Track Crossing', description: 'Cables crossing running railway track under sleepers at 1.2m depth with pipe', defaultDepth: 1.2, pipeType: 'GI / RCC Pipe' },
  { id: 'Rail crossing', name: 'Rail Crossing', description: 'Crossing single or double rail line with protective casing', defaultDepth: 1.2, pipeType: 'GI Pipe' },
  { id: 'Road crossing', name: 'Road Crossing', description: 'Crossing asphalt or level crossing roadway with pipe casing', defaultDepth: 1.0, pipeType: 'GI / RCC Pipe' },
  { id: 'Culvert crossing', name: 'Culvert Crossing', description: 'Crossing over or along drainage culvert', defaultDepth: 1.0, pipeType: 'GI Pipe with brackets' },
  { id: 'Along Bridge', name: 'Along Bridge', description: 'Secured on perforated steel tray or trough along bridge girder/pier', defaultDepth: 0.0, pipeType: 'Cable Tray / Trough' },
  { id: 'Cable Trough', name: 'Precast Cable Trough', description: 'Surface concrete trough with removable concrete lid', defaultDepth: 0.3, pipeType: 'RCC Trough' },
  { id: 'Cable Tray', name: 'Perforated Cable Tray', description: 'Hot-dip galvanized perforated sheet tray with hold-downs', defaultDepth: 0.0, pipeType: 'GI Tray' },
];

export const CABLE_TYPES = ['Signalling', 'Power', 'Telecom', 'Optical Fibre', 'Axle Counter', 'Block'] as const;

export const CONDUCTOR_SIZES = [
  '1.5 sq mm',
  '2.5 sq mm',
  '4.0 sq mm',
  '6.0 sq mm',
  '10.0 sq mm',
  '16.0 sq mm',
  '25.0 sq mm',
  '50.0 sq mm',
  '24-Fibre OFC',
  'Quad Cable 0.9mm',
];

export const CORE_COUNTS = [2, 4, 6, 8, 12, 18, 20, 24, 30];

export const COVER_TYPES = [
  'Class II Bricks laid flat',
  'Class II Bricks laid on edge',
  'Precast RCC Slabs (300x150x50mm)',
  'Concrete Casing / Capping',
  'HDPE Casing Pipe',
  'GI Pipe Class B',
  'RCC Pipe NP-2',
  'Direct Earth Backfill with Marker Tape',
];

export function createEmptyProject(): DrawingProject {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();

  return {
    id: `proj-${Date.now()}`,
    name: '',
    metadata: {
      railwayZone: '',
      division: '',
      stationSection: '',
      workName: '',
      drawingNumber: '',
      revision: 'R0',
      scale: 'N.T.S.',
      date: `${dd}-${mm}-${yyyy}`,
      preparedBy: '',
      preparedByDesig: '',
      checkedBy: '',
      checkedByDesig: '',
      approvedBy: '',
      approvedByDesig: '',
      sheetNo: '01',
      totalSheets: '01',
      isBilingual: false,
    },
    startNode: {
      id: '',
      name: '',
      type: 'location_box_single',
    },
    endNode: {
      id: '',
      name: '',
      type: 'location_box_single',
    },
    intermediateNodes: [],
    segments: [],
    cables: [],
    placedSymbols: [],
    settings: {
      paperSize: 'A3',
      orientation: 'landscape',
      drawingVariant: 'standard',
      showGrid: false,
      showNorthArrow: true,
      showScaleBar: true,
      showLegend: true,
      showNotes: true,
      showCallout: true,
      calloutPosition: { x: 520, y: 390, sourceIndex: 0 },
      customNotes: [],
      customNotesHindi: [],
    },
    revisionHistory: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

