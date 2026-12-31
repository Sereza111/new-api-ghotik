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
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { sendPasswordResetEmail } from '@/features/auth/api'

import { ForgotPasswordForm } from '../forgot-password-form'

vi.mock('@/features/auth/api', () => ({ sendPasswordResetEmail: vi.fn() }))
vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({
    status: { turnstile_check: true, turnstile_site_key: 'site' },
  }),
}))
vi.mock('@/lib/handle-server-error', () => ({ handleServerError: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

test('reset requires a fresh Cloudflare check after expiry and after a rejected request', async () => {
  const user = userEvent.setup()
  const widgets: {
    callback: (token: string) => void
    'expired-callback': () => void
  }[] = []
  vi.stubGlobal('turnstile', {
    render: (_node: HTMLElement, widget: (typeof widgets)[number]) => {
      widgets.push(widget)
      return String(widgets.length)
    },
    remove: vi.fn(),
  })
  vi.mocked(sendPasswordResetEmail).mockResolvedValue({
    success: false,
    message: 'Unavailable',
  })
  render(<ForgotPasswordForm />)
  const submit = screen.getByRole('button', { name: 'Send reset email' })
  await user.type(
    screen.getByPlaceholderText('name@example.com'),
    'test@example.com'
  )
  expect(submit).toBeDisabled()
  act(() => widgets[0].callback('expired-proof'))
  expect(submit).toBeEnabled()
  act(() => widgets[0]['expired-callback']())
  expect(submit).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  act(() => widgets[1].callback('fresh-proof'))
  await user.click(submit)
  await waitFor(() => expect(widgets).toHaveLength(3))
  expect(sendPasswordResetEmail).toHaveBeenCalledExactlyOnceWith(
    'test@example.com',
    'fresh-proof'
  )
  expect(submit).toBeDisabled()
  act(() => widgets[1].callback('replayed-proof'))
  expect(submit).toBeDisabled()
  act(() => widgets[2].callback('next-proof'))
  expect(submit).toBeEnabled()
})
