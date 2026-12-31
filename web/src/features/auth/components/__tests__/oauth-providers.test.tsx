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
import { render, screen, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'

import { OAuthProviders } from '../oauth-providers'

const telegram = vi.hoisted(() => ({ pending: false }))

vi.mock('../../hooks/use-oauth-login', () => ({
  useOAuthLogin: () => ({
    isLoading: telegram.pending,
    isTelegramLoading: telegram.pending,
    githubButtonText: '',
    githubButtonDisabled: false,
    handleGitHubLogin: vi.fn(),
    handleDiscordLogin: vi.fn(),
    handleOIDCLogin: vi.fn(),
    handleLinuxDOLogin: vi.fn(),
    handleTelegramLogin: vi.fn(),
    handleCustomOAuthLogin: vi.fn(),
  }),
}))

describe('OAuth provider branding', () => {
  test('compact buttons retain accessible names and report Telegram progress', () => {
    const providers = (
      <OAuthProviders
        compact
        hideDivider
        status={{
          oidc_enabled: true,
          oidc_display_name: 'Google',
          telegram_oauth: true,
        }}
      />
    )
    const form = render(providers)
    const button = screen.getByRole('button', {
      name: 'Continue with Telegram',
    })
    expect(
      within(button).getByText('Telegram', { selector: 'span' })
    ).toBeVisible()
    const google = screen.getByRole('button', { name: 'Continue with Google' })
    expect(
      within(google).getByText('Google', { selector: 'span' })
    ).toBeVisible()
    expect(screen.queryByText('Or continue with')).toBeNull()
    telegram.pending = true
    try {
      form.rerender(<OAuthProviders {...providers.props} />)
      expect(button).toBeDisabled()
      expect(button).toHaveAttribute('aria-busy', 'true')
      expect(screen.getByText('Opening Telegram…')).toBeInTheDocument()
    } finally {
      telegram.pending = false
    }
  })

  test('shows the Google brand icon when Google is configured through OIDC', () => {
    render(
      <OAuthProviders
        status={{ oidc_enabled: true, oidc_display_name: 'Google' }}
      />
    )

    const googleButton = screen.getByRole('button', {
      name: 'Continue with Google',
    })

    expect(within(googleButton).getByTitle('Google')).toBeInTheDocument()
  })
})
