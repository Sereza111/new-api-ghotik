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
import {
  visualNodeId,
  type VisualBillingDocument,
  type VisualPrice,
  type VisualPricingNode,
} from '@/features/pricing/lib/billing-expression/visual'

export const SIMPLE_PRICE_COLUMNS = [
  { variable: 'p', label: 'Input price' },
  { variable: 'c', label: 'Output price' },
  { variable: 'cr', label: 'Cache read price' },
  { variable: 'cc', label: 'Cache write price' },
  { variable: 'cc12h', label: 'Cache create (12h) price' },
] as const satisfies ReadonlyArray<{
  variable: VisualPrice['variable']
  label: string
}>

type SimplePriceVariable = (typeof SIMPLE_PRICE_COLUMNS)[number]['variable']

export type SimpleContextTier = {
  id: string
  branchId?: string
  branchOrigin?: Extract<VisualPricingNode, { kind: 'branch' }>['origin']
  conditionId?: string
  conditionOrigin?: Extract<
    VisualPricingNode,
    { kind: 'branch' }
  >['condition']['origin']
  tierOrigin?: Extract<VisualPricingNode, { kind: 'tier' }>['origin']
  label: string
  limit: string | null
  prices: Partial<Record<SimplePriceVariable, string>>
  priceOrigins: Partial<Record<SimplePriceVariable, VisualPrice['origin']>>
}

const simplePriceVariables = new Set<VisualPrice['variable']>(
  SIMPLE_PRICE_COLUMNS.map((column) => column.variable)
)

function readSimpleTier(
  node: VisualPricingNode,
  limit: string | null,
  branch?: Extract<VisualPricingNode, { kind: 'branch' }>
): SimpleContextTier | null {
  if (node.kind !== 'tier' || node.billingUnit !== 'token') return null
  if (node.prices.some((price) => !simplePriceVariables.has(price.variable))) {
    return null
  }
  return {
    id: node.id,
    branchId: branch?.id,
    branchOrigin: branch?.origin,
    conditionId: branch?.condition.id,
    conditionOrigin: branch?.condition.origin,
    tierOrigin: node.origin,
    label: node.label,
    limit,
    prices: Object.fromEntries(
      node.prices.map((price) => [price.variable, price.value])
    ),
    priceOrigins: Object.fromEntries(
      node.prices.map((price) => [price.variable, price.origin])
    ),
  }
}

export function readSimpleContextTiers(
  document: VisualBillingDocument
): SimpleContextTier[] | null {
  if (document.imageCount) return null
  const tiers: SimpleContextTier[] = []
  let current = document.root
  while (current.kind === 'branch') {
    if (
      current.condition.kind !== 'comparison' ||
      current.condition.probe !== 'len' ||
      current.condition.operator !== '<=' ||
      current.yes.kind !== 'tier'
    ) {
      return null
    }
    const tier = readSimpleTier(current.yes, current.condition.value, current)
    if (!tier) return null
    tiers.push(tier)
    current = current.no
  }
  const fallback = readSimpleTier(current, null)
  if (!fallback) return null
  tiers.push(fallback)
  return tiers
}

function simpleTierNode(tier: SimpleContextTier): VisualPricingNode {
  return {
    id: tier.id,
    origin: tier.tierOrigin,
    kind: 'tier',
    label: tier.label,
    prices: (Object.keys(tier.prices) as SimplePriceVariable[]).flatMap(
      (variable) => {
        const value = tier.prices[variable]
        return value === undefined
          ? []
          : [{ variable, value, origin: tier.priceOrigins[variable] }]
      }
    ),
    billingUnit: 'token',
    fixedPrice: '',
  }
}

export function simpleTierTree(tiers: SimpleContextTier[]): VisualPricingNode {
  const fallback = tiers.at(-1)
  if (!fallback) throw new Error('Simple context pricing requires a tier')
  let root = simpleTierNode(fallback)
  for (let index = tiers.length - 2; index >= 0; index--) {
    const tier = tiers[index]
    root = {
      id: tier.branchId ?? visualNodeId(),
      origin: tier.branchOrigin,
      kind: 'branch',
      condition: {
        id: tier.conditionId ?? visualNodeId(),
        origin: tier.conditionOrigin,
        kind: 'comparison',
        probe: 'len',
        timezone: '',
        operator: '<=',
        value: tier.limit ?? '',
      },
      yes: simpleTierNode(tier),
      no: root,
    }
  }
  return root
}

export function nextSimpleTierName(tiers: SimpleContextTier[]): string {
  const labels = new Set(tiers.map((tier) => tier.label))
  if (!labels.has('long_context')) return 'long_context'
  let suffix = 2
  while (labels.has(`long_context_${suffix}`)) suffix++
  return `long_context_${suffix}`
}

export function nextSimpleContextLimit(tiers: SimpleContextTier[]): string {
  const previous = Number(tiers.at(-2)?.limit)
  if (Number.isFinite(previous) && previous >= 272000) {
    return String(previous + 272000)
  }
  return '272000'
}
