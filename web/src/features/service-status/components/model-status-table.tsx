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
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateLevel,
  type SuccessRateLevel,
} from '@/features/performance-metrics/lib/format'
import type { PerfModelSummary } from '@/features/performance-metrics/types'
import type { PricingModel } from '@/features/pricing/types'
import { toIntlLocale } from '@/i18n/languages'

import { STATUS_TIME_ZONE } from '../hourly'
import { HourlyTimeline } from './hourly-timeline'

type ModelStatusTableProps = {
  models: PricingModel[]
  metricsByModel: Map<string, PerfModelSummary>
  hours: readonly number[]
  hasSnapshot: boolean
  metricsUnavailable: boolean
  loading: boolean
}

export function ModelStatusTable(props: ModelStatusTableProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone: STATUS_TIME_ZONE,
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }),
    [locale]
  )
  const models = useMemo(
    () =>
      [...props.models].sort((a, b) => {
        const observedA = Number(props.metricsByModel.has(a.model_name))
        const observedB = Number(props.metricsByModel.has(b.model_name))
        return observedB - observedA || a.model_name.localeCompare(b.model_name)
      }),
    [props.models, props.metricsByModel]
  )
  let idleLabel = t('No data')
  if (props.hasSnapshot) idleLabel = t('No recent traffic')
  else if (props.metricsUnavailable) idleLabel = t('Metrics unavailable')

  return (
    <section className='vl-status-models'>
      <div className='vl-status-toolbar'>
        <h2 className='text-sm font-semibold'>{t('Recent intervals')}</h2>
        <div className='vl-status-legend'>
          <span className='inline-flex items-center gap-1.5'>
            <i
              aria-hidden='true'
              className='size-2 rounded-sm'
              data-level='excellent'
            />
            ≥90%
          </span>
          <span className='inline-flex items-center gap-1.5'>
            <i
              aria-hidden='true'
              className='size-2 rounded-sm'
              data-level='warning'
            />
            {t('Limited')}
          </span>
          <span className='inline-flex items-center gap-1.5'>
            <i
              aria-hidden='true'
              className='size-2 rounded-sm'
              data-level='critical'
            />
            &lt;70%
          </span>
          <span className='inline-flex items-center gap-1.5'>
            <i
              aria-hidden='true'
              className='size-2 rounded-sm'
              data-level='unknown'
            />
            {t('No recent traffic')}
          </span>
        </div>
        <span className='vl-status-zone'>24 × 1h · UTC+3</span>
      </div>
      <div
        className='vl-status-model-grid vl-status-columns vl-status-label'
        aria-hidden='true'
      >
        <span>{t('Model')}</span>
        <span>{t('Success')}</span>
        <span>{t('Latency')}</span>
        <span>{t('Speed')}</span>
        <span>{t('Last 24 hours')}</span>
      </div>
      {props.loading ? (
        <StatusRowsSkeleton />
      ) : (
        models.map((model) => (
          <ModelStatusRow
            key={model.model_name}
            model={model}
            metric={props.metricsByModel.get(model.model_name)}
            hours={props.hours}
            dateFormat={dateFormat}
            idleLabel={idleLabel}
          />
        ))
      )}
    </section>
  )
}

function ModelStatusRow(props: {
  model: PricingModel
  metric: PerfModelSummary | undefined
  hours: readonly number[]
  dateFormat: Intl.DateTimeFormat
  idleLabel: string
}) {
  const { t } = useTranslation()
  const level = props.metric
    ? getSuccessRateLevel(props.metric.success_rate)
    : 'unknown'
  return (
    <div className='vl-status-model-row vl-status-model-grid'>
      <div className='flex min-w-0 items-center gap-2.5'>
        <span className='vl-status-dot' data-level={level} aria-hidden='true' />
        <div className='min-w-0'>
          <div className='vl-status-model-name' title={props.model.model_name}>
            {props.model.model_name}
          </div>
          <div className='vl-status-vendor truncate'>
            {props.model.vendor_name ?? t('Configured')}
          </div>
        </div>
      </div>
      {props.metric ? (
        <>
          <ModelMetric
            label={t('Success')}
            value={formatUptimePct(props.metric.success_rate)}
            level={level}
          />
          <ModelMetric
            label={t('Latency')}
            value={formatLatency(props.metric.avg_latency_ms)}
          />
          <ModelMetric
            label={t('Speed')}
            value={formatThroughput(props.metric.avg_tps)}
          />
        </>
      ) : (
        <div className='vl-status-idle col-span-3'>{props.idleLabel}</div>
      )}
      <HourlyTimeline
        model={props.model.model_name}
        hours={props.hours}
        series={props.metric?.recent_success_series}
        dateFormat={props.dateFormat}
        idleLabel={props.idleLabel}
      />
    </div>
  )
}

function ModelMetric(props: {
  label: string
  value: string
  level?: SuccessRateLevel
}) {
  return (
    <div className='vl-status-metric'>
      <span className='vl-status-label lg:sr-only'>{props.label}</span>
      <span data-level={props.level}>{props.value}</span>
    </div>
  )
}

function StatusRowsSkeleton() {
  return (
    <div className='flex flex-col gap-0'>
      {['first', 'second', 'third'].map((key) => (
        <div key={key} className='vl-status-model-row vl-status-model-grid'>
          <Skeleton className='h-8 w-44 max-w-full' />
          <Skeleton className='h-5 w-16 max-w-full' />
          <Skeleton className='h-5 w-20 max-w-full' />
          <Skeleton className='h-5 w-20 max-w-full' />
          <Skeleton className='vl-status-hourly h-6 w-full' />
        </div>
      ))}
    </div>
  )
}
