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
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'

import { useAuthStore } from '@/stores/auth-store'

import { ReferralSummary } from '../components/referral-summary'
import type { ReferralOverview } from '../types'

const campaign = {
  telegram_channel_bonus_enabled: true,
  telegram_bot_name: '@TestBonusBot',
  telegram_channel_url: 'https://t.me/TestChannel',
}

const overview: ReferralOverview = {
  referral_code: 'member-test',
  membership_card_number: '4815162342000001',
  registered_count: 9,
  qualified_count: 7,
  available_quota: 500000,
  pending_quota: 0,
  lifetime_quota: 500000,
  channel_reward_quota: 500000,
  invitee_reward_quota: 500000,
  qualification_days: 30,
  topup_reward_percent: 5,
  level: {
    code: 'bronze',
    name: 'Bronze',
    current_threshold: 5,
    next_threshold: 25,
    progress_percent: 10,
    topup_fee_discount_percent: 1,
  },
}

describe('referral membership', () => {
  test('renders the member number as four stable groups without replacing the referral code', () => {
    render(
      <ReferralSummary
        overview={overview}
        status={campaign}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled={false}
      />
    )

    expect(screen.getByText('4815 1623 4200 0001')).toBeInTheDocument()
    expect(screen.getByText('member-test')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /for you \+ .* for your friend/ })
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Rewards are credited only after 30 days of uninterrupted Telegram subscription.'
      )
    ).toBeInTheDocument()
  })

  test('tracks pointer light and returns the card to rest when the pointer leaves', async () => {
    const matchMedia = window.matchMedia
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      ...matchMedia(query),
      matches:
        query.includes('pointer: fine') && query.includes('no-preference'),
    }))
    render(
      <ReferralSummary
        overview={overview}
        status={campaign}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled={false}
      />
    )

    const card = screen.getByLabelText('Bronze membership card')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
      x: 100,
      y: 50,
      top: 50,
      right: 300,
      bottom: 150,
      left: 100,
      width: 200,
      height: 100,
      toJSON: () => ({}),
    })

    fireEvent.pointerMove(card, {
      pointerType: 'mouse',
      clientX: 150,
      clientY: 75,
    })
    await waitFor(() => {
      expect(card.style.getPropertyValue('--referral-card-glare-x')).toBe('25%')
    })
    expect(
      Number.parseFloat(card.style.getPropertyValue('--referral-card-rotate-y'))
    ).toBeLessThan(0)

    fireEvent.pointerLeave(card)
    expect(card.style.getPropertyValue('--referral-card-rotate-y')).toBe('')
    expect(card.style.getPropertyValue('--referral-card-glare-x')).toBe('')
  })

  test('keeps the face static when motion is reduced', () => {
    render(
      <ReferralSummary
        overview={overview}
        status={campaign}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled={false}
      />
    )
    const card = screen.getByLabelText('Bronze membership card')
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 200, 100)
    )
    vi.useFakeTimers()
    try {
      fireEvent.pointerMove(card, {
        pointerType: 'mouse',
        clientX: 150,
        clientY: 75,
      })
      vi.runOnlyPendingTimers()
      expect(card.style.getPropertyValue('--referral-card-glare-x')).toBe('')
      expect(within(card).getByText('4815 1623 4200 0001')).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })

  test('shows current and future levels with the next target supplied by the server', () => {
    render(
      <ReferralSummary
        overview={overview}
        status={campaign}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled={false}
      />
    )

    const levels = screen.getByRole('list', { name: 'Referral levels' })
    expect(within(levels).getAllByRole('listitem')).toHaveLength(4)
    expect(
      within(levels).getByText('Your current level').closest('li')
    ).toHaveAttribute('aria-current', 'step')
    expect(
      screen.getByText('18 more qualified referrals to the next level')
    ).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '10'
    )
  })

  test('keeps the highest level complete without presenting a nonexistent next target', () => {
    render(
      <ReferralSummary
        overview={{
          ...overview,
          level: {
            ...overview.level,
            code: 'gold',
            name: 'Gold',
            next_threshold: null,
            progress_percent: 100,
          },
        }}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled={false}
      />
    )

    expect(
      screen.getByText('Highest referral level reached')
    ).toBeInTheDocument()
    expect(
      screen.queryByText(/more qualified referrals to the next level/)
    ).not.toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '100'
    )
  })

  test('makes balance transfer available only when rewards can be transferred', () => {
    const transfer = vi.fn()
    const props = {
      overview,
      referralLink: 'https://example.com/sign-up?aff=member-test',
      onTransfer: transfer,
    }
    const { rerender } = render(<ReferralSummary {...props} transferDisabled />)
    const button = screen.getByRole('button', { name: 'Transfer to Balance' })
    expect(button).toBeDisabled()
    rerender(<ReferralSummary {...props} transferDisabled={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Transfer to Balance' }))
    expect(transfer).toHaveBeenCalledOnce()
  })

  test('opens the official bot directly on the bonus verification step', () => {
    useAuthStore.getState().auth.setUser({
      id: 7,
      role: 1,
      username: 'invitee',
      inviter_id: 1,
      telegram_id: '42',
    })
    render(
      <ReferralSummary
        overview={overview}
        status={campaign}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled={false}
      />
    )

    expect(
      screen.getByRole('link', { name: 'Check bonus in Telegram' })
    ).toHaveAttribute('href', 'https://t.me/TestBonusBot?start=bonus')
    expect(
      screen.getByRole('link', { name: 'Telegram channel' })
    ).toHaveAttribute('href', 'https://t.me/TestChannel')
  })

  test('hides the inactive subscription offer and keeps referrals available', () => {
    render(
      <ReferralSummary
        overview={overview}
        status={{ ...campaign, telegram_channel_bonus_enabled: false }}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled
      />
    )
    expect(screen.queryByText('Referral offer')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Check bonus in Telegram' })
    ).not.toBeInTheDocument()
    expect(screen.getByText('Your referral link')).toBeVisible()
  })

  test('keeps an unknown server level visible without inventing its position in the ladder', () => {
    render(
      <ReferralSummary
        overview={{
          ...overview,
          level: { ...overview.level, code: 'platinum', name: 'Platinum' },
        }}
        referralLink='https://example.com/sign-up?aff=member-test'
        onTransfer={vi.fn()}
        transferDisabled={false}
      />
    )

    expect(
      screen.getByRole('heading', { name: 'Platinum' })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('list', { name: 'Referral levels' })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '10'
    )
  })
})
