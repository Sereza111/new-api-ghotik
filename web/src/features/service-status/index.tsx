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
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import '@/styles/service-status.css'

import { PublicLayout } from '@/components/layout/components/public-layout'
import { PageTransition } from '@/components/page-transition'
import { Badge } from '@/components/ui/badge'
import { getPerfMetricsSummary } from '@/features/performance-metrics/api'
import { formatUptimePct } from '@/features/performance-metrics/lib/format'
import type { PerfModelSummary } from '@/features/performance-metrics/types'
import { usePricingData } from '@/features/pricing/hooks/use-pricing-data'
import { useStatus } from '@/hooks/use-status'

import { getUptimeStatus } from './api'
import { ModelStatusTable } from './components/model-status-table'
import { StatusSky } from './components/status-sky'
import { StatusSummary } from './components/status-summary'
import { getStatusHours, STATUS_WINDOW_HOURS } from './hourly'

const STATUS_REFRESH_MS = 60_000

function averageMetric(
  models: PerfModelSummary[],
  readValue: (model: PerfModelSummary) => number
): number {
  const values = models.map(readValue).filter(Number.isFinite)
  if (values.length === 0) return Number.NaN
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function ServiceStatus() {
  const { t } = useTranslation()
  const statusQuery = useStatus(STATUS_REFRESH_MS)
  const pricingQuery = usePricingData()
  const metricsQuery = useQuery({
    queryKey: ['perf-metrics-summary', STATUS_WINDOW_HOURS],
    queryFn: () => getPerfMetricsSummary(STATUS_WINDOW_HOURS),
    staleTime: STATUS_REFRESH_MS,
    refetchInterval: STATUS_REFRESH_MS,
    retry: false,
  })
  const uptimeQuery = useQuery({
    queryKey: ['uptime-status'],
    queryFn: getUptimeStatus,
    staleTime: STATUS_REFRESH_MS,
    refetchInterval: STATUS_REFRESH_MS,
    retry: false,
  })

  const metrics = useMemo(
    () => metricsQuery.data?.data.models ?? [],
    [metricsQuery.data]
  )
  const snapshot = metricsQuery.data?.data.window_end
  const snapshotTime =
    snapshot && Number.isFinite(snapshot) ? snapshot * 1000 : undefined
  const hours = useMemo(
    () => getStatusHours((snapshotTime ?? Date.now()) / 1000),
    [snapshotTime]
  )
  const metricsByModel = useMemo(
    () => new Map(metrics.map((metric) => [metric.model_name, metric])),
    [metrics]
  )
  const monitors = useMemo(
    () => uptimeQuery.data?.data.flatMap((group) => group.monitors) ?? [],
    [uptimeQuery.data]
  )

  const gatewayReady = !statusQuery.loading && !statusQuery.error
  const averageSuccess = averageMetric(metrics, (model) => model.success_rate)
  const averageLatency = averageMetric(metrics, (model) => model.avg_latency_ms)
  const averageTps = averageMetric(metrics, (model) => model.avg_tps)

  return (
    <PublicLayout showMainContainer={false}>
      <PageTransition className='vl-status-page'>
        <main className='vl-status-content'>
          <StatusSky
            snapshotTime={snapshotTime}
            gatewayReady={gatewayReady}
            gatewayLoading={statusQuery.loading}
          />
          {(pricingQuery.error || metricsQuery.error) && (
            <div className='vl-status-alert flex flex-wrap gap-2' role='status'>
              {pricingQuery.error && (
                <Badge variant='warning'>
                  {t('Failed to fetch the catalog')}
                </Badge>
              )}
              {metricsQuery.error && (
                <Badge variant='warning'>{t('Metrics unavailable')}</Badge>
              )}
            </div>
          )}

          <StatusSummary
            gatewayReady={gatewayReady}
            gatewayLoading={statusQuery.loading}
            metricsLoading={metricsQuery.isLoading}
            catalogLoading={pricingQuery.isLoading}
            metricModelCount={metrics.length}
            catalogModelCount={pricingQuery.models.length}
            averageSuccess={averageSuccess}
            averageLatency={averageLatency}
            averageTps={averageTps}
          />

          <ModelStatusTable
            models={pricingQuery.models}
            metricsByModel={metricsByModel}
            hours={hours}
            hasSnapshot={Boolean(metricsQuery.data)}
            metricsUnavailable={Boolean(metricsQuery.error)}
            loading={pricingQuery.isLoading}
          />

          {monitors.length > 0 ? (
            <section className='overflow-hidden rounded-md border'>
              <div className='bg-muted/20 border-b px-4 py-3'>
                <h2 className='text-sm font-semibold'>{t('Uptime')}</h2>
              </div>
              {monitors.map((monitor) => (
                <div
                  key={`${monitor.group ?? 'default'}:${monitor.name}`}
                  className='flex items-center justify-between gap-4 border-b px-4 py-3 last:border-b-0'
                >
                  <div className='min-w-0'>
                    <div className='truncate text-sm font-medium'>
                      {monitor.name}
                    </div>
                    {monitor.group && (
                      <div className='text-muted-foreground text-xs'>
                        {monitor.group}
                      </div>
                    )}
                  </div>
                  <span className='font-mono text-sm tabular-nums'>
                    {formatUptimePct(monitor.uptime * 100)}
                  </span>
                </div>
              ))}
            </section>
          ) : (
            !uptimeQuery.isLoading && (
              <p className='text-muted-foreground text-xs'>
                {t('Historical uptime monitoring is not configured yet.')}
              </p>
            )
          )}
        </main>
      </PageTransition>
    </PublicLayout>
  )
}
