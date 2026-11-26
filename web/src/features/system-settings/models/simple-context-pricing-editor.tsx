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
import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { PricingCurrency } from '@/features/model-pricing/currency'
import { PricingAmountInput } from '@/features/model-pricing/pricing-amount-input'
import {
  visualNodeId,
  type VisualBillingDocument,
  type VisualBillingIssue,
} from '@/features/pricing/lib/billing-expression/visual'

import {
  nextSimpleContextLimit,
  nextSimpleTierName,
  readSimpleContextTiers,
  SIMPLE_PRICE_COLUMNS,
  simpleTierTree,
  type SimpleContextTier,
} from './simple-context-pricing'

export function SimpleContextPricingEditor(props: {
  document: VisualBillingDocument
  currency: PricingCurrency
  issues: VisualBillingIssue[]
  onChange: (document: VisualBillingDocument) => void
}) {
  const { t } = useTranslation()
  const tiers = readSimpleContextTiers(props.document)
  if (!tiers) return null

  const publish = (next: SimpleContextTier[]) =>
    props.onChange({ ...props.document, root: simpleTierTree(next) })

  const updateTier = (
    index: number,
    update: (tier: SimpleContextTier) => SimpleContextTier
  ) =>
    publish(
      tiers.map((tier, tierIndex) =>
        tierIndex === index ? update(tier) : tier
      )
    )

  const addTier = () => {
    const fallback = tiers.at(-1)
    if (!fallback) return
    publish([
      ...tiers.slice(0, -1),
      {
        ...fallback,
        branchId: visualNodeId(),
        branchOrigin: undefined,
        conditionId: visualNodeId(),
        conditionOrigin: undefined,
        limit: nextSimpleContextLimit(tiers),
      },
      {
        id: visualNodeId(),
        label: nextSimpleTierName(tiers),
        limit: null,
        prices: { ...fallback.prices },
        priceOrigins: {},
      },
    ])
  }

  const removeTier = (index: number) => {
    if (tiers.length === 1) return
    const next = tiers.filter((_, tierIndex) => tierIndex !== index)
    if (index === tiers.length - 1) {
      const fallback = next.at(-1)
      if (!fallback) return
      next.splice(-1, 1, {
        ...fallback,
        branchId: undefined,
        branchOrigin: undefined,
        conditionId: undefined,
        conditionOrigin: undefined,
        limit: null,
      })
    }
    publish(next)
  }

  return (
    <div className='space-y-3'>
      <Table className='min-w-[1040px] table-fixed'>
        <TableHeader>
          <TableRow>
            <TableHead className='w-40'>{t('Tier name')}</TableHead>
            <TableHead className='w-36'>{t('Context limit')}</TableHead>
            {SIMPLE_PRICE_COLUMNS.map((column) => (
              <TableHead key={column.variable} className='w-36'>
                <span className='block'>{t(column.label)}</span>
                <span className='font-normal'>
                  {props.currency.symbol}/{t('1M token')}
                </span>
              </TableHead>
            ))}
            <TableHead className='w-12' />
          </TableRow>
        </TableHeader>
        <TableBody>
          {tiers.map((tier, index) => (
            <TableRow
              key={tier.id}
              aria-label={t('Pricing tier {{name}}', {
                name: tier.label || index + 1,
              })}
            >
              <TableCell>
                <Input
                  aria-label={t('Tier name')}
                  value={tier.label}
                  onChange={(event) =>
                    updateTier(index, (current) => ({
                      ...current,
                      label: event.target.value,
                    }))
                  }
                />
              </TableCell>
              <TableCell>
                {tier.limit === null ? (
                  <span className='text-muted-foreground px-2.5 text-sm'>
                    {t('No limit')}
                  </span>
                ) : (
                  <Input
                    aria-label={t('Context limit')}
                    inputMode='numeric'
                    value={tier.limit}
                    aria-invalid={
                      props.issues.some(
                        (issue) => issue.id === tier.conditionId
                      ) || undefined
                    }
                    onChange={(event) => {
                      const value = event.target.value
                      if (!/^\d*$/.test(value)) return
                      updateTier(index, (current) => ({
                        ...current,
                        limit: value,
                      }))
                    }}
                  />
                )}
              </TableCell>
              {SIMPLE_PRICE_COLUMNS.map((column) => (
                <TableCell key={column.variable}>
                  <PricingAmountInput
                    aria-label={t(column.label)}
                    currency={props.currency}
                    value={tier.prices[column.variable] ?? ''}
                    aria-invalid={
                      props.issues.some(
                        (issue) => issue.id === `${tier.id}:${column.variable}`
                      ) || undefined
                    }
                    onChange={(value) =>
                      updateTier(index, (current) => {
                        const prices = { ...current.prices }
                        if (value === '') delete prices[column.variable]
                        else prices[column.variable] = value
                        return { ...current, prices }
                      })
                    }
                  />
                </TableCell>
              ))}
              <TableCell>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-sm'
                  aria-label={t('Remove tier')}
                  title={t('Remove tier')}
                  disabled={tiers.length === 1}
                  onClick={() => removeTier(index)}
                >
                  <Trash2 aria-hidden='true' />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {props.issues.map((issue) => (
        <p
          role='alert'
          key={`${issue.id}:${issue.message}`}
          className='text-destructive text-xs'
        >
          {t(issue.message)}
        </p>
      ))}

      <Button type='button' variant='outline' size='sm' onClick={addTier}>
        <Plus aria-hidden='true' />
        {t('Add tier')}
      </Button>
    </div>
  )
}
