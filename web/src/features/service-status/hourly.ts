/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import type { SuccessRatePoint } from '@/features/performance-metrics/types'

export const STATUS_TIME_ZONE = 'Europe/Moscow'
export const STATUS_WINDOW_HOURS = 24
const HOUR_SECONDS = 3600
const statusHourFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: STATUS_TIME_ZONE,
  hour: 'numeric',
  hourCycle: 'h23',
})

export function getStatusPhase(now: number): 'night' | 'dawn' | 'day' | 'dusk' {
  const hour = Number(statusHourFormat.format(now))
  if (hour < 6 || hour >= 20) return 'night'
  if (hour < 8) return 'dawn'
  if (hour < 18) return 'day'
  return 'dusk'
}

export function getStatusHours(windowEnd: number): number[] {
  const last = Math.floor(windowEnd / HOUR_SECONDS) * HOUR_SECONDS
  return Array.from(
    { length: STATUS_WINDOW_HOURS },
    (_, index) => last - (STATUS_WINDOW_HOURS - 1 - index) * HOUR_SECONDS
  )
}

export function alignHourlyRates(
  hours: readonly number[],
  series: readonly SuccessRatePoint[] = []
): (number | null)[] {
  // The backend already aggregates requests into hourly UTC buckets.
  const rates = new Map<number, number>()
  for (const point of series) {
    const rate = point.success_rate
    if (Number.isFinite(rate) && rate >= 0 && rate <= 100) {
      rates.set(point.ts, rate)
    }
  }
  return hours.map((hour) => rates.get(hour) ?? null)
}
