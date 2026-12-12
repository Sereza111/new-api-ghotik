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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'

import { pricingOptions } from '@/features/model-pricing/pricing'
import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { RatioSettingsCard } from '../ratio-settings-card'

const initialReferences = {
  'gpt-5.6-sol': { input_usd: 4, output_usd: 20 },
  'gpt-6.2-sol': { input_usd: 2, output_usd: 10 },
}
const editedReferences = {
  ...initialReferences,
  'gpt-5.6-sol': { input_usd: 5, output_usd: 30 },
  'gpt-6.3-astra': { input_usd: 8, output_usd: 40 },
}
let client: QueryClient | undefined

afterEach(() => {
  cleanup()
  client?.clear()
  useAuthStore.getState().auth.setUser(null)
  vi.restoreAllMocks()
})

async function openReferenceEditor() {
  useAuthStore
    .getState()
    .auth.setUser({ id: 1, username: 'admin', role: ROLE.SUPER_ADMIN })
  const modelDefaults = {
    ModelPrice: '{}',
    ModelReferencePrice: JSON.stringify(initialReferences),
    ModelRatio: '{"gpt-5.6-sol":0.08}',
    CacheRatio: '{}',
    CreateCacheRatio: '{}',
    CompletionRatio: '{}',
    ImageRatio: '{}',
    AudioRatio: '{}',
    AudioCompletionRatio: '{}',
    ExposeRatioEnabled: false,
    BillingMode: '{}',
    BillingExpr: '{}',
    PluginBillingExpr: '{}',
  }
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data:
        url === '/api/option/model_pricing'
          ? {
              entries: [],
              options: pricingOptions(modelDefaults),
              empty_version: 'empty',
            }
          : [],
    },
  }))
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <RatioSettingsCard
        modelDefaults={modelDefaults}
        groupDefaults={{
          GroupRatio: '{}',
          TopupGroupRatio: '{}',
          UserUsableGroups: '{}',
          GroupGroupRatio: '{}',
          AutoGroups: '[]',
          MaxTokenAutoGroups: 1,
          DefaultUseAutoGroup: false,
          GroupSpecialUsableGroup: '{}',
        }}
        toolPricesDefault='{}'
        visibleTabs={['models']}
      />
    </QueryClientProvider>
  )
  const user = userEvent.setup()
  await user.click(
    await screen.findByRole('button', { name: 'Switch to JSON' })
  )
  const editor = screen.getByRole('textbox', { name: 'Model regular prices' })
  await waitFor(() =>
    expect(editor).toHaveValue(JSON.stringify(initialReferences, null, 2))
  )
  return {
    user,
    editor,
    save: screen.getByRole('button', { name: 'Save model prices' }),
  }
}

it('saves reference-only JSON edits without sending a billing change', async () => {
  const put = vi
    .spyOn(api, 'put')
    .mockResolvedValue({ data: { success: true } })
  const patch = vi
    .spyOn(api, 'patch')
    .mockResolvedValue({ data: { success: true } })
  const success = vi.spyOn(toast, 'success')
  const { user, editor, save } = await openReferenceEditor()
  fireEvent.input(editor, {
    target: { value: JSON.stringify(editedReferences, null, 2) },
  })

  await user.click(save)

  await waitFor(() =>
    expect(success).toHaveBeenCalledWith('Model pricing saved')
  )
  expect(put).toHaveBeenCalledExactlyOnceWith('/api/option/', {
    key: 'ModelReferencePrice',
    value: JSON.stringify(editedReferences),
  })
  expect(patch).not.toHaveBeenCalled()
})

it('keeps the draft and defers billing changes if the reference save fails', async () => {
  const put = vi
    .spyOn(api, 'put')
    .mockResolvedValueOnce({
      data: { success: false, message: 'Reference save failed' },
    })
    .mockResolvedValue({ data: { success: true } })
  const patch = vi
    .spyOn(api, 'patch')
    .mockResolvedValue({ data: { success: true } })
  const success = vi.spyOn(toast, 'success')
  const error = vi.spyOn(toast, 'error')
  const { user, editor, save } = await openReferenceEditor()
  const references = JSON.stringify(editedReferences, null, 2)
  fireEvent.input(editor, { target: { value: references } })
  fireEvent.input(screen.getByRole('textbox', { name: 'Model ratio' }), {
    target: { value: '{"gpt-5.6-sol":0.09}' },
  })

  await user.click(save)

  await waitFor(() =>
    expect(error).toHaveBeenCalledWith('Reference save failed')
  )
  expect(success).not.toHaveBeenCalled()
  expect(patch).not.toHaveBeenCalled()
  expect(editor).toHaveValue(references)

  await user.click(save)

  await waitFor(() =>
    expect(success).toHaveBeenCalledWith('Model pricing saved')
  )
  expect(put).toHaveBeenCalledTimes(2)
  expect(patch).toHaveBeenCalledExactlyOnceWith('/api/option/model_pricing', {
    changes: [
      {
        model_name: 'gpt-5.6-sol',
        expected_version: 'empty',
        pricing: { ModelRatio: 0.09 },
      },
    ],
  })
})
