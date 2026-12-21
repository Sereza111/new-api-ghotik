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
import { Link } from '@tanstack/react-router'
import { WalletCards } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ConfigDrawer } from '@/components/config-drawer'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { Search } from '@/components/search'
import { Button } from '@/components/ui/button'
import { ConnectionTutorialButton } from '@/features/onboarding/connection-tour'
import { SystemUpdateAction } from '@/features/system-update/system-update-action'
import { useTopNavLinks } from '@/hooks/use-top-nav-links'
import { formatWalletBalance } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import { defaultTopNavLinks } from '../config/top-nav.config'
import type { TopNavLink } from '../types'
import { Header } from './header'
import { HeaderActions } from './header-actions'
import { SystemBrand } from './system-brand'
import { TopNav } from './top-nav'

/**
 * General application Header component
 * Integrates navigation bar, search, configuration and profile functions
 *
 * @example
 * // Basic usage
 * <AppHeader />
 *
 * @example
 * // Custom navigation links
 * <AppHeader navLinks={customLinks} />
 *
 * @example
 * // Hide navigation bar and search box
 * <AppHeader showTopNav={false} showSearch={false} />
 *
 * @example
 * // Fully customize left and right content
 * <AppHeader
 *   leftContent={<CustomLeft />}
 *   rightContent={<CustomRight />}
 * />
 */
type AppHeaderProps = {
  /**
   * Custom navigation links, uses default global navigation or dynamically generated from backend if not provided
   */
  navLinks?: TopNavLink[]
  /**
   * Whether to show top navigation bar
   * @default true
   */
  showTopNav?: boolean
  /**
   * Left content, overrides TopNav if provided
   */
  leftContent?: React.ReactNode
  /**
   * Whether to show search box
   * @default true
   */
  showSearch?: boolean
  /**
   * Custom right content, overrides default right content if provided
   */
  rightContent?: React.ReactNode
  /**
   * Whether to show notification button
   * @default true
   */
  showNotifications?: boolean
  /**
   * Whether to show config drawer
   * @default true
   */
  showConfigDrawer?: boolean
  /**
   * Whether to show profile dropdown
   * @default true
   */
  showProfileDropdown?: boolean
}

function HeaderBalance() {
  const { t } = useTranslation()
  const balance = useAuthStore((state) => state.auth.user?.quota)
  const exactBalance = useAuthStore((state) => state.auth.user?.quota_exact)
  const amount = formatWalletBalance(balance, exactBalance)

  return (
    <Button
      variant='ghost'
      size='sm'
      className='vl-console-wallet hidden tabular-nums xl:inline-flex'
      title={amount}
      aria-label={t('Wallet')}
      render={<Link to='/wallet' />}
    >
      <WalletCards data-icon='inline-start' />
      <span className='truncate'>{amount}</span>
    </Button>
  )
}

export function AppHeader({
  navLinks = defaultTopNavLinks,
  showTopNav = true,
  leftContent,
  showSearch = true,
  rightContent,
  showNotifications = true,
  showConfigDrawer = true,
  showProfileDropdown = true,
}: AppHeaderProps) {
  // Prioritize dynamically generated links from backend
  const dynamicLinks = useTopNavLinks()
  const links = dynamicLinks.length > 0 ? dynamicLinks : navLinks

  return (
    <Header className='vl-nav-surface vl-console-header'>
      <div className='vl-console-start'>
        <div className='vl-public-brand flex min-w-0 items-center gap-1'>
          <SystemBrand variant='inline' />
          <SystemUpdateAction presentation='version' />
        </div>
        {leftContent}
        {!rightContent && (
          <>
            <HeaderBalance />
            <ConnectionTutorialButton />
          </>
        )}
      </div>
      {rightContent ?? (
        <>
          {showTopNav && (
            <TopNav links={links} activeHref='/dashboard' isAuthenticated />
          )}
          <div className='vl-console-end'>
            {showSearch && <Search className='vl-console-search' />}
            {showConfigDrawer && <ConfigDrawer />}
            <HeaderActions showNotifications={showNotifications}>
              {showProfileDropdown && <ProfileDropdown />}
            </HeaderActions>
          </div>
        </>
      )}
    </Header>
  )
}
