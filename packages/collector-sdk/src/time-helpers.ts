import type { TimeOfDay } from './collector-types.js'

/**
 * Detect time of day from a Date object.
 *
 * - morning:   06:00 – 11:59
 * - afternoon: 12:00 – 17:59
 * - evening:   18:00 – 22:59
 * - night:     23:00 – 05:59
 */
export function detectTimeOfDay(date: Date): TimeOfDay {
  const hour = date.getHours()

  if (hour >= 6 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'afternoon'
  if (hour >= 18 && hour < 23) return 'evening'
  return 'night'
}
