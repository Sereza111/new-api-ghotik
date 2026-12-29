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
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import {
  promoRedirectSchema,
  promoReturnPath,
  promoWalletPath,
} from '@/lib/promo-link'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { getPromoFormSchema, toPromoInput } from '../../lib/promo-form'
import { getRedemptionFormSchema } from '../../lib/redemption-form'
import { PromoDrawer } from '../promo-drawer'

const i18n = createInstance()

test('registration preserves only a public promo code on the wallet route', () => {
  expect(promoWalletPath('kursk')).toBe('/wallet?promo=kursk')
  for (const code of ['kursk', '2027', 'true', 'new_user-1', '00042']) {
    const path = promoWalletPath(code)
    expect(promoReturnPath(path)).toBe(path)
    expect(promoRedirectSchema.parse(path)).toBe(path)
  }
  for (const path of [
    '//example.org/wallet?promo=kursk',
    '/wallet?promo=demo&other=1',
    '/wallet?promo=12345678901234567890123456789012',
    '/wallet?promo=abc%2Fbad',
    '/keys',
    '/wallet?promo=one&promo=two',
    '/wallet?promo=ab',
    undefined,
    {},
  ]) {
    expect(promoRedirectSchema.parse(path)).toBeUndefined()
  }
})

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
})

afterEach(() => {
  vi.restoreAllMocks()
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...DEFAULT_CURRENCY_CONFIG } })
})

test('promo input uses current quota units and absolute Unix seconds', () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'USD',
      quotaPerUnit: 500000,
    },
  })
  const data = {
    code: ' KUrSk ',
    amount: 0.5,
    max_claims: 1000,
    max_account_age_days: 7,
    expiry: new Date(Date.now() + 60000),
  }
  const schema = getPromoFormSchema(i18n.t)
  expect(toPromoInput(schema.parse(data))).toEqual({
    code: 'kursk',
    quota: 250000,
    max_claims: 1000,
    max_account_age_days: 7,
    expired_time: Math.floor(data.expiry.getTime() / 1000),
  })
  for (const bad of [
    { amount: 0 },
    { amount: 0.000000001 },
    { expiry: null },
    { expiry: new Date(0) },
    { code: ' a ' },
    { code: 'space here' },
    { code: '1234567890123456789012345' },
    { max_claims: 0 },
    { max_claims: 1.25 },
    { max_claims: 1000001 },
    { max_account_age_days: 0 },
    { max_account_age_days: 366 },
  ]) {
    expect(schema.safeParse({ ...data, ...bad }).success).toBe(false)
  }
})

test('single-use issuance accepts up to 1000 whole codes', () => {
  const schema = getRedemptionFormSchema(i18n.t)
  const data = {
    name: 'batch',
    quota_dollars: 0.5,
    expired_time: null,
    count: 1000,
  }
  expect(schema.safeParse(data).success).toBe(true)
  for (const count of [0, 1.5, 1001]) {
    expect(schema.safeParse({ ...data, count }).success).toBe(false)
  }
})

test('shared-code creation requires a future expiry before any request', async () => {
  const post = vi.spyOn(api, 'post')
  render(<PromoDrawer open onOpenChange={vi.fn()} onCreated={vi.fn()} />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Promo code' }), {
    target: { value: 'kursk' },
  })
  fireEvent.change(
    screen.getByRole('spinbutton', { name: /Bonus per account/ }),
    { target: { value: '0.5' } }
  )
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Create promo code' }))
  await waitFor(() =>
    expect(
      screen.getByText('Choose a future expiration time.')
    ).toBeInTheDocument()
  )
  expect(post).not.toHaveBeenCalled()
})
