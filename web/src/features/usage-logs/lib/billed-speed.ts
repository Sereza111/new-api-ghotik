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
import type { SpeedPrice } from '@/lib/service-tier'

import { LOG_TYPE_ENUM } from '../constants'
import type { LogOtherData } from '../types'

// Only the recorded settlement is authoritative, even after promotions change.
// GPT-PLUS can return "default" for a request that was charged at priority.
export function billedSpeed(
  type: unknown,
  other: LogOtherData | null
): SpeedPrice | undefined {
  if (type !== LOG_TYPE_ENUM.CONSUME || !other) return
  const tier = other.effective_service_tier
  const multiplier = other.service_tier_multiplier
  if (
    (tier !== 'priority' && tier !== 'ultrafast') ||
    typeof multiplier !== 'number' ||
    !Number.isFinite(multiplier) ||
    multiplier <= 1
  ) {
    return
  }
  return { tier, multiplier }
}

export function speedRowClass(type: unknown, other: LogOtherData | null) {
  const speed = billedSpeed(type, other)
  if (speed) return `vl-speed-row vl-speed-${speed.tier}`
}
