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
import userEvent from '@testing-library/user-event'
import type { ComponentProps, PropsWithChildren } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { useConnectionTour } from '@/features/onboarding/store'
import { useAuthStore } from '@/stores/auth-store'

import { Docs } from '../index'

const navigate = vi.hoisted(() => vi.fn())

vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({ status: { server_address: 'https://api.example.test' } }),
}))

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  Link: (props: PropsWithChildren<{ to: string } & ComponentProps<'a'>>) => (
    <a
      href={props.to}
      onClick={(event) => {
        event.preventDefault()
        props.onClick?.(event)
      }}
    >
      {props.children}
    </a>
  ),
}))

vi.mock('@/components/layout/components/public-layout', () => ({
  PublicLayout: (props: PropsWithChildren) => <div>{props.children}</div>,
}))

vi.mock('@/components/page-transition', () => ({
  PageTransition: (props: PropsWithChildren<{ className?: string }>) => (
    <main className={props.className}>{props.children}</main>
  ),
}))

describe('Codex platform guides', () => {
  it('explains manual connection without requiring an automatic import tool', () => {
    render(<Docs />)
    const quickstart = screen.getByRole('region', {
      name: 'First connection, step by step',
    })
    expect(
      within(quickstart).getByText(
        'Click Connect beside your key to open the manual setup instructions.'
      )
    ).toBeVisible()
    expect(
      within(quickstart).getByRole('heading', {
        name: 'Configure your application',
      })
    ).toBeVisible()
    expect(quickstart).not.toHaveTextContent('CC Switch')
  })

  it('previews manual setup before sign-in and lets readers jump between files', async () => {
    const user = userEvent.setup()
    render(<Docs />)
    const start = screen.getByRole('button', {
      name: 'Start interactive tutorial',
    })
    await user.click(start)
    const preview = within(
      await screen.findByRole('dialog', { name: 'Manual connection to Codex' })
    )
    expect(preview.getByRole('button', { name: 'Back' })).toBeDisabled()
    expect(preview.queryByRole('button', { name: 'Set up my key' })).toBeNull()
    await user.click(preview.getByRole('button', { name: 'Create API Key' }))
    await user.click(preview.getByRole('button', { name: 'Next' }))
    await user.click(preview.getByRole('button', { name: 'macOS / Linux' }))
    expect(preview.getByText('~/.codex/config.toml')).toBeVisible()
    await user.click(preview.getByRole('button', { name: 'auth.json' }))
    expect(preview.getByText('~/.codex/auth.json')).toBeVisible()
    expect(preview.getByText(/"OPENAI_API_KEY"/)).toBeVisible()
    await user.click(preview.getByRole('button', { name: 'Next' }))
    expect(preview.getByText('OK')).toBeVisible()
    await user.click(preview.getByRole('button', { name: 'Back' }))
    expect(preview.getByText('~/.codex/auth.json')).toBeVisible()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(start)
    expect(
      within(await screen.findByRole('dialog')).getByText('Step 1 of 5')
    ).toBeVisible()
  })

  it('only starts real setup when the signed-in reader selects their own key', async () => {
    const { auth } = useAuthStore.getState()
    auth.setUser({ id: 908, username: 'reader', role: 1 })
    try {
      const user = userEvent.setup()
      render(<Docs />)
      await user.click(
        screen.getByRole('button', { name: 'Start interactive tutorial' })
      )
      const preview = within(await screen.findByRole('dialog'))
      await user.click(
        preview.getByRole('button', { name: 'Skip to the test request' })
      )
      expect(useConnectionTour.getState().phase).toBe('idle')
      expect(navigate).not.toHaveBeenCalled()
      await user.click(preview.getByRole('button', { name: 'Set up my key' }))
      expect(navigate).toHaveBeenCalledWith({ to: '/keys' })
      expect(useConnectionTour.getState()).toMatchObject({
        userId: 908,
        phase: 'keys',
      })
    } finally {
      auth.setUser(null)
      useConnectionTour.getState().initialize(null, undefined, 0)
      navigate.mockClear()
    }
  })

  it('switches from Windows paths to the macOS and Linux setup', async () => {
    const user = userEvent.setup()
    render(<Docs />)

    const windowsTab = screen.getByRole('tab', { name: 'Windows' })
    expect(windowsTab).toHaveAttribute('aria-selected', 'true')
    expect(
      within(screen.getByRole('tabpanel', { name: 'Windows' })).getByText(
        /model_provider = "vl_api"/
      )
    ).toBeInTheDocument()

    const unixTab = screen.getByRole('tab', { name: 'macOS / Linux' })
    await user.click(unixTab)

    expect(unixTab).toHaveAttribute('aria-selected', 'true')
    const unixPanel = screen.getByRole('tabpanel', { name: 'macOS / Linux' })
    expect(within(unixPanel).getByText('~/.codex/config.toml')).toBeVisible()
    expect(
      within(unixPanel).queryByText(/windows_wsl_setup_acknowledged/)
    ).toBeNull()
  })
})
