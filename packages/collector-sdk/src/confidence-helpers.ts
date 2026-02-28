/**
 * Compute confidence from observation count.
 * Mirrors PatternMiner's formula: log1p(ratio * (e - 1)), capped at 1.0
 *
 * @param observations - Number of times observed
 * @param maxObservations - Observation count at which confidence reaches 1.0 (default: 20)
 */
export function computeConfidence(observations: number, maxObservations = 20): number {
  const ratio = Math.min(observations / maxObservations, 1)
  return Math.min(Math.log1p(ratio * (Math.E - 1)), 1)
}
