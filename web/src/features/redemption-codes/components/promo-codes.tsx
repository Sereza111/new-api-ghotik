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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Gift, Pause, Play, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { CopyButton } from '@/components/copy-button'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuotaWithCurrency } from '@/lib/currency'
import { formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { promoWalletPath } from '@/lib/promo-link'

import { getPromoCodes, setPromoCodeActive } from '../api'
import type { PromoCode } from '../types'
import { PromoDrawer } from './promo-drawer'

const pageSize = 10
const queryKey = ['redemption-promos']

interface PromoCodesProps {
  creating: boolean
  onCreatingChange: (open: boolean) => void
}

export function PromoCodes({ creating, onCreatingChange }: PromoCodesProps) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey })
  const list = useQuery({
    queryKey: [...queryKey, page],
    queryFn: () => getPromoCodes(page, pageSize),
    refetchInterval: 30000,
  })
  const toggle = useMutation({
    mutationFn: (item: PromoCode) => setPromoCodeActive(item.id, !item.active),
    retry: false,
    onSuccess: (_, item) =>
      toast.success(
        item.active ? t('Promo code paused') : t('Promo code resumed')
      ),
    onError: (error) =>
      handleServerError(error, t('Failed to update redemption code status')),
    onSettled: refresh,
  })
  const pages = Math.ceil((list.data?.total ?? 0) / pageSize)
  return (
    <div className='space-y-4 pb-4'>
      <div className='flex items-center justify-between gap-3'>
        <p className='text-muted-foreground text-sm'>
          {t('One code for many users. Each account can claim it once.')}
        </p>
        <Button
          variant='ghost'
          size='icon'
          disabled={list.isFetching}
          aria-label={t('Refresh')}
          onClick={() => void list.refetch()}
        >
          <RefreshCw className={list.isFetching ? 'animate-spin' : undefined} />
        </Button>
      </div>
      {list.isPending && <Skeleton className='h-40 w-full rounded-xl' />}
      {list.isError && (
        <ErrorState
          title={t('Failed to load redemption codes')}
          onRetry={() => void list.refetch()}
        />
      )}
      {list.isSuccess && list.data.items.length === 0 && (
        <EmptyState
          bordered
          icon={Gift}
          title={t('No promo codes yet')}
          description={t('Choose a code and set a bonus for new accounts.')}
        />
      )}
      {list.isSuccess && list.data.items.length > 0 && (
        <div className='grid gap-3'>
          {list.data.items.map((item) => {
            const expired = item.expired_time < Math.floor(Date.now() / 1000)
            const exhausted = item.claimed_count >= item.max_claims
            const ended = expired || exhausted
            let label = item.active ? t('Promo code active') : t('Paused')
            if (expired) label = t('Promo code expired')
            if (exhausted) label = t('Limit reached')
            const status = item.active ? 'success' : 'warning'
            const link = new URL(
              promoWalletPath(item.code),
              window.location.origin
            )
            const fields = [
              [
                t('Bonus per account'),
                formatQuotaWithCurrency(item.quota, { abbreviate: false }),
              ],
              [t('Maximum account age in days'), item.max_account_age_days],
              [t('Expires at'), formatTimestampToDate(item.expired_time)],
            ] as const
            return (
              <article
                key={item.id}
                className='bg-card space-y-5 rounded-xl border p-4 sm:p-5'
              >
                <header className='flex flex-wrap items-center justify-between gap-3'>
                  <div className='flex min-w-0 flex-wrap items-center gap-2'>
                    <code className='text-lg font-semibold break-all'>
                      {item.code}
                    </code>
                    <CopyButton value={item.code} tooltip={t('Copy code')} />
                    <StatusBadge
                      label={label}
                      variant={ended ? 'neutral' : status}
                      copyable={false}
                    />
                  </div>
                  {!ended && (
                    <div className='flex flex-wrap gap-2'>
                      {item.active && (
                        <CopyButton
                          value={link.href}
                          size='sm'
                          variant='outline'
                          tooltip={t('Copy activation link')}
                        >
                          {t('Copy activation link')}
                        </CopyButton>
                      )}
                      <Button
                        size='sm'
                        variant='outline'
                        onClick={() => toggle.mutate(item)}
                        disabled={toggle.isPending}
                      >
                        {item.active ? <Pause /> : <Play />}
                        {item.active ? t('Pause') : t('Resume')}
                      </Button>
                    </div>
                  )}
                </header>
                <dl className='grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-4'>
                  {fields.map(([title, value]) => (
                    <div key={title} className='space-y-1'>
                      <dt className='text-muted-foreground text-xs'>{title}</dt>
                      <dd className='font-medium tabular-nums'>{value}</dd>
                    </div>
                  ))}
                  <div className='space-y-2'>
                    <dt className='flex flex-wrap items-center justify-between gap-1'>
                      <span className='text-muted-foreground text-xs'>
                        {t('Activations')}
                      </span>
                      <span className='font-medium tabular-nums'>
                        {item.claimed_count} / {item.max_claims}
                      </span>
                    </dt>
                    <dd>
                      <Progress
                        aria-label={t('Activations')}
                        value={item.claimed_count}
                        max={item.max_claims}
                      />
                    </dd>
                  </div>
                </dl>
              </article>
            )
          })}
        </div>
      )}
      {pages > 1 && (
        <div className='flex items-center justify-end gap-3'>
          <Button
            size='sm'
            variant='outline'
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            {t('Previous')}
          </Button>
          <span className='text-muted-foreground text-xs tabular-nums'>
            {page} / {pages}
          </span>
          <Button
            size='sm'
            variant='outline'
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            {t('Next')}
          </Button>
        </div>
      )}
      <PromoDrawer
        open={creating}
        onOpenChange={onCreatingChange}
        onCreated={() => {
          onCreatingChange(false)
          setPage(1)
          void refresh()
        }}
      />
    </div>
  )
}
