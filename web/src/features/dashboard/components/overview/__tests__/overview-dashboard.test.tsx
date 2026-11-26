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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { useAuthStore } from '@/stores/auth-store'

import { OverviewDashboard } from '../overview-dashboard'

const statusMock = vi.fn()
vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({ status: statusMock() }),
}))

const dashboardVisibilityMock = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}))

function renderDashboard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <OverviewDashboard />
    </QueryClientProvider>
  )
}

vi.mock('@/features/dashboard/hooks/use-status-data', () => ({
  useApiInfo: () => ({ items: [] }),
  useDashboardContentVisibility: () => dashboardVisibilityMock(),
}))

vi.mock('../summary-cards', () => ({
  SummaryCards: () => <section aria-label='usage-summary' />,
}))

vi.mock('../announcements-panel', () => ({
  AnnouncementsPanel: () => <section aria-label='announcements' />,
}))

vi.mock('../usage-insights', () => ({
  UsageInsights: () => <section aria-label='usage-insights' />,
}))

describe('OverviewDashboard', () => {
  beforeEach(() => {
    dashboardVisibilityMock.mockReturnValue({ announcements: true })
    statusMock.mockReturnValue(null)
    useAuthStore.getState().auth.setUser(null)
  })

  test.each([
    { inviter: 9, telegram: '', binding: true, bonus: true },
    { inviter: 9, telegram: '42', binding: false, bonus: true },
    { inviter: 0, telegram: '', binding: false, bonus: false },
  ])(
    'shows the channel and account-specific Telegram actions for $inviter / $telegram',
    (row) => {
      statusMock.mockReturnValue({
        telegram_channel_bonus_enabled: true,
        telegram_oauth: true,
        telegram_bot_name: '@ExampleBot',
        telegram_channel_url: 'https://t.me/ExampleChannel',
      })
      useAuthStore
        .getState()
        .auth.setUser({
          id: 7,
          username: 'example',
          role: 1,
          inviter_id: row.inviter,
          telegram_id: row.telegram,
        })
      renderDashboard()
      expect(
        screen.getByRole('link', { name: 'Telegram channel' })
      ).toHaveAttribute('href', 'https://t.me/ExampleChannel')
      expect(
        screen.getByRole('link', { name: 'Referral Program' })
      ).toHaveAttribute('href', '/referral')
      const bindingLink = screen.queryByRole('link', {
        name: 'Bind Telegram Account',
      })
      if (row.binding) expect(bindingLink).toHaveAttribute('href', '/security')
      else expect(bindingLink).not.toBeInTheDocument()
      const bot = screen.getByRole('link', {
        name: row.bonus ? 'Check bonus in Telegram' : 'Open Telegram bot',
      })
      expect(bot).toHaveAttribute(
        'href',
        row.bonus
          ? 'https://t.me/ExampleBot?start=bonus'
          : 'https://t.me/ExampleBot'
      )
    }
  )

  test('omits invalid Telegram addresses', () => {
    statusMock.mockReturnValue({
      telegram_channel_bonus_enabled: true,
      telegram_bot_name: 'bad/handle',
      telegram_channel_url: 'https://t.me.evil.com/example',
    })
    renderDashboard()
    expect(
      screen.queryByRole('link', { name: 'Telegram channel' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Check bonus in Telegram' })
    ).not.toBeInTheDocument()
  })

  test('keeps announcements out of the initial view and opens them on selection', async () => {
    const user = userEvent.setup()
    renderDashboard()

    expect(screen.getByRole('region', { name: 'usage-summary' })).toBeVisible()
    expect(
      screen.queryByRole('region', { name: 'announcements' })
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Service Status' }))
    expect(
      await screen.findByRole('region', { name: 'announcements' })
    ).toBeVisible()
    expect(
      screen.queryByRole('region', { name: 'usage-summary' })
    ).not.toBeInTheDocument()
  })

  test('keeps the usage summary focused when announcements are disabled', () => {
    dashboardVisibilityMock.mockReturnValue({ announcements: false })

    renderDashboard()

    expect(screen.getByRole('region', { name: 'usage-summary' })).toBeVisible()
    expect(
      screen.queryByRole('tab', { name: 'Service Status' })
    ).not.toBeInTheDocument()
  })

  test('opens the official price comparison with the keyboard', async () => {
    const user = userEvent.setup()
    renderDashboard()

    const usageTab = screen.getByRole('tab', { name: 'Usage' })
    expect(usageTab).toHaveAttribute('aria-selected', 'true')
    expect(
      screen.queryByRole('region', { name: 'usage-insights' })
    ).not.toBeInTheDocument()
    usageTab.focus()
    await user.keyboard('{ArrowRight}{Enter}')
    expect(screen.getByRole('tab', { name: 'Official price' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(
      await screen.findByRole('region', { name: 'usage-insights' })
    ).toBeVisible()
  })
})
