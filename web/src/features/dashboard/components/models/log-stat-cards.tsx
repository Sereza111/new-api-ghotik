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

import { IconBadge } from '@/components/ui/icon-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { useModelStatCardsConfig } from '@/features/dashboard/hooks/use-dashboard-config'
import { calculateDashboardStats } from '@/features/dashboard/lib/stats'
import type { QuotaDataItem } from '@/features/dashboard/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'

interface LogStatCardsProps {
  data?: QuotaDataItem[]
  loading: boolean
  error: boolean
  timeRangeMinutes: number
}

const MAX_INLINE_STAT_CHARS = 7

function formatStatNumber(value: number, locale: Intl.LocalesArgument) {
  const fullValue = formatNumber(value, locale)
  const displayValue =
    fullValue.length > MAX_INLINE_STAT_CHARS
      ? formatCompactNumber(value, locale)
      : fullValue

  return {
    displayValue,
    fullValue,
  }
}

export function LogStatCards(props: LogStatCardsProps) {
  const { i18n } = useTranslation()
  const statCardsConfig = useModelStatCardsConfig()
  const stats = useMemo(
    () => (props.data ? calculateDashboardStats(props.data) : undefined),
    [props.data]
  )
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const adaptedStats = {
    rpm: stats?.totalCount ?? 0,
    quota: stats?.totalQuota ?? 0,
    tpm: stats?.totalTokens ?? 0,
    cacheRead: stats?.totalCacheReadTokens ?? 0,
    cacheCreation: stats?.totalCacheCreationTokens ?? 0,
  }

  const items = statCardsConfig.map((config) => {
    const rawValue = config.getValue(adaptedStats, props.timeRangeMinutes)
    const formatted =
      config.key === 'quota'
        ? {
            displayValue: formatQuota(rawValue),
            fullValue: formatQuota(rawValue),
          }
        : formatStatNumber(rawValue, locale)

    return {
      key: config.key,
      title: config.title,
      value: formatted.displayValue,
      fullValue: formatted.fullValue,
      desc: config.description,
      icon: config.icon,
      iconTone: config.iconTone,
    }
  })

  return (
    <div className='border-border/60 bg-muted/35 grid min-w-0 grid-cols-2 gap-1.5 overflow-hidden rounded-[20px] border p-1.5 sm:grid-cols-4 2xl:grid-cols-7'>
      {items.map((it) => {
        const Icon = it.icon
        let valueContent
        if (props.loading) {
          valueContent = (
            <div className='mt-1 flex flex-col gap-1 sm:mt-2 sm:gap-1.5'>
              <Skeleton className='h-5 w-16 sm:h-7 sm:w-20' />
              <Skeleton className='hidden h-3.5 w-28 md:block' />
            </div>
          )
        } else if (props.error) {
          valueContent = (
            <>
              <div className='text-muted-foreground mt-1 font-mono text-base leading-tight font-bold tracking-tight tabular-nums sm:mt-2 sm:text-2xl sm:leading-normal'>
                --
              </div>
              <div className='text-muted-foreground/40 mt-1 hidden text-xs md:block'>
                {it.desc}
              </div>
            </>
          )
        } else {
          valueContent = (
            <>
              <div
                className='text-foreground mt-1 max-w-full truncate font-mono text-base leading-tight font-bold tracking-tight tabular-nums sm:mt-2 sm:text-2xl sm:leading-normal'
                title={it.fullValue}
              >
                {it.value}
              </div>
              <div className='text-muted-foreground/60 mt-1 hidden text-xs md:block'>
                {it.desc}
              </div>
            </>
          )
        }

        return (
          <div
            key={it.key}
            role='group'
            aria-label={it.title}
            aria-busy={props.loading}
            className='bg-card min-w-0 rounded-[14px] p-3 last:col-span-2 sm:p-4 2xl:last:col-span-1'
          >
            <div className='flex min-w-0 items-center gap-1.5 sm:gap-2'>
              <IconBadge
                tone={it.iconTone}
                size='stat'
                className='size-5 rounded-md sm:size-7 sm:rounded-lg [&>svg]:size-2.5 sm:[&>svg]:size-3.5'
              >
                <Icon />
              </IconBadge>
              <div
                className='text-muted-foreground text-[11px] leading-4 font-medium wrap-break-word sm:text-xs'
                title={it.title}
              >
                {it.title}
              </div>
            </div>

            {valueContent}
          </div>
        )
      })}
    </div>
  )
}
