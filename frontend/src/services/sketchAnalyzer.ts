/**
 * Fully on-device offline sketch analysis & unified pipeline exports.
 * Zero backend, zero cloud API, zero API key required.
 */
export {
  precheckSketchPixels,
  extractSketchGraphPixels,
  analyzeSketchOnDevice,
} from './onDeviceSketchCv';
export {
  extractSpecFromText,
  extractSpecFromTextDeterministic,
  createGuidedSpec,
  createHelpExampleSpec,
  validateDiagramSpec,
  buildProjectFromSpec,
} from './diagramPipeline';
