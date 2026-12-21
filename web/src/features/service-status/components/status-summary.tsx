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
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateLevel,
  type SuccessRateLevel,
} from '@/features/performance-metrics/lib/format'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

type StatusSummaryProps = {
  gatewayReady: boolean
  gatewayLoading: boolean
  metricsLoading: boolean
  catalogLoading: boolean
  metricModelCount: number
  catalogModelCount: number
  averageSuccess: number
  averageLatency: number
  averageTps: number
}

export function StatusSummary(props: StatusSummaryProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const measured = formatNumber(props.metricModelCount, locale)
  const configured = formatNumber(props.catalogModelCount, locale)
  return (
    <section className='vl-status-summary'>
      <SummaryMetric
        label={t('API gateway')}
        value={props.gatewayReady ? t('Operational') : t('Unavailable')}
        loading={props.gatewayLoading}
        level={props.gatewayReady ? 'excellent' : 'critical'}
      />
      <SummaryMetric
        label={t('Models with metrics')}
        value={`${measured} / ${configured}`}
        loading={props.catalogLoading || props.metricsLoading}
      />
      <SummaryMetric
        label={t('Success rate')}
        value={formatUptimePct(props.averageSuccess)}
        loading={props.metricsLoading}
        level={getSuccessRateLevel(props.averageSuccess)}
      />
      <SummaryMetric
        label={t('Average latency')}
        value={formatLatency(props.averageLatency)}
        loading={props.metricsLoading}
      />
      <SummaryMetric
        label={t('Throughput')}
        value={formatThroughput(props.averageTps)}
        loading={props.metricsLoading}
      />
    </section>
  )
}

function SummaryMetric(props: {
  label: string
  value: string
  loading: boolean
  level?: SuccessRateLevel
}) {
  return (
    <div
      className='vl-status-stat'
      data-level={props.loading ? undefined : props.level}
    >
      <span className='vl-status-label'>{props.label}</span>
      {props.loading ? (
        <Skeleton className='h-6 w-24 max-w-full' />
      ) : (
        <strong>{props.value}</strong>
      )}
    </div>
  )
}
