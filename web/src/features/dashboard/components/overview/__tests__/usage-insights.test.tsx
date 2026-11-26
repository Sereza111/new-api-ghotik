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
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { UsageInsights } from '../usage-insights'

const apiMock = vi.hoisted(() => ({
  usage: vi.fn(),
  pricing: vi.fn(),
}))

vi.mock('@/features/dashboard/api', () => ({
  getUserUsageSummary: apiMock.usage,
}))

vi.mock('@/features/pricing/api', () => ({
  getPricing: apiMock.pricing,
}))

vi.mock('@/hooks/use-system-config', () => ({
  useSystemConfig: () => ({ currency: { quotaPerUnit: 500_000 } }),
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (
    selector: (value: { auth: { user: { id: number } } }) => unknown
  ) => selector({ auth: { user: { id: 17 } } }),
}))

const usageResponse = {
  success: true,
  data: [
    {
      model_name: 'gpt-test',
      request_count: 3,
      prompt_tokens: 1_000_000,
      completion_tokens: 100_000,
      quota: 500_000,
      cache_tokens: 300_000,
    },
  ],
}
const pricingResponse = {
  success: true,
  data: [
    {
      model_name: 'gpt-test',
      quota_type: 0,
      reference_price: { input_usd: 2, output_usd: 5 },
    },
  ],
  vendors: [],
  group_ratio: {},
  usable_group: {},
  supported_endpoint: {},
  auto_groups: [],
}
const queryClients: QueryClient[] = []

function renderUsageInsights() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  queryClients.push(queryClient)
  render(
    <QueryClientProvider client={queryClient}>
      <UsageInsights />
    </QueryClientProvider>
  )
}

beforeEach(() => {
  apiMock.usage.mockReset().mockResolvedValue(usageResponse)
  apiMock.pricing.mockReset().mockResolvedValue(pricingResponse)
})

afterEach(() => {
  for (const queryClient of queryClients) queryClient.clear()
  queryClients.length = 0
})

describe('UsageInsights', () => {
  test('retains real usage and retries only pricing after the catalog request fails', async () => {
    apiMock.pricing
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(pricingResponse)

    renderUsageInsights()

    const cost = within(
      await screen.findByRole('region', { name: 'Official provider price' })
    )
    expect(screen.getByText('Tokens read from cache')).toBeVisible()
    expect(await cost.findByText('Failed to load')).toBeVisible()
    expect(cost.queryByText('Estimated savings')).not.toBeInTheDocument()

    fireEvent.click(cost.getByRole('button', { name: 'Retry' }))

    expect(await cost.findByText('Estimated savings')).toBeVisible()
    expect(apiMock.usage).toHaveBeenCalledTimes(1)
  })

  test('treats an HTTP 200 failure payload as an error', async () => {
    apiMock.usage.mockResolvedValue({ success: false, data: [] })

    renderUsageInsights()

    expect(await screen.findByText('Failed to load')).toBeVisible()
    expect(
      screen.queryByRole('region', { name: 'Official provider price' })
    ).not.toBeInTheDocument()

    apiMock.usage.mockResolvedValueOnce(usageResponse)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Estimated savings')).toBeVisible()
  })
})
