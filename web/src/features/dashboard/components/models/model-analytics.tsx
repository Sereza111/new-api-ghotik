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
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { ROLE } from '@/lib/roles'
import { requireServerSuccess } from '@/lib/server-error-message'
import { computeTimeRange } from '@/lib/time'
import { useAuthStore } from '@/stores/auth-store'

import { getUserQuotaDates } from '../../api'
import { DEFAULT_TIME_GRANULARITY } from '../../constants'
import { buildQueryParams, getDefaultDays } from '../../lib/filters'
import type { DashboardChartPreferences, DashboardFilters } from '../../types'
import { ChartScene } from '../ui/chart-scene'
import { LogStatCards } from './log-stat-cards'
import { PerformanceOverview } from './performance-overview'

const ModelCharts = lazy(() =>
  import('./model-charts').then((module) => ({ default: module.ModelCharts }))
)
const ConsumptionDistributionChart = lazy(() =>
  import('./consumption-distribution-chart').then((module) => ({
    default: module.ConsumptionDistributionChart,
  }))
)

type ModelChartView = 'consumption' | 'model'

interface ModelAnalyticsProps {
  filters: DashboardFilters
  preferences: DashboardChartPreferences
}

const modelChartSkeleton = (
  <Skeleton className='h-[300px] w-full rounded-xl sm:h-96' />
)

export function ModelAnalytics(props: ModelAnalyticsProps) {
  const { t } = useTranslation()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const userRole = useAuthStore((state) => state.auth.user?.role)
  const isAdmin = (userRole ?? 0) >= ROLE.ADMIN
  const [view, setView] = useState<ModelChartView>('consumption')
  const [selectedCharts, setSelectedCharts] = useState({
    defaults: props.preferences,
    consumption: props.preferences.consumptionDistributionChart,
    model: props.preferences.modelAnalyticsChart,
  })
  const savedConsumption = props.preferences.consumptionDistributionChart
  const savedModel = props.preferences.modelAnalyticsChart
  const chartType =
    selectedCharts.defaults === props.preferences
      ? selectedCharts.consumption
      : savedConsumption
  const activeTab =
    selectedCharts.defaults === props.preferences
      ? selectedCharts.model
      : savedModel
  const filters = props.filters
  const timeGranularity = filters.time_granularity ?? DEFAULT_TIME_GRANULARITY
  const queryParams = useMemo(
    () =>
      buildQueryParams(
        computeTimeRange(
          getDefaultDays(filters.time_granularity),
          filters.start_timestamp,
          filters.end_timestamp
        ),
        filters
      ),
    [filters]
  )
  const usage = useQuery({
    queryKey: ['dashboard', 'model-usage', userId, isAdmin, queryParams],
    queryFn: async ({ signal }) =>
      requireServerSuccess(
        await getUserQuotaDates(queryParams, isAdmin, signal)
      ).data ?? [],
    staleTime: 60_000,
    retry: false,
    meta: { errorToast: false },
  })

  const timeRangeMinutes =
    (queryParams.end_timestamp - queryParams.start_timestamp) / 60
  const data = usage.data
  let consumptionChart: ReactNode = modelChartSkeleton
  let modelChart: ReactNode = modelChartSkeleton

  if (usage.isError) {
    const error = (
      <ErrorState
        title={t('Failed to load')}
        onRetry={() => void usage.refetch()}
      />
    )
    consumptionChart = error
    modelChart = error
  } else if (data?.length === 0) {
    const empty = <EmptyState title={t('No data available')} />
    consumptionChart = empty
    modelChart = empty
  } else if (data) {
    consumptionChart = (
      <Suspense fallback={modelChartSkeleton}>
        <ConsumptionDistributionChart
          data={data}
          timeGranularity={timeGranularity}
          chartType={chartType}
          onChartTypeChange={(consumption) =>
            setSelectedCharts({
              defaults: props.preferences,
              consumption,
              model: activeTab,
            })
          }
        />
      </Suspense>
    )
    modelChart = (
      <Suspense fallback={modelChartSkeleton}>
        <ModelCharts
          data={data}
          timeGranularity={timeGranularity}
          activeTab={activeTab}
          onTabChange={(model) =>
            setSelectedCharts({
              defaults: props.preferences,
              consumption: chartType,
              model,
            })
          }
        />
      </Suspense>
    )
  }

  return (
    <div className='flex min-w-0 flex-col gap-4 sm:gap-5'>
      <LogStatCards
        data={data}
        loading={usage.isPending}
        error={usage.isError}
        timeRangeMinutes={timeRangeMinutes}
      />
      <ChartScene<ModelChartView>
        label={t('Model Analytics')}
        value={view}
        onValueChange={setView}
        charts={[
          {
            value: 'consumption',
            label: t('Quota Distribution'),
            content: consumptionChart,
          },
          {
            value: 'model',
            label: t('Model Call Analytics'),
            content: modelChart,
          },
        ]}
      />
      {isAdmin && <PerformanceOverview />}
    </div>
  )
}
