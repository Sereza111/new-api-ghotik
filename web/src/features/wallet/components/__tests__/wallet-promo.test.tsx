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
import { afterEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { WalletPromo } from '../wallet-promo'

afterEach(() => vi.restoreAllMocks())

test('a shared link only prefills the code until an explicit submit', async () => {
  const refresh = vi.fn().mockResolvedValue(undefined)
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ data: { success: true, data: 250000 } })
  render(
    <WalletPromo initialPromo='kursk' loading={false} onRedeemed={refresh} />
  )
  const code = screen.getByRole('textbox', { name: 'Promo code' })
  expect(code).toHaveValue('kursk')
  expect(post).not.toHaveBeenCalled()
  fireEvent.change(code, { target: { value: '  KURSK ' } })
  await userEvent.setup().type(code, '{Enter}')
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(post).toHaveBeenCalledExactlyOnceWith('/api/user/topup', {
    key: 'KURSK',
  })
  expect(code).toHaveValue('')
  expect(screen.getByRole('button', { name: 'Activate' })).toBeDisabled()
})

test('a failed redemption keeps the original code and balance', async () => {
  const refresh = vi.fn()
  vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: false, message: 'Redemption failed' },
  })
  render(<WalletPromo loading={false} onRedeemed={refresh} />)
  const code = screen.getByRole('textbox')
  const key = '12345678901234567890123456789012'
  fireEvent.change(code, { target: { value: key } })
  await userEvent
    .setup()
    .click(screen.getByRole('button', { name: 'Activate' }))
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/api/user/topup', { key })
  expect(refresh).not.toHaveBeenCalled()
  expect(code).toHaveValue(key)
})

test('a disabled wallet does not render the activation form', () => {
  render(
    <WalletPromo
      initialPromo='kursk'
      loading={false}
      enabled={false}
      onRedeemed={vi.fn()}
    />
  )
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Activate' })
  ).not.toBeInTheDocument()
})
