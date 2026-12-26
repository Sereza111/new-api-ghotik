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
import { fireEvent, render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { useState } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeAll, describe, expect, it } from 'vitest'

import type { PricingModel } from '../../types'
import { GalleryRates } from '../gallery-rates'

const i18n = createInstance()
beforeAll(async () => {
  await i18n
    .use(initReactI18next)
    .init({ lng: 'en', resources: { en: { translation: {} } } })
})
const sol: PricingModel = {
  id: 1,
  model_name: 'gpt-5.6-sol',
  enable_groups: ['GPT'],
  quota_type: 0,
  model_ratio: 1,
  completion_ratio: 2,
  reference_price: { input_usd: 5, output_usd: 30 },
  billing_mode: 'tiered_expr',
  billing_expr:
    'len <= 272000 ? tier("short", p * 0.16 + c * 0.8 + cr * 0.016) : tier("long", p * 0.32 + c * 1.2 + cr * 0.032)',
}
function Prices({ model }: { model: PricingModel }) {
  const [index, onChange] = useState(0)
  return (
    <I18nextProvider i18n={i18n}>
      <GalleryRates model={model} index={index} onChange={onChange} />
    </I18nextProvider>
  )
}
describe('gallery rates', () => {
  it('shows discounts separately and removes the short-context comparison above the threshold', () => {
    render(<Prices model={sol} />)
    expect(screen.getAllByLabelText('Our price')).toHaveLength(3)
    expect(screen.getByText('-96.8%')).toBeVisible()
    expect(screen.getByText('-97.3%')).toBeVisible()
    const select = screen.getByRole('combobox', { name: 'Context' })
    fireEvent.change(select, { target: { value: '1' } })
    expect(select).toHaveValue('1')
    expect(screen.getAllByLabelText('Our price')[0]).toHaveTextContent('0.32')
    expect(screen.queryByLabelText('Official price')).not.toBeInTheDocument()
  })
  it('keeps the unit and resolution in sync for images', () => {
    render(
      <Prices
        model={{
          ...sol,
          model_name: 'gpt-image-2',
          supported_endpoint_types: ['image-generation'],
          billing_expr:
            '(param("size") == "1K" ? tier("1K", fixed(0.00536)) : tier("4K", fixed(0.01072))) * image_count',
        }}
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Price per image' })
    ).toBeVisible()
    fireEvent.change(screen.getByRole('combobox', { name: 'Size' }), {
      target: { value: '1' },
    })
    expect(screen.getByLabelText('Our price')).toHaveTextContent('0.01072')
  })
})
