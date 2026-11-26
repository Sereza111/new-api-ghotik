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
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ThemeProvider } from '@/context/theme-provider'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { DEFAULT_DASHBOARD_CHART_PREFERENCES } from '../../../constants'
import type { DashboardFilters } from '../../../types'
import { ModelAnalytics } from '../model-analytics'

// jsdom has no canvas renderer; the chart selection and data path are real.
vi.mock('@visactor/react-vchart', () => ({
  VChart: () => <canvas />,
}))

const filters = {
  start_timestamp: new Date('2026-11-22T00:00:00Z'),
  end_timestamp: new Date('2026-11-23T00:00:00Z'),
  time_granularity: 'day',
} as const

let client: QueryClient

beforeEach(() => {
  useAuthStore.getState().auth.setUser({
    id: 1,
    username: 'dashboard-user',
    role: 1,
    quota: 1000000,
    used_quota: 1000,
    request_count: 1,
  })
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
})

afterEach(() => {
  client.clear()
  useAuthStore.setState(useAuthStore.getInitialState(), true)
})

function renderAnalytics() {
  const view = (activeFilters: DashboardFilters) => (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <ModelAnalytics
          filters={activeFilters}
          preferences={DEFAULT_DASHBOARD_CHART_PREFERENCES}
        />
      </ThemeProvider>
    </QueryClientProvider>
  )
  const result = render(view(filters))
  return {
    changeFilters: (activeFilters: DashboardFilters) =>
      result.rerender(view(activeFilters)),
  }
}

describe('model analytics workspace', () => {
  it('switches the selected chart on an empty range without requesting the range again', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      data: { success: true, data: [] },
    })
    const user = userEvent.setup()
    renderAnalytics()

    expect(await screen.findByText('No data available')).toBeVisible()
    expect(
      screen.getByRole('tab', { name: 'Quota Distribution', selected: true })
    ).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'Model Call Analytics' }))

    expect(
      screen.getByRole('tab', { name: 'Model Call Analytics', selected: true })
    ).toBeVisible()
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
    expect(
      within(screen.getByRole('tabpanel')).getByText('No data available')
    ).toBeVisible()
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith(
      '/api/data/self',
      expect.objectContaining({
        params: {
          start_timestamp: 1_795_305_600,
          end_timestamp: 1_795_392_000,
          default_time: 'day',
        },
        signal: expect.any(AbortSignal),
      })
    )
  })

  it('shows a retry when the server rejects the request and recovers on success', async () => {
    vi.spyOn(api, 'get')
      .mockResolvedValueOnce({
        data: { success: false, message: 'unavailable' },
      })
      .mockResolvedValueOnce({ data: { success: true, data: [] } })
    const user = userEvent.setup()
    renderAnalytics()

    expect(await screen.findByText('Failed to load')).toBeVisible()
    expect(screen.queryByText('No data available')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('No data available')).toBeVisible()
  })

  it('cancels a pending range when the filters change', async () => {
    const get = vi.spyOn(api, 'get')
    get
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({ data: { success: true, data: [] } })
    const { changeFilters } = renderAnalytics()

    const signal = get.mock.calls[0][1]?.signal
    expect(signal?.aborted).toBe(false)

    changeFilters({
      ...filters,
      start_timestamp: new Date('2026-11-21T00:00:00Z'),
    })

    expect(await screen.findByText('No data available')).toBeVisible()
    expect(signal?.aborted).toBe(true)
    expect(get).toHaveBeenCalledTimes(2)
  })

  it('keeps the chart type after switching between model and quota charts', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({
      data: {
        success: true,
        data: [
          {
            created_at: 1_795_309_200,
            model_name: 'gpt-4o-mini',
            count: 2,
            quota: 5000,
          },
        ],
      },
    })
    const user = userEvent.setup()
    renderAnalytics()

    await user.click(await screen.findByRole('button', { name: 'Area Chart' }))
    expect(
      screen.getByRole('button', { name: 'Area Chart', pressed: true })
    ).toBeVisible()

    await user.click(screen.getByRole('tab', { name: 'Model Call Analytics' }))
    expect(
      await screen.findByRole('button', { name: 'Call Trend' })
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Area Chart' })).toBeNull()

    await user.click(screen.getByRole('tab', { name: 'Quota Distribution' }))
    expect(
      await screen.findByRole('button', { name: 'Area Chart', pressed: true })
    ).toBeVisible()
  })
})
