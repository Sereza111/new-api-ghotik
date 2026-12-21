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
import type { ReactNode } from 'react'

import { LanguageSwitcher } from '@/components/language-switcher'
import { NotificationPopover } from '@/components/notification-popover'
import { ThemeSwitch } from '@/components/theme-switch'
import { useNotifications } from '@/hooks/use-notifications'

type HeaderActionsProps = {
  children?: ReactNode
  showLanguageSwitcher?: boolean
  showThemeSwitch?: boolean
  showNotifications?: boolean
}

export function HeaderActions({
  children,
  showLanguageSwitcher = true,
  showThemeSwitch = true,
  showNotifications = true,
}: HeaderActionsProps) {
  const notifications = useNotifications()
  return (
    <div className='vl-public-actions flex shrink-0 items-center'>
      {showLanguageSwitcher && <LanguageSwitcher showCode />}
      {showThemeSwitch && <ThemeSwitch />}
      {showNotifications && (
        <NotificationPopover
          open={notifications.popoverOpen}
          onOpenChange={notifications.setPopoverOpen}
          unreadCount={notifications.unreadCount}
          activeTab={notifications.activeTab}
          onTabChange={notifications.setActiveTab}
          notice={notifications.notice}
          announcements={notifications.announcements}
          loading={notifications.loading}
        />
      )}

      {children}
    </div>
  )
}
