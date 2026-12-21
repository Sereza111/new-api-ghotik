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
import { Link, useRouterState } from '@tanstack/react-router'
import { Menu } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

import '@/styles/public-header.css'

import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

import type { TopNavLink } from '../types'

type TopNavProps = React.HTMLAttributes<HTMLElement> & {
  links: TopNavLink[]
  activeHref?: string
  isAuthenticated?: boolean
  showAuthButtons?: boolean
  onRequireAuth?: (link: TopNavLink) => void
}

/** One set of destinations and a measured fallback for both site headers. */
export function TopNav({
  links,
  activeHref,
  showAuthButtons,
  isAuthenticated,
  onRequireAuth,
  className,
  ...props
}: TopNavProps) {
  const { t } = useTranslation()
  const { location } = useRouterState()
  const pathname = location.pathname.replace(/\/$/, '') || '/'
  const active =
    activeHref ??
    links.find(
      (link) =>
        !link.external &&
        link.href !== '/' &&
        pathname.startsWith(`${link.href}/`)
    )?.href ??
    pathname

  const [menuOpen, setMenuOpen] = useState(false)
  const [linksFit, setLinksFit] = useState(false)
  const navSpace = useRef<HTMLDivElement>(null)
  const navLinksRow = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const space = navSpace.current
    const row = navLinksRow.current
    if (!space || !row) return

    const measure = () => {
      const required = row.getBoundingClientRect().width
      const available = space.getBoundingClientRect().width
      setLinksFit(required > 0 && required <= available)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(space)
    observer.observe(row)
    return () => observer.disconnect()
  }, [])

  function renderLinks(inDrawer: boolean) {
    return links.map((link) => {
      const current = link.isActive ?? (!link.external && active === link.href)
      const style = cn(
        inDrawer
          ? 'flex items-center gap-3 rounded-lg px-3 py-3 text-base font-medium tracking-tight'
          : 'vl-public-link',
        current
          ? 'text-foreground'
          : 'text-muted-foreground hover:text-foreground',
        link.disabled && 'pointer-events-none opacity-50'
      )
      function onClick(event: MouseEvent<HTMLAnchorElement>) {
        if (link.disabled) {
          event.preventDefault()
          return
        }
        if (inDrawer) setMenuOpen(false)
        if (link.requiresAuth && onRequireAuth) {
          event.preventDefault()
          onRequireAuth(link)
        }
      }
      const label = t(link.title)
      const key = `${link.title}:${link.href}`
      if (link.external) {
        return (
          <a
            key={key}
            href={link.href}
            title={label}
            target='_blank'
            rel='noopener noreferrer'
            aria-disabled={link.disabled}
            tabIndex={link.disabled ? -1 : undefined}
            className={style}
            onClick={onClick}
          >
            {label}
          </a>
        )
      }
      return (
        <Link
          key={key}
          to={link.href}
          title={label}
          disabled={link.disabled}
          aria-current={current ? 'page' : undefined}
          className={style}
          onClick={onClick}
        >
          {label}
        </Link>
      )
    })
  }

  return (
    <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
      <div
        ref={navSpace}
        data-slot='public-nav-space'
        className='vl-public-links relative order-last flex h-10 w-9 min-w-9 items-center lg:order-none lg:w-auto'
      >
        <nav
          {...props}
          ref={navLinksRow}
          inert={!linksFit}
          aria-hidden={!linksFit}
          className={cn(
            'vl-public-link-row hidden w-max shrink-0 items-center gap-0.5 whitespace-nowrap lg:flex',
            !linksFit && 'invisible',
            className
          )}
        >
          {renderLinks(false)}
        </nav>
        <SheetTrigger
          aria-label={t('Toggle navigation menu')}
          render={
            <Button
              variant='ghost'
              size='icon'
              className={cn(
                'absolute end-0 size-9',
                linksFit && !menuOpen && 'lg:hidden'
              )}
            />
          }
        >
          <Menu aria-hidden='true' />
        </SheetTrigger>
      </div>
      <SheetContent className='vl-nav-surface w-full overflow-y-auto sm:max-w-sm'>
        <SheetTitle className='sr-only'>
          {t('Toggle navigation menu')}
        </SheetTitle>
        <div className='flex min-h-full flex-col justify-between gap-5 px-8 pt-16 pb-10'>
          <nav className='vl-public-drawer flex flex-col gap-1'>
            {renderLinks(true)}
          </nav>
          {showAuthButtons && (
            <Link
              to={isAuthenticated ? '/dashboard' : '/sign-in'}
              onClick={() => setMenuOpen(false)}
              className='bg-foreground text-background inline-flex h-10 items-center justify-center rounded-lg text-sm font-medium transition-opacity hover:opacity-90 active:opacity-80'
            >
              {isAuthenticated ? t('Go to Dashboard') : t('Sign in')}
            </Link>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
