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
import { ReceiptText } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { toIntlLocale } from '@/i18n/languages'
import { formatBillingCurrencyFromUSD } from '@/lib/currency'
import { formatCompactNumber, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { UsageInsightsMetrics } from './usage-insights-data'

type UsageInsightsChartsProps = {
  metrics: UsageInsightsMetrics
  pricingLoading?: boolean
  retryPricing?: () => void
}

type UsageComparisonBarProps = {
  label: string
  value: string
  proportion: number
  variant?: 'reference'
}

function UsageComparisonBar(props: UsageComparisonBarProps) {
  return (
    <div className='grid gap-2'>
      <div className='flex items-baseline justify-between gap-3'>
        <dt className='text-muted-foreground min-w-0 text-sm'>{props.label}</dt>
        <dd className='shrink-0 font-mono text-sm font-semibold tabular-nums'>
          {props.value}
        </dd>
      </div>
      <div
        aria-hidden='true'
        className='bg-muted h-2 overflow-hidden rounded-full'
      >
        <div
          className={cn(
            'bg-primary h-full rounded-full',
            props.variant === 'reference' && 'bg-chart-4'
          )}
          style={{ width: `${props.proportion * 100}%` }}
        />
      </div>
    </div>
  )
}

export function UsageInsightsCharts(props: UsageInsightsChartsProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const { comparison, requestCount, totalTokens, cacheTokens } = props.metrics
  const formatCost = (value: number) =>
    formatBillingCurrencyFromUSD(value, {
      digitsLarge: 2,
      digitsSmall: 4,
      abbreviate: false,
      locale,
    })
  const peakCost = comparison
    ? Math.max(comparison.officialCost, comparison.actualCost)
    : 1

  return (
    <div className='grid gap-3 md:grid-cols-2'>
      <section
        aria-label={t('Tokens used')}
        className='bg-muted/45 rounded-xl p-4'
      >
        <h4 className='text-sm font-semibold'>{t('Tokens used')}</h4>
        {totalTokens > 0 ? (
          <div className='mt-3 grid gap-4'>
            <p className='font-mono text-2xl font-semibold tabular-nums'>
              {formatCompactNumber(totalTokens, locale)}
            </p>
            <dl className='grid gap-3'>
              <UsageComparisonBar
                label={t('Input tokens')}
                value={formatNumber(props.metrics.promptTokens, locale)}
                proportion={props.metrics.promptTokens / totalTokens}
              />
              <UsageComparisonBar
                label={t('Output tokens')}
                value={formatNumber(props.metrics.completionTokens, locale)}
                proportion={props.metrics.completionTokens / totalTokens}
                variant='reference'
              />
              <div className='flex items-baseline justify-between gap-3'>
                <dt className='text-muted-foreground min-w-0 text-sm'>
                  {t('Tokens read from cache')}
                </dt>
                <dd className='shrink-0 font-mono text-sm font-semibold tabular-nums'>
                  {formatNumber(cacheTokens, locale)}
                </dd>
              </div>
            </dl>
          </div>
        ) : (
          <p className='text-muted-foreground mt-3 text-sm'>{t('No data')}</p>
        )}
      </section>

      <section
        aria-label={t('Official provider price')}
        className='bg-muted/45 rounded-xl p-4'
      >
        <h4 className='text-sm font-semibold'>
          {t('Official provider price')}
        </h4>
        {props.pricingLoading && (
          <div
            role='status'
            aria-label={t('Loading')}
            className='mt-4 grid gap-4'
          >
            <Skeleton className='h-7 w-full' />
            <Skeleton className='h-7 w-full' />
          </div>
        )}
        {props.retryPricing && (
          <ErrorState
            icon={ReceiptText}
            title={t('Failed to load')}
            className='min-h-32 px-0 py-3'
            onRetry={props.retryPricing}
          />
        )}
        {comparison && !props.pricingLoading && !props.retryPricing && (
          <>
            <dl className='mt-4 grid gap-3'>
              <UsageComparisonBar
                label={t('Official price')}
                value={formatCost(comparison.officialCost)}
                proportion={comparison.officialCost / peakCost}
                variant='reference'
              />
              <UsageComparisonBar
                label={t('Our price')}
                value={formatCost(comparison.actualCost)}
                proportion={comparison.actualCost / peakCost}
              />
              <div className='flex items-baseline justify-between gap-3'>
                <dt className='text-muted-foreground min-w-0 text-sm'>
                  {comparison.savings >= 0
                    ? t('Estimated savings')
                    : t('Estimated additional cost')}
                </dt>
                <dd
                  className={cn(
                    'shrink-0 font-mono text-sm font-semibold tabular-nums',
                    comparison.savings > 0 && 'text-success',
                    comparison.savings < 0 && 'text-destructive'
                  )}
                >
                  {formatCost(Math.abs(comparison.savings))}
                </dd>
              </div>
            </dl>
            <p className='text-muted-foreground mt-3 text-xs leading-relaxed'>
              {t('{{covered}} of {{total}} requests included', {
                covered: formatNumber(comparison.requestCount, locale),
                total: formatNumber(requestCount, locale),
              })}
              {' · '}
              {t(
                'Estimate uses base rates from the catalog, before cache discounts or context surcharges.'
              )}
            </p>
          </>
        )}
        {!comparison && !props.pricingLoading && !props.retryPricing && (
          <p className='text-muted-foreground mt-3 text-sm'>
            {requestCount > 0
              ? t('No comparable official prices')
              : t('No recent usage')}
          </p>
        )}
      </section>
    </div>
  )
}
