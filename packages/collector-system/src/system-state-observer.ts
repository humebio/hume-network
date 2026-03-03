import { execSync } from 'node:child_process'
import { observe, detectTimeOfDay } from '@humebio/collector-sdk'
import type { Observation } from '@humebio/collector-sdk'
import type { PowerSource, SystemStateSnapshot, SystemStateMetrics, WorkingMode } from './system-types.js'

export class SystemStateObserver {
  private snapshots: SystemStateSnapshot[] = []

  /** Take a snapshot of current system state */
  takeSnapshot(): SystemStateSnapshot | null {
    try {
      const battery = this.parseBattery(this.runCommand('pmset -g batt'))
      const uptimeHours = this.parseUptime(this.runCommand('uptime'))
      const memoryPressure = this.parseMemoryPressure(this.runCommand('memory_pressure -S'))

      const snapshot: SystemStateSnapshot = {
        batteryPercent: battery.percent,
        powerSource: battery.source,
        uptimeHours,
        memoryPressure,
        timestamp: new Date().toISOString(),
      }

      this.snapshots.push(snapshot)
      return snapshot
    } catch {
      return null
    }
  }

  /** Run a shell command and return stdout */
  runCommand(cmd: string): string {
    try {
      return execSync(cmd, { stdio: 'pipe', encoding: 'utf-8', timeout: 5000 })
    } catch {
      return ''
    }
  }

  /** Parse `pmset -g batt` output */
  parseBattery(raw: string): { percent: number; source: PowerSource } {
    let source: PowerSource = 'unknown'
    let percent = 100

    if (raw.includes('AC Power')) {
      source = 'ac'
    } else if (raw.includes('Battery Power')) {
      source = 'battery'
    }

    const percentMatch = raw.match(/(\d+)%/)
    if (percentMatch) {
      percent = parseInt(percentMatch[1], 10)
    }

    return { percent, source }
  }

  /** Parse `uptime` output → hours */
  parseUptime(raw: string): number {
    // Format: "10:30  up 2 days,  3:45, 2 users, ..."
    // or: "10:30  up  3:45, 2 users, ..."
    // or: "10:30  up 45 mins, ..."

    let totalHours = 0

    const daysMatch = raw.match(/up\s+(\d+)\s+days?/)
    if (daysMatch) {
      totalHours += parseInt(daysMatch[1], 10) * 24
    }

    const hoursMinMatch = raw.match(/(\d+):(\d+),/)
    if (hoursMinMatch) {
      totalHours += parseInt(hoursMinMatch[1], 10)
      totalHours += parseInt(hoursMinMatch[2], 10) / 60
    }

    const minsMatch = raw.match(/up\s+(\d+)\s+mins?/)
    if (minsMatch) {
      totalHours += parseInt(minsMatch[1], 10) / 60
    }

    return Math.round(totalHours * 10) / 10
  }

  /** Parse `memory_pressure -S` output */
  parseMemoryPressure(raw: string): 'normal' | 'warn' | 'critical' {
    const lower = raw.toLowerCase()

    if (lower.includes('critical')) return 'critical'
    if (lower.includes('warn')) return 'warn'
    return 'normal'
  }

  /** Compute metrics from collected snapshots */
  computeMetrics(snapshots?: SystemStateSnapshot[]): SystemStateMetrics | null {
    const data = snapshots ?? this.snapshots
    if (data.length === 0) return null

    let totalBattery = 0
    let totalUptime = 0
    let batteryCount = 0

    for (const s of data) {
      totalBattery += s.batteryPercent
      totalUptime += s.uptimeHours
      if (s.powerSource === 'battery') batteryCount++
    }

    const batteryRatio = batteryCount / data.length
    let workingMode: WorkingMode
    if (batteryRatio > 0.7) {
      workingMode = 'mobile'
    } else if (batteryRatio < 0.3) {
      workingMode = 'desk'
    } else {
      workingMode = 'mixed'
    }

    return {
      batteryRatio: Math.round(batteryRatio * 100) / 100,
      avgBatteryPercent: Math.round(totalBattery / data.length),
      avgUptimeHours: Math.round((totalUptime / data.length) * 10) / 10,
      workingMode,
    }
  }

  /** Produce privacy-safe observations */
  collect(): Observation[] {
    const metrics = this.computeMetrics()
    if (!metrics) return []

    const now = new Date()
    const time = detectTimeOfDay(now)
    const observations: Observation[] = []

    // 1. Working conditions
    observations.push(
      observe()
        .timestamp(now)
        .category('productivity')
        .time(time)
        .activity('system state')
        .action('habit', `${metrics.workingMode} working`, {
          workingMode: metrics.workingMode,
          batteryRatio: metrics.batteryRatio,
          avgBatteryPercent: metrics.avgBatteryPercent,
        })
        .outcome('working_conditions', `${metrics.workingMode}, avg battery ${metrics.avgBatteryPercent}%`)
        .build()
    )

    // 2. Session length pattern
    observations.push(
      observe()
        .timestamp(now)
        .category('productivity')
        .time(time)
        .activity('system state')
        .action('habit', 'session length pattern', {
          avgUptimeHours: metrics.avgUptimeHours,
        })
        .outcome('session_length', `avg uptime ${metrics.avgUptimeHours}h`)
        .build()
    )

    return observations
  }

  /** Reset collected snapshots */
  reset(): void {
    this.snapshots = []
  }
}
