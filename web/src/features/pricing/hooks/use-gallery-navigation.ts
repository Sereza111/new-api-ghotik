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
import { useEffect, useEffectEvent, useRef } from 'react'

type NavigationOptions = {
  index: number
  count: number
  list: boolean
  blocked: boolean
  goTo: (index: number) => void
  search: () => void
}

function editing(target: EventTarget | null) {
  return (
    target instanceof Element &&
    Boolean(
      target.closest(
        'input,textarea,select,[contenteditable="true"],[role="combobox"],[role="slider"],[data-slot="toggle-group"]'
      )
    )
  )
}

function scrollable(element: HTMLElement | null, delta: number) {
  if (!element) return false
  if (delta < 0) return element.scrollTop > 1
  return element.scrollTop + element.clientHeight < element.scrollHeight - 1
}

// Keep normal document scrolling past the final model (site footer). At
// high zoom, let the user read all the content before advancing the slide.
export function useGalleryNavigation(options: NavigationOptions) {
  const root = useRef<HTMLElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const current = useEffectEvent(() => options)
  useEffect(() => {
    const element = root.current
    if (!element) return
    let total = 0
    let lastWheel = 0
    let lastStep = -Infinity
    let start: { x: number; y: number; up: boolean; down: boolean } | null =
      null

    function available() {
      return (
        !current().blocked &&
        !document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"]'
        )
      )
    }
    function canPage(delta: number) {
      const { index, count, list } = current()
      if (list || window.scrollY > 1 || scrollable(viewport.current, delta)) {
        return false
      }
      return delta > 0 ? index < count - 1 : index > 0
    }
    function wheel(event: WheelEvent) {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        editing(event.target) ||
        !available() ||
        Math.abs(event.deltaX) >= Math.abs(event.deltaY)
      ) {
        return
      }
      const now = performance.now()
      const delta = event.deltaY * (event.deltaMode === 0 ? 1 : 32)
      const gap = now - lastWheel
      lastWheel = now
      if (now - lastStep < 400 && gap < 175) {
        if (!current().list) event.preventDefault()
        return
      }
      if (!canPage(delta)) return
      event.preventDefault()
      if (gap > 160 || Math.sign(total) !== Math.sign(delta)) total = 0
      total += delta
      if (Math.abs(total) < 24) return
      lastStep = now
      total = 0
      current().goTo(current().index + Math.sign(delta))
    }
    function touchStart(event: TouchEvent) {
      start = null
      if (event.touches.length !== 1 || editing(event.target) || !available()) {
        return
      }
      const point = event.touches[0]
      start = {
        x: point.clientX,
        y: point.clientY,
        up: canPage(-1),
        down: canPage(1),
      }
    }
    function swipe(point: Touch, threshold: number) {
      if (!start) return 0
      const delta = start.y - point.clientY
      if (
        Math.abs(delta) < threshold ||
        Math.abs(delta) <= Math.abs(point.clientX - start.x)
      ) {
        return 0
      }
      if (delta > 0 && start.down) return 1
      if (delta < 0 && start.up) return -1
      return 0
    }
    function touchMove(event: TouchEvent) {
      if (event.touches.length !== 1) start = null
      if (start && event.cancelable && swipe(event.touches[0], 6)) {
        event.preventDefault()
      }
    }
    function touchEnd(event: TouchEvent) {
      if (!start || !event.changedTouches.length) return
      const step = swipe(event.changedTouches[0], 40)
      start = null
      if (step && available()) current().goTo(current().index + step)
    }
    function keydown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        editing(event.target) ||
        event.altKey ||
        !available()
      ) {
        return
      }
      const { key } = event
      const { search, list, index, count, goTo } = current()
      if (
        key === '/' ||
        ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'k')
      ) {
        event.preventDefault()
        search()
        return
      }
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        list ||
        window.scrollY > 1
      ) {
        return
      }
      if (
        event.target instanceof Element &&
        event.target.closest('header,footer')
      ) {
        return
      }
      const keys: Record<string, number> = {
        ArrowDown: index + 1,
        PageDown: index + 1,
        ArrowUp: index - 1,
        PageUp: index - 1,
        Home: 0,
        End: count - 1,
      }
      const next = keys[key]
      if (next === undefined || next < 0 || next >= count || next === index) {
        return
      }
      if (
        key !== 'Home' &&
        key !== 'End' &&
        scrollable(viewport.current, next - index)
      ) {
        return
      }
      event.preventDefault()
      goTo(next)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    element.addEventListener('touchstart', touchStart, { passive: true })
    element.addEventListener('touchmove', touchMove, { passive: false })
    element.addEventListener('touchend', touchEnd)
    document.addEventListener('keydown', keydown)
    return () => {
      element.removeEventListener('wheel', wheel)
      element.removeEventListener('touchstart', touchStart)
      element.removeEventListener('touchmove', touchMove)
      element.removeEventListener('touchend', touchEnd)
      document.removeEventListener('keydown', keydown)
    }
  }, [])
  return { root, viewport }
}
