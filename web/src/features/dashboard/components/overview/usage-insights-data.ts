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
import { getReferencePriceUSD } from '@/features/pricing/lib/reference-price'
import type { PricingModel } from '@/features/pricing/types'

import type { UserUsageSummaryItem } from '../../types'

export interface UsageInsightsMetrics {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  cacheTokens: number
  requestCount: number
  comparison: {
    officialCost: number
    actualCost: number
    savings: number
    requestCount: number
  } | null
}

function nonNegativeNumber(value: number): number {
  const normalized = Number(value)
  if (!Number.isFinite(normalized)) return 0
  return Math.max(0, normalized)
}

export function calculateUsageInsights(
  rows: UserUsageSummaryItem[],
  pricing: PricingModel[],
  quotaPerUnit: number
): UsageInsightsMetrics {
  const pricingByModel = new Map(
    pricing.map((model) => [model.model_name, model])
  )
  const hasQuotaConversion = Number.isFinite(quotaPerUnit) && quotaPerUnit > 0

  let promptTokens = 0
  let completionTokens = 0
  let cacheTokens = 0
  let requestCount = 0
  let officialCost = 0
  let actualQuota = 0
  let comparableRequestCount = 0

  for (const row of rows) {
    const rowRequestCount = nonNegativeNumber(row.request_count)
    const rowPromptTokens = nonNegativeNumber(row.prompt_tokens)
    const rowCompletionTokens = nonNegativeNumber(row.completion_tokens)
    requestCount += rowRequestCount
    promptTokens += rowPromptTokens
    completionTokens += rowCompletionTokens
    cacheTokens += nonNegativeNumber(row.cache_tokens)

    if (!hasQuotaConversion || rowRequestCount === 0) continue
    const model = pricingByModel.get(row.model_name)
    if (!model || !Number.isFinite(row.quota) || row.quota < 0) continue

    const requestPrice = getReferencePriceUSD(model, 'request')
    const inputPrice = getReferencePriceUSD(model, 'input')
    const outputPrice = getReferencePriceUSD(model, 'output')
    let referenceCost: number
    if (
      requestPrice != null &&
      (model.quota_type === 1 || (inputPrice == null && outputPrice == null))
    ) {
      referenceCost = requestPrice * rowRequestCount
    } else {
      if (
        (rowPromptTokens > 0 && inputPrice == null) ||
        (rowCompletionTokens > 0 && outputPrice == null)
      ) {
        continue
      }

      referenceCost =
        (rowPromptTokens * (inputPrice ?? 0) +
          rowCompletionTokens * (outputPrice ?? 0)) /
        1_000_000
    }

    if (!Number.isFinite(referenceCost) || referenceCost <= 0) continue
    officialCost += referenceCost
    actualQuota += row.quota
    comparableRequestCount += rowRequestCount
  }

  const actualCost = comparableRequestCount > 0 ? actualQuota / quotaPerUnit : 0
  const hasComparison =
    comparableRequestCount > 0 &&
    Number.isFinite(officialCost) &&
    Number.isFinite(actualCost)

  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    cacheTokens,
    requestCount,
    comparison: hasComparison
      ? {
          officialCost,
          actualCost,
          savings: officialCost - actualCost,
          requestCount: comparableRequestCount,
        }
      : null,
  }
}
