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
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { PublicHeader } from '../public-header'

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    to: string
  }) => <a href={to} {...props} />,
  useNavigate: () => vi.fn(),
  useRouterState: () => ({ location: { pathname: '/' } }),
}))

vi.mock('@/hooks/use-notifications', () => ({ useNotifications: () => ({}) }))
vi.mock('@/hooks/use-system-config', () => ({ useSystemConfig: () => ({}) }))
vi.mock('@/hooks/use-top-nav-links', () => ({ useTopNavLinks: () => [] }))

afterEach(() => vi.unstubAllGlobals())

test('groups full labels behind a keyboard-accessible menu when the header loses room and restores them when it widens', async () => {
  const user = userEvent.setup()
  let available = 670
  let notifyResize = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notifyResize = callback
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      const width = this.dataset.slot === 'public-nav-space' ? available : 540
      return new DOMRect(0, 0, width, 36)
    }
  )
  render(
    <PublicHeader
      siteName='VL API'
      navLinks={[
        { title: 'Главная', href: '/' },
        { title: 'Состояние сервиса', href: '/service-status' },
      ]}
      showThemeSwitch={false}
      showLanguageSwitcher={false}
      showNotifications={false}
    />
  )
  const header = within(screen.getByRole('banner'))
  expect(header.getByRole('link', { name: 'Главная' })).toHaveAttribute(
    'aria-current',
    'page'
  )
  expect(header.getByRole('link', { name: 'Состояние сервиса' })).toBeVisible()
  available = 240
  act(() => notifyResize())
  expect(header.queryByRole('link', { name: 'Состояние сервиса' })).toBeNull()
  expect(header.getByRole('button', { name: 'Sign in' })).toBeVisible()
  const toggle = header.getByRole('button', { name: 'Toggle navigation menu' })
  toggle.focus()
  await user.keyboard('{Enter}')
  const menu = await screen.findByRole('dialog')
  expect(within(menu).getByRole('link', { name: 'Главная' })).toHaveAttribute(
    'aria-current',
    'page'
  )
  expect(
    within(menu).getByRole('link', { name: 'Состояние сервиса' })
  ).toHaveAttribute('href', '/service-status')
  await user.keyboard('{Escape}')
  expect(toggle).toHaveFocus()
  available = 700
  act(() => notifyResize())
  expect(header.getByRole('link', { name: 'Состояние сервиса' })).toBeVisible()
})
