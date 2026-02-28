import type {
  Observation,
  PatternCategory,
  TimeOfDay,
  ActionType,
} from './collector-types.js'
import { detectTimeOfDay } from './time-helpers.js'

/**
 * Fluent builder for creating Observations.
 *
 * Usage:
 * ```ts
 * const obs = observe()
 *   .category('developer')
 *   .time('morning')
 *   .activity('coding')
 *   .action('workflow', 'split screen layout')
 *   .outcome('focus', '+20min deep work')
 *   .build()
 * ```
 */
export class ObservationBuilder {
  private _timestamp: string = new Date().toISOString()
  private _category?: PatternCategory
  private _time?: TimeOfDay
  private _activity?: string
  private _state?: string
  private _actionType?: ActionType
  private _actionDescription?: string
  private _actionParams?: Record<string, unknown>
  private _metric?: string
  private _change?: string

  timestamp(ts: string | Date): this {
    this._timestamp = ts instanceof Date ? ts.toISOString() : ts
    return this
  }

  category(cat: PatternCategory): this {
    this._category = cat
    return this
  }

  time(t: TimeOfDay): this {
    this._time = t
    return this
  }

  /** Auto-detect time from a Date (or current time if not set) */
  autoTime(date?: Date): this {
    this._time = detectTimeOfDay(date ?? new Date())
    return this
  }

  activity(act: string): this {
    this._activity = act
    return this
  }

  state(s: string): this {
    this._state = s
    return this
  }

  action(type: ActionType, description: string, params?: Record<string, unknown>): this {
    this._actionType = type
    this._actionDescription = description
    this._actionParams = params
    return this
  }

  outcome(metric: string, change: string): this {
    this._metric = metric
    this._change = change
    return this
  }

  build(): Observation {
    if (!this._category) throw new Error('ObservationBuilder: category is required')
    if (!this._activity) throw new Error('ObservationBuilder: activity is required')
    if (!this._actionType || !this._actionDescription) {
      throw new Error('ObservationBuilder: action (type + description) is required')
    }
    if (!this._metric || !this._change) {
      throw new Error('ObservationBuilder: outcome (metric + change) is required')
    }

    return {
      timestamp: this._timestamp,
      category: this._category,
      context: {
        time: this._time ?? detectTimeOfDay(new Date(this._timestamp)),
        activity: this._activity,
        ...(this._state && { state: this._state }),
      },
      action: {
        type: this._actionType,
        description: this._actionDescription,
        ...(this._actionParams && { params: this._actionParams }),
      },
      outcome: {
        metric: this._metric,
        change: this._change,
      },
    }
  }
}

/** Shorthand factory */
export function observe(): ObservationBuilder {
  return new ObservationBuilder()
}
