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
import { useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import {
  formatUptimePct,
  getSuccessRateLevel,
} from '@/features/performance-metrics/lib/format'
import type { SuccessRatePoint } from '@/features/performance-metrics/types'

import { alignHourlyRates } from '../hourly'

type TimelineProps = {
  model: string
  hours: readonly number[]
  series?: SuccessRatePoint[]
  dateFormat: Intl.DateTimeFormat
  idleLabel: string
}

export function HourlyTimeline(props: TimelineProps) {
  const { t } = useTranslation()
  const cells = useRef<HTMLDivElement>(null)
  const last = props.hours.length - 1
  const [selectedHour, setSelectedHour] = useState<number | null>(null)
  const [hovered, setHovered] = useState<number | null>(null)
  const selectedIndex =
    selectedHour === null ? -1 : props.hours.indexOf(selectedHour)
  const active = selectedIndex < 0 ? last : selectedIndex
  const rates = alignHourlyRates(props.hours, props.series)

  const detail = (index: number) => {
    const start = props.hours[index] * 1000
    const rate = rates[index]
    const measurement = rate === null ? props.idleLabel : formatUptimePct(rate)
    return `${props.dateFormat.format(start)} · ${measurement}`
  }

  const navigate = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let target: number
    switch (event.key) {
      case 'ArrowLeft':
        target = Math.max(0, index - 1)
        break
      case 'ArrowRight':
        target = Math.min(last, index + 1)
        break
      case 'Home':
        target = 0
        break
      case 'End':
        target = last
        break
      default:
        return
    }
    event.preventDefault()
    setHovered(null)
    cells.current?.querySelectorAll('button')[target]?.focus()
  }

  return (
    <div
      role='group'
      aria-label={`${t('Recent success rates')} · ${props.model} · UTC+3`}
      className='vl-status-hourly min-w-0'
      onPointerLeave={() => setHovered(null)}
    >
      <div className='vl-status-hour-grid' ref={cells}>
        {props.hours.map((hour, index) => {
          const rate = rates[index]
          return (
            <button
              key={hour}
              type='button'
              aria-current={index === last ? 'time' : undefined}
              aria-label={detail(index)}
              data-hour={hour}
              data-observed={rate !== null}
              data-level={rate === null ? 'unknown' : getSuccessRateLevel(rate)}
              tabIndex={index === active ? 0 : -1}
              className='vl-status-hour-cell'
              onPointerEnter={() => setHovered(index)}
              onFocus={() => setSelectedHour(hour)}
              onClick={() => setSelectedHour(hour)}
              onKeyDown={(event) => navigate(event, index)}
            />
          )
        })}
      </div>
      <div
        className='vl-status-hour-detail'
        aria-hidden='true'
        data-visible={hovered !== null || selectedIndex >= 0}
      >
        <span>{detail(hovered ?? active)}</span>
      </div>
    </div>
  )
}
