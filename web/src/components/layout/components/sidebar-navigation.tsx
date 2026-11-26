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
import { motion, type HTMLMotionProps } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useRef } from 'react'

import '@/styles/sidebar-navigation.css'

const navigationItems =
  ':is([data-sidebar="menu-button"], [data-sidebar="menu-sub-button"]):not(:disabled, [aria-disabled="true"])'

type SidebarNavigationProps = Pick<
  HTMLMotionProps<'div'>,
  'animate' | 'exit' | 'initial' | 'transition'
> & { children: ReactNode }

function getNavigationItem(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>(navigationItems)
    : null
}

export function SidebarNavigation(props: SidebarNavigationProps) {
  const navigationRef = useRef<HTMLDivElement>(null)
  const indicatorRef = useRef<HTMLDivElement>(null)
  const hoveredItemRef = useRef<HTMLElement>(null)

  const updateIndicator = useCallback((item: HTMLElement | null) => {
    const navigation = navigationRef.current
    const indicator = indicatorRef.current
    if (!navigation || !indicator) return

    const itemBounds = navigation.contains(item)
      ? item?.getBoundingClientRect()
      : undefined
    if (!itemBounds?.width || !itemBounds.height) {
      indicator.removeAttribute('data-visible')
      indicator.removeAttribute('data-tracking')
      return
    }

    const navigationBounds = navigation.getBoundingClientRect()
    indicator.toggleAttribute(
      'data-tracking',
      indicator.hasAttribute('data-visible')
    )
    indicator.style.setProperty(
      '--sidebar-highlight-x',
      `${itemBounds.left - navigationBounds.left}px`
    )
    indicator.style.setProperty(
      '--sidebar-highlight-y',
      `${itemBounds.top - navigationBounds.top}px`
    )
    indicator.style.setProperty(
      '--sidebar-highlight-width',
      `${itemBounds.width}px`
    )
    indicator.style.setProperty(
      '--sidebar-highlight-height',
      `${itemBounds.height}px`
    )
    indicator.setAttribute('data-visible', '')
  }, [])

  const restoreIndicator = useCallback(() => {
    const focused = getNavigationItem(document.activeElement)
    updateIndicator(
      focused?.matches(':focus-visible') ? focused : hoveredItemRef.current
    )
  }, [updateIndicator])

  useEffect(() => {
    const navigation = navigationRef.current
    if (!navigation || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(restoreIndicator)
    observer.observe(navigation)
    return () => observer.disconnect()
  }, [restoreIndicator])

  return (
    <motion.div
      {...props}
      ref={navigationRef}
      className='sidebar-navigation relative isolate flex flex-col'
      onPointerOver={(event) => {
        if (event.pointerType === 'touch') return
        const item = getNavigationItem(event.target)
        if (!item || item === hoveredItemRef.current) return
        hoveredItemRef.current = item
        updateIndicator(item)
      }}
      onPointerLeave={() => {
        hoveredItemRef.current = null
        restoreIndicator()
      }}
      onFocus={(event) => updateIndicator(getNavigationItem(event.target))}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          updateIndicator(hoveredItemRef.current)
        }
      }}
    >
      <div
        ref={indicatorRef}
        data-slot='sidebar-nav-indicator'
        className='sidebar-navigation-highlight'
        aria-hidden='true'
      />
      {props.children}
    </motion.div>
  )
}
