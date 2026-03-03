import { execSync } from 'node:child_process'
import { observe, detectTimeOfDay } from '@humebio/collector-sdk'
import type { Observation } from '@humebio/collector-sdk'
import type { AppCategory, AppSample, AppUsageMetrics, FocusStyle } from './system-types.js'

/** Map app name → privacy-safe category */
const APP_CATEGORY_MAP: Record<string, AppCategory> = {
  // Browsers
  'Google Chrome': 'browser',
  'Safari': 'browser',
  'Firefox': 'browser',
  'Arc': 'browser',
  'Brave Browser': 'browser',
  'Microsoft Edge': 'browser',
  'Opera': 'browser',
  // Editors
  'Code': 'editor',
  'Visual Studio Code': 'editor',
  'Cursor': 'editor',
  'Xcode': 'editor',
  'Sublime Text': 'editor',
  'TextEdit': 'editor',
  'IntelliJ IDEA': 'editor',
  'WebStorm': 'editor',
  'PyCharm': 'editor',
  'Neovim': 'editor',
  'Vim': 'editor',
  // Terminals
  'Terminal': 'terminal',
  'iTerm2': 'terminal',
  'Warp': 'terminal',
  'Alacritty': 'terminal',
  'kitty': 'terminal',
  // Chat
  'Slack': 'chat',
  'Discord': 'chat',
  'Telegram': 'chat',
  'WhatsApp': 'chat',
  'Messages': 'chat',
  'Microsoft Teams': 'chat',
  'Zoom': 'chat',
  // Media
  'Spotify': 'media',
  'Music': 'media',
  'QuickTime Player': 'media',
  'VLC': 'media',
  'YouTube': 'media',
  // Productivity
  'Notion': 'productivity',
  'Obsidian': 'productivity',
  'Notes': 'productivity',
  'Reminders': 'productivity',
  'Calendar': 'productivity',
  'Mail': 'productivity',
  'Microsoft Outlook': 'productivity',
  'Numbers': 'productivity',
  'Pages': 'productivity',
  'Keynote': 'productivity',
  'Microsoft Word': 'productivity',
  'Microsoft Excel': 'productivity',
  'Microsoft PowerPoint': 'productivity',
  // Design
  'Figma': 'design',
  'Sketch': 'design',
  'Adobe Photoshop': 'design',
  'Adobe Illustrator': 'design',
  'Preview': 'design',
}

export class AppUsageObserver {
  private samples: AppSample[] = []

  /** Get frontmost app name via osascript */
  getFrontmostApp(): string | null {
    try {
      const result = execSync(
        'osascript -e \'tell application "System Events" to get name of first application process whose frontmost is true\'',
        { stdio: 'pipe', encoding: 'utf-8', timeout: 5000 }
      )
      return result.trim() || null
    } catch {
      return null
    }
  }

  /** Classify app name into privacy-safe category */
  classifyApp(appName: string): AppCategory {
    return APP_CATEGORY_MAP[appName] ?? 'other'
  }

  /** Take a single sample of the frontmost app */
  takeSample(): AppSample | null {
    const appName = this.getFrontmostApp()
    if (!appName) return null

    const now = new Date()
    const sample: AppSample = {
      category: this.classifyApp(appName),
      hour: now.getHours(),
      timestamp: now.toISOString(),
    }

    this.samples.push(sample)
    return sample
  }

  /** Compute metrics from collected samples */
  computeMetrics(samples?: AppSample[]): AppUsageMetrics | null {
    const data = samples ?? this.samples
    if (data.length === 0) return null

    const catDist = {} as Record<AppCategory, number>
    const hourDist: Record<number, number> = {}
    let switchCount = 0

    for (let i = 0; i < data.length; i++) {
      const s = data[i]
      catDist[s.category] = (catDist[s.category] ?? 0) + 1
      hourDist[s.hour] = (hourDist[s.hour] ?? 0) + 1

      if (i > 0 && data[i - 1].category !== s.category) {
        switchCount++
      }
    }

    // Top category
    let topCategory: AppCategory = 'other'
    let topCount = 0
    for (const [cat, count] of Object.entries(catDist)) {
      if (count > topCount) {
        topCategory = cat as AppCategory
        topCount = count
      }
    }

    // Peak hour
    let peakHour = 0
    let peakCount = 0
    for (const [h, count] of Object.entries(hourDist)) {
      if (count > peakCount) {
        peakHour = Number(h)
        peakCount = count
      }
    }

    // Focus style: switches per sample ratio
    const switchRatio = data.length > 1 ? switchCount / (data.length - 1) : 0
    let focusStyle: FocusStyle
    if (switchRatio < 0.3) {
      focusStyle = 'deep_focus'
    } else if (switchRatio < 0.6) {
      focusStyle = 'moderate'
    } else {
      focusStyle = 'multitasking'
    }

    return {
      categoryDistribution: catDist,
      topCategory,
      switchCount,
      focusStyle,
      peakHour,
    }
  }

  /** Produce privacy-safe observations */
  collect(): Observation[] {
    const metrics = this.computeMetrics()
    if (!metrics) return []

    const now = new Date()
    const time = detectTimeOfDay(now)
    const observations: Observation[] = []

    // 1. Focus style
    observations.push(
      observe()
        .timestamp(now)
        .category('productivity')
        .time(time)
        .activity('app usage')
        .action('habit', `${metrics.focusStyle} focus`, {
          switchCount: metrics.switchCount,
          focusStyle: metrics.focusStyle,
        })
        .outcome('focus_pattern', `${metrics.focusStyle}, ${metrics.switchCount} switches`)
        .build()
    )

    // 2. Tool category preference
    observations.push(
      observe()
        .timestamp(now)
        .category('tools')
        .time(time)
        .activity('app usage')
        .action('tool', `primary tool: ${metrics.topCategory}`, {
          topCategory: metrics.topCategory,
          distribution: metrics.categoryDistribution,
        })
        .outcome('tool_preference', `most used: ${metrics.topCategory}`)
        .build()
    )

    // 3. Peak activity hour
    observations.push(
      observe()
        .timestamp(now)
        .category('productivity')
        .time(detectTimeOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate(), metrics.peakHour)))
        .activity('app usage')
        .action('habit', 'peak activity hour', { peakHour: metrics.peakHour })
        .outcome('time_preference', `most active at ${metrics.peakHour}:00`)
        .build()
    )

    return observations
  }

  /** Reset collected samples */
  reset(): void {
    this.samples = []
  }
}
