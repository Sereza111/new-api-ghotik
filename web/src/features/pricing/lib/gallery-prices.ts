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
import { formatBillingCurrencyFromUSD } from '@/lib/currency'

import type { PricingModel } from '../types'
import {
  getDynamicPriceEntries,
  getDynamicPricingSummary,
  isUnconfiguredTaskUsageModel,
  type DynamicPricingTier,
} from './dynamic-price'
import { getDisplayGroupRatio } from './model-helpers'
import { calculateTokenPriceInUSD, calculateRequestPriceInUSD } from './price'
import {
  calculateDiscountPercent,
  getReferencePriceUSD,
} from './reference-price'

type Metric = 'input' | 'output' | 'cache' | 'image' | 'request' | 'second'
export type GalleryRate = {
  metric: Metric
  price: number
  reference: number | null
  discount: number | null
}
export type GalleryTier = {
  rows: GalleryRate[]
  size?: string
  limit?: number
  above?: boolean
}

export function formatGalleryPrice(amount: number, locale?: string) {
  return formatBillingCurrencyFromUSD(amount, {
    locale,
    digitsLarge: 4,
    digitsSmall: 6,
    abbreviate: false,
  })
}

function rate(
  model: PricingModel,
  metric: Metric,
  price: number,
  compare = true
): GalleryRate {
  let reference: number | null = null
  if (compare && (metric === 'input' || metric === 'output')) {
    reference = getReferencePriceUSD(model, metric)
  }
  if (metric === 'image' || metric === 'request') {
    reference = getReferencePriceUSD(model, 'request')
  }
  const discount = calculateDiscountPercent(reference, price, 1)
  if (discount === null || discount === 0 || (discount === 100 && price > 0)) {
    return { metric, price, reference: null, discount: null }
  }
  return { metric, price, reference, discount }
}
function standardPrices(model: PricingModel): GalleryTier[] {
  if (model.quota_type === 1) {
    if (model.model_price == null || !Number.isFinite(model.model_price)) {
      return []
    }
    return [
      { rows: [rate(model, 'request', calculateRequestPriceInUSD(model))] },
    ]
  }
  const rows: GalleryRate[] = []
  for (const key of ['input', 'output', 'cache'] as const) {
    const price = calculateTokenPriceInUSD(model, key)
    if (Number.isFinite(price) && price >= 0) rows.push(rate(model, key, price))
  }
  return rows.length ? [{ rows }] : []
}

function contextLimit(tiers: DynamicPricingTier[]): number | undefined {
  if (
    tiers.length !== 2 ||
    tiers[0].conditions.length !== 1 ||
    tiers[1].conditions.length
  ) {
    return
  }
  const condition = tiers[0].conditions[0]
  if ('var' in condition && condition.var === 'len' && condition.op === '<=') {
    return condition.value
  }
}

// Only summarize unambiguous tiers. Mixed/provider-specific expressions stay
// in the existing ModelPriceCell and full billing breakdown.
export function galleryPrices(model: PricingModel, now?: Date): GalleryTier[] {
  if (isUnconfiguredTaskUsageModel(model)) return []
  const ratio = getDisplayGroupRatio(model)
  const options = {
    tokenUnit: 'M' as const,
    groupRatioMultiplier: ratio,
    usageSchema: model.billing_usage_schema,
    now,
  }
  const summary = getDynamicPricingSummary(model, options)
  if (!summary) return standardPrices(model)
  if (
    summary.isSpecialExpression ||
    summary.isMixedBilling ||
    summary.providerCount ||
    summary.hasRequestRules
  ) {
    return []
  }
  const tiers =
    summary.isTimePricing && summary.tier ? [summary.tier] : summary.tiers
  const limit = contextLimit(tiers)
  const result: GalleryTier[] = []
  for (const [index, tier] of tiers.entries()) {
    const entries = getDynamicPriceEntries(tier, options)
    const rows: GalleryRate[] = []
    for (const entry of entries) {
      const price = entry.value * ratio
      if (!Number.isFinite(price) || price < 0) return []
      if (entry.unit === 'token' && entry.variable) {
        if (entry.key === 'p') {
          rows.push(rate(model, 'input', price, index === 0))
        }
        if (entry.key === 'c') {
          rows.push(rate(model, 'output', price, index === 0))
        }
        if (entry.key === 'cr') rows.push(rate(model, 'cache', price))
      } else if (
        entry.unit === 'image' ||
        entry.unit === 'request' ||
        entry.unit === 'second'
      ) {
        rows.push(rate(model, entry.unit, price))
      } else if (price !== 0) return []
    }
    if (!rows.length) return []
    const size =
      rows[0].metric === 'image' && tiers.length > 1 ? tier.label : undefined
    if (tiers.length > 1 && !size && limit === undefined) return []
    result.push({ rows, size, limit, above: index > 0 })
  }
  return result
}
