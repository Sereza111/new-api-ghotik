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
export type SpeedTier = 'priority' | 'ultrafast'

export interface SpeedPrice {
  tier: SpeedTier
  multiplier: number
  valid_until?: number
  next_multiplier?: number
}

// Labels identify API tiers, not promises about response latency.
export function speedName(tier: SpeedTier) {
  return tier === 'priority' ? 'Fast' : 'UltraFast'
}

export function speedLabel(speed: SpeedPrice) {
  return `${speedName(speed.tier)} ×${speed.multiplier}`
}
