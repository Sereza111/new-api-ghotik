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
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from '@/components/ui/sidebar'

import { SidebarNavigation } from '../sidebar-navigation'

function renderNavigation() {
  const result = render(
    <SidebarProvider>
      <SidebarNavigation>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                isActive
                render={<a href='/overview' aria-current='page' />}
              >
                Overview
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton render={<a href='/keys' />}>
                API keys
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarNavigation>
      <a href='/help'>Help</a>
    </SidebarProvider>
  )

  const overview = screen.getByRole('link', { name: 'Overview' })
  const keys = screen.getByRole('link', { name: 'API keys' })
  vi.spyOn(overview, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(8, 24, 184, 36)
  )
  vi.spyOn(keys, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(8, 92, 184, 36)
  )

  const indicator = result.container.querySelector<HTMLElement>(
    '[data-slot="sidebar-nav-indicator"]'
  )
  if (!indicator) throw new Error('Missing sidebar highlight')
  return { overview, keys, indicator }
}

describe('sidebar navigation highlight', () => {
  test('moves one indicator across groups while the current link stays marked', () => {
    const { overview, keys, indicator } = renderNavigation()

    fireEvent.pointerOver(overview, { pointerType: 'mouse' })
    expect(indicator).toHaveAttribute('data-visible')
    expect(indicator.style.getPropertyValue('--sidebar-highlight-y')).toBe(
      '24px'
    )

    fireEvent.pointerOver(keys, { pointerType: 'mouse' })
    expect(indicator).toHaveAttribute('data-visible')
    expect(indicator.style.getPropertyValue('--sidebar-highlight-y')).toBe(
      '92px'
    )
    expect(overview).toHaveAttribute('aria-current', 'page')
  })

  test('tracks keyboard focus and clears the highlight when focus leaves', async () => {
    const user = userEvent.setup()
    const { overview, keys, indicator } = renderNavigation()

    await user.tab()
    expect(overview).toHaveFocus()
    expect(indicator).toHaveAttribute('data-visible')

    await user.tab()
    expect(keys).toHaveFocus()
    expect(indicator.style.getPropertyValue('--sidebar-highlight-y')).toBe(
      '92px'
    )

    await user.tab()
    expect(screen.getByRole('link', { name: 'Help' })).toHaveFocus()
    expect(indicator).not.toHaveAttribute('data-visible')
  })

  test('ignores touch pointer events', () => {
    const { keys, indicator } = renderNavigation()

    fireEvent.pointerOver(keys, { pointerType: 'touch' })

    expect(indicator).not.toHaveAttribute('data-visible')
  })
})
