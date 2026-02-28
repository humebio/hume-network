// Types
export type {
  Observation,
  ObservationSink,
  PatternCategory,
  TimeOfDay,
  ActionType,
  CollectorMetadata,
  CollectorConfig,
  ICollector,
} from './collector-types.js'
export { DEFAULT_COLLECTOR_CONFIG } from './collector-types.js'

// Base class
export { BaseCollector } from './base-collector.js'
export type { CollectorEvents } from './base-collector.js'

// Builders & helpers
export { ObservationBuilder, observe } from './observation-builder.js'
export { computeConfidence } from './confidence-helpers.js'
export { detectTimeOfDay } from './time-helpers.js'
