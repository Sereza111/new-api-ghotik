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
import { describe, it, expect } from 'vitest'

import { toIntlLocale } from '@/i18n/languages'

import type { PricingModel } from '../../types'
import { galleryPrices, formatGalleryPrice } from '../gallery-prices'
import { modelTitle, groupGalleryModels, artwork } from '../model-gallery'

const sol: PricingModel = {
  id: 1,
  model_name: 'gpt-5.6-sol',
  enable_groups: ['GPT', 'GPT-FREE'],
  quota_type: 0,
  model_ratio: 1,
  completion_ratio: 2,
  reference_price: { input_usd: 5, output_usd: 30 },
  billing_mode: 'tiered_expr',
  billing_expr:
    'len <= 272000 ? tier("short_context", p * 0.16 + c * 0.8 + cr * 0.016 + cc * 0.2) : tier("long_context", p * 0.32 + c * 1.2 + cr * 0.032 + cc * 0.4)',
}
describe('catalog gallery', () => {
  it('uses the available IDs once, keeps new providers and starts with Sol', () => {
    const models = [
      { ...sol, model_name: 'new-engine', vendor_name: 'Research' },
      { ...sol, model_name: 'grok-4.7' },
      { ...sol, model_name: 'gpt-6.3-astra' },
      sol,
      sol,
    ]
    const groups = groupGalleryModels(models)
    expect(groups.map((g) => g.name)).toEqual(['GPT', 'Grok', 'Research'])
    expect(groups[0].models.map((m) => modelTitle(m.model_name))).toEqual([
      'GPT-5.6 Sol',
      'GPT-6.3 Astra',
    ])
    expect(artwork(groups[0].models[0]).art).toBe('sol')
    expect(modelTitle('grok-imagine-video-1.5')).toBe('Grok Imagine Video 1.5')
    expect(groupGalleryModels([])).toEqual([])
  })
  it('compares input and output separately and keeps the context boundary inclusive', () => {
    const prices = galleryPrices(sol)
    expect(prices[0].limit).toBe(272000)
    expect(prices[0].rows.map((r) => [r.metric, r.price, r.discount])).toEqual([
      ['input', 0.16, 96.8],
      ['output', 0.8, 97.3],
      ['cache', 0.016, null],
    ])
    expect(prices[1].above).toBe(true)
    expect(prices[1].rows.map((r) => [r.price, r.reference])).toEqual([
      [0.32, null],
      [1.2, null],
      [0.032, null],
    ])
  })
  it('uses the same group multiplier as other price views, including a free group', () => {
    expect(
      galleryPrices({ ...sol, group_ratio: { GPT: 3, 'GPT-FREE': 2 } })[0]
        .rows[0].price
    ).toBe(0.32)
    expect(
      galleryPrices({ ...sol, group_ratio: { GPT: 0 } })[0].rows[0].price
    ).toBe(0)
  })
  it('does not use a model ratio as a price for unknown expressions', () => {
    expect(galleryPrices({ ...sol, billing_expr: 'unavailable()' })).toEqual([])
  })
  it('shows the fixed speech fee per request', () => {
    expect(
      galleryPrices({ ...sol, billing_expr: 'tier("speech", fixed(0.032))' })[0]
        .rows[0]
    ).toMatchObject({ metric: 'request', price: 0.032, discount: null })
  })
  it('shows the configured per-second fee for video without inventing a discount', () => {
    const tiers = galleryPrices({
      ...sol,
      billing_expr: 'tier("video", u("seconds") * 0.036)',
      billing_usage_schema: {
        input_images: { type: 'number', unit: 'count' },
        seconds: { type: 'number', unit: 'second' },
      },
    })
    expect(tiers[0].rows).toEqual([
      { metric: 'second', price: 0.036, reference: null, discount: null },
    ])
  })
  it('switches unit prices by image resolution', () => {
    const entries = galleryPrices({
      ...sol,
      billing_expr:
        '(param("size") == "1K" ? tier("1K", fixed(0.00536)) : param("size") == "2K" ? tier("2K", fixed(0.00804)) : tier("4K", fixed(0.01072))) * image_count',
      reference_price: { request_usd: 0.5 },
    })
    expect(
      entries.map((t) => [t.size, t.rows[0].metric, t.rows[0].price])
    ).toEqual([
      ['1K', 'image', 0.00536],
      ['2K', 'image', 0.00804],
      ['4K', 'image', 0.01072],
    ])
  })
  it.each(['zhCN', 'zhTW', 'en', 'fr', 'ru', 'ja', 'vi', 'invalid_'])(
    'preserves small amounts in %s',
    (language) => {
      expect(
        formatGalleryPrice(0.008333333, toIntlLocale(language)).replaceAll(
          /\D/g,
          ''
        )
      ).toBe('0008333')
    }
  )
})
