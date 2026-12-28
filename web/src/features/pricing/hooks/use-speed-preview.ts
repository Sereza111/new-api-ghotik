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
import { useState } from 'react'

import type { SpeedPrice, SpeedTier } from '@/lib/service-tier'

import type { PricingModel } from '../types'
import { useBillingClock } from './use-billing-time'

type Preview = { model: string; tier: SpeedTier } | null

// Gallery and drawer share a price preview. Never persist this as a request
// setting or substitute a paid model ID in a connection example.
export function useSpeedSelection() {
  const [selection, select] = useState<Preview>(null)
  return { selection, select }
}

export type SpeedSelection = ReturnType<typeof useSpeedSelection>

export function currentSpeedPrice(price: SpeedPrice, now?: number): SpeedPrice {
  if (
    price.valid_until &&
    price.next_multiplier &&
    now !== undefined &&
    now >= price.valid_until * 1000
  ) {
    return { tier: price.tier, multiplier: price.next_multiplier }
  }
  return price
}

export function useSpeedPreview(model: PricingModel, shared?: SpeedSelection) {
  const local = useSpeedSelection()
  const state = shared ?? local
  const prices = model.service_tiers ?? []
  const now = useBillingClock(prices.some((p) => Boolean(p.valid_until)))
  const options = prices.map((price) => currentSpeedPrice(price, now))
  const selected =
    state.selection?.model === model.model_name
      ? options.find((p) => p.tier === state.selection?.tier)
      : undefined
  return {
    options,
    selected,
    multiplier: selected?.multiplier ?? 1,
    choose(value: string) {
      const match = options.find((p) => p.tier === value)
      state.select(match ? { model: model.model_name, tier: match.tier } : null)
    },
  }
}
