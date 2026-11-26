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
import { ReceiptText } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { TitledCard } from '@/components/ui/titled-card'
import { getUserUsageSummary } from '@/features/dashboard/api'
import { getPricing } from '@/features/pricing/api'
import { useSystemConfig } from '@/hooks/use-system-config'
import { requireServerSuccess } from '@/lib/server-error-message'
import { computeTimeRange } from '@/lib/time'
import { useAuthStore } from '@/stores/auth-store'

import { UsageInsightsCharts } from './usage-insights-charts'
import { calculateUsageInsights } from './usage-insights-data'

const USAGE_PERIOD_DAYS = 30

export function UsageInsights() {
  const { t } = useTranslation()
  const { currency } = useSystemConfig()
  const userId = useAuthStore((state) => state.auth.user?.id)

  const usageQuery = useQuery({
    queryKey: ['dashboard', 'usage-insights', userId, USAGE_PERIOD_DAYS],
    queryFn: async () =>
      requireServerSuccess(
        await getUserUsageSummary(computeTimeRange(USAGE_PERIOD_DAYS))
      ),
    staleTime: 60 * 1000,
    enabled: userId != null,
    meta: { errorToast: false },
  })
  const pricingQuery = useQuery({
    queryKey: ['pricing', 'usage-insights', userId],
    queryFn: async () => requireServerSuccess(await getPricing()),
    staleTime: 5 * 60 * 1000,
    enabled: userId != null,
    meta: { errorToast: false },
  })

  const metrics = useMemo(
    () =>
      calculateUsageInsights(
        usageQuery.data?.data ?? [],
        pricingQuery.data?.data ?? [],
        currency.quotaPerUnit
      ),
    [currency.quotaPerUnit, pricingQuery.data?.data, usageQuery.data?.data]
  )

  const usageLoading = usageQuery.isPending
  const usageFailed = usageQuery.isError && !usageQuery.data
  const pricingFailed = pricingQuery.isError && !pricingQuery.data

  return (
    <TitledCard
      title={<h3>{t('Usage and savings')}</h3>}
      description={t('Input and output tokens over the last 30 days')}
      icon={<ReceiptText />}
      iconTone='info'
      className='rounded-2xl'
    >
      {usageLoading && (
        <div
          role='status'
          aria-label={t('Loading')}
          className='grid gap-4 md:grid-cols-2'
        >
          <Skeleton className='h-36 w-full rounded-xl' />
          <Skeleton className='h-36 w-full rounded-xl' />
        </div>
      )}
      {usageFailed && (
        <ErrorState
          title={t('Failed to load')}
          description={t('Please try again later.')}
          className='min-h-36'
          onRetry={() => void usageQuery.refetch()}
        />
      )}
      {usageQuery.data && (
        <UsageInsightsCharts
          metrics={metrics}
          pricingLoading={pricingQuery.isPending}
          retryPricing={
            pricingFailed ? () => void pricingQuery.refetch() : undefined
          }
        />
      )}
    </TitledCard>
  )
}
