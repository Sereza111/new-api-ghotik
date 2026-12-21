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
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { ServiceStatus } from '../index'

const useStatusMock = vi.fn()
const usePricingDataMock = vi.fn()
const useQueryMock = vi.fn()

vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: { queryKey: string[] }) => useQueryMock(options),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, values?: { count?: number; total?: number }) => {
      if (!values) return key
      return key
        .replace('{{count}}', String(values.count))
        .replace('{{total}}', String(values.total))
    },
  }),
}))

vi.mock('@/components/layout/components/public-layout', () => ({
  PublicLayout: (props: { children: React.ReactNode }) => props.children,
}))

vi.mock('@/components/page-transition', () => ({
  PageTransition: (props: { children: React.ReactNode }) => props.children,
}))

vi.mock('@/hooks/use-status', () => ({
  useStatus: () => useStatusMock(),
}))

vi.mock('@/features/pricing/hooks/use-pricing-data', () => ({
  usePricingData: () => usePricingDataMock(),
}))

describe('ServiceStatus', () => {
  beforeEach(() => {
    useStatusMock.mockReturnValue({ loading: false, error: null })
    usePricingDataMock.mockReturnValue({
      isLoading: false,
      error: null,
      models: [
        {
          model_name: 'gpt-5.6-sol',
          vendor_name: 'OpenAI',
        },
        {
          model_name: 'gpt-5.6-terra',
          vendor_name: 'OpenAI',
        },
      ],
    })
    useQueryMock.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[0] === 'perf-metrics-summary') {
        return {
          isLoading: false,
          error: null,
          data: {
            data: {
              window_end: Date.parse('2026-12-15T21:15:00Z') / 1000,
              models: [
                {
                  model_name: 'gpt-5.6-sol',
                  avg_latency_ms: 20_300,
                  success_rate: 100,
                  avg_tps: 35.44,
                  recent_success_series: [
                    {
                      ts: Date.parse('2026-12-15T21:00:00Z') / 1000,
                      success_rate: 0,
                    },
                    {
                      ts: Date.parse('2026-12-15T19:00:00Z') / 1000,
                      success_rate: 100,
                    },
                    {
                      ts: Date.parse('2026-12-14T21:00:00Z') / 1000,
                      success_rate: 83,
                    },
                  ],
                },
              ],
            },
          },
        }
      }
      return {
        isLoading: false,
        error: null,
        data: { data: [] },
      }
    })
  })

  test('shows measured performance and distinguishes models without traffic', () => {
    render(<ServiceStatus />)

    expect(screen.getByRole('status')).toHaveTextContent('Gateway operational')
    expect(
      screen.queryByText('All systems operational')
    ).not.toBeInTheDocument()
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    expect(screen.getAllByText('100.00%').length).toBeGreaterThan(0)
    expect(screen.getAllByText('20.30s').length).toBeGreaterThan(0)
    expect(screen.getAllByText('No recent traffic').length).toBeGreaterThan(1)
  })

  test('shows a pending gateway check and reports a failed check without losing the model data', () => {
    useStatusMock.mockReturnValue({ loading: true, error: null })
    const { rerender } = render(<ServiceStatus />)
    expect(screen.getByRole('status')).toHaveTextContent('Checking connection')
    expect(screen.queryByText('Gateway operational')).not.toBeInTheDocument()

    useStatusMock.mockReturnValue({
      loading: false,
      error: new Error('offline'),
    })
    rerender(<ServiceStatus />)
    expect(screen.getByRole('status')).toHaveTextContent('Gateway unavailable')
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
  })

  test('identifies the failed catalog request', () => {
    usePricingDataMock.mockReturnValue({
      isLoading: false,
      error: new Error('offline'),
      models: [],
    })

    render(<ServiceStatus />)

    expect(screen.getByText('Failed to fetch the catalog')).toBeInTheDocument()
  })

  test('aligns 24 hourly cells across midnight and retains missing hours', () => {
    render(<ServiceStatus />)

    const timelines = screen.getAllByRole('group', {
      name: /Recent success rates/,
    })
    expect(timelines).toHaveLength(2)
    const hours = within(timelines[0]).getAllByRole('button')
    expect(hours).toHaveLength(24)
    expect(hours[20]).toHaveAccessibleName(/No recent traffic/)
    expect(hours[21]).toHaveAccessibleName(/100\.00%/)
    expect(hours[22]).toHaveAccessibleName(/No recent traffic/)
    expect(hours[23]).toHaveAccessibleName(/0\.00%/)
    expect(hours[23]).toHaveAttribute('aria-current', 'time')
    expect(hours[23]).toHaveAccessibleName(/00:00/)
    expect(within(timelines[1]).getAllByRole('button')).toHaveLength(24)

    act(() => hours[23].focus())
    fireEvent.keyDown(hours[23], { key: 'ArrowLeft' })
    expect(hours[22]).toHaveFocus()
    expect(hours[22]).toHaveAttribute('tabindex', '0')
    fireEvent.keyDown(hours[22], { key: 'Home' })
    expect(hours[0]).toHaveFocus()
    fireEvent.keyDown(hours[0], { key: 'End' })
    expect(hours[23]).toHaveFocus()
    fireEvent.pointerEnter(hours[21])
    expect(timelines[0]).toHaveTextContent('100.00%')
    fireEvent.pointerLeave(timelines[0])
    expect(timelines[0]).toHaveTextContent(/· 0\.00%/)
  })

  test('advances the Moscow clock and changes the sky at dawn without navigation', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-12-15T02:59:59Z'))
      const { container, unmount } = render(<ServiceStatus />)
      const clock = screen.getByLabelText('Current time')
      const sky = container.querySelector('header')
      expect(clock).toHaveTextContent('05:59:59')
      expect(sky).toHaveAttribute('data-phase', 'night')
      act(() => vi.advanceTimersByTime(1000))
      expect(clock).toHaveTextContent('06:00:00')
      expect(sky).toHaveAttribute('data-phase', 'dawn')
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  test('reports failed metric collection without presenting it as idle traffic', () => {
    useQueryMock.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[0] === 'perf-metrics-summary') {
        return { isLoading: false, error: new Error('offline') }
      }
      return { isLoading: false, data: { data: [] } }
    })

    render(<ServiceStatus />)

    expect(screen.getAllByText('Metrics unavailable').length).toBeGreaterThan(0)
    expect(screen.getAllByText('No recent traffic')).toHaveLength(1)
    expect(screen.queryByText('Last updated')).not.toBeInTheDocument()
  })

  test('renders configured historical uptime monitors when available', () => {
    useQueryMock.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[0] === 'perf-metrics-summary') {
        return {
          isLoading: false,
          error: null,
          data: { data: { models: [] } },
        }
      }
      return {
        isLoading: false,
        error: null,
        data: {
          data: [
            {
              categoryName: 'Core',
              monitors: [
                {
                  name: 'Gateway',
                  group: 'Public API',
                  status: 1,
                  uptime: 0.995,
                },
              ],
            },
          ],
        },
      }
    })

    render(<ServiceStatus />)

    expect(screen.getByText('Gateway')).toBeInTheDocument()
    expect(screen.getByText('99.50%')).toBeInTheDocument()
  })
})
