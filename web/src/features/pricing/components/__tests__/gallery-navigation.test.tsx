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
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { useGalleryNavigation } from '../../hooks/use-gallery-navigation'

function TestGallery({
  blocked = false,
  list = false,
  search = vi.fn(),
}: {
  blocked?: boolean
  list?: boolean
  search?: () => void
}) {
  const [index, goTo] = useState(0)
  const { root, viewport } = useGalleryNavigation({
    index,
    count: 3,
    goTo,
    search,
    blocked,
    list,
  })
  return (
    <main ref={root}>
      <div ref={viewport} role='region' aria-label='Slide'>
        <h1>Model {index + 1}</h1>
      </div>
      <select aria-label='Context'>
        <option>Short</option>
        <option>Long</option>
      </select>
    </main>
  )
}

describe('gallery navigation', () => {
  it('steps vertically with keyboard shortcuts and stops at both ends', () => {
    render(<TestGallery />)
    fireEvent.keyDown(document, { key: 'PageUp' })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 1')
    fireEvent.keyDown(document, { key: 'ArrowDown' })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 2')
    fireEvent.keyDown(document, { key: 'End' })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 3')
    expect(fireEvent.keyDown(document, { key: 'PageDown' })).toBe(true)
    fireEvent.keyDown(document, { key: 'Home' })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 1')
  })
  it('keeps focus in native controls and honors the search shortcuts', () => {
    const search = vi.fn()
    render(<TestGallery search={search} />)
    const select = screen.getByRole('combobox', { name: 'Context' })
    fireEvent.keyDown(select, { key: 'ArrowDown' })
    fireEvent.keyDown(select, { key: '/' })
    expect(search).not.toHaveBeenCalled()
    expect(screen.getByRole('heading')).toHaveTextContent('Model 1')
    fireEvent.keyDown(document, { key: '/' })
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true })
    expect(search).toHaveBeenCalledTimes(2)
  })
  it('ignores zoom, horizontal gestures and inertia after a wheel step', () => {
    render(<TestGallery />)
    const gallery = screen.getByRole('main')
    fireEvent.wheel(gallery, { deltaY: 91, ctrlKey: true })
    fireEvent.wheel(gallery, { deltaX: 101, deltaY: 37 })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 1')
    fireEvent.wheel(gallery, { deltaY: 83 })
    fireEvent.wheel(gallery, { deltaY: 65 })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 2')
  })
  it('defers to inner scrolling at high zoom', () => {
    render(<TestGallery />)
    const slide = screen.getByRole('region', { name: 'Slide' })
    Object.defineProperties(slide, {
      scrollHeight: { value: 700 },
      clientHeight: { value: 400 },
    })
    fireEvent.wheel(slide, { deltaY: 112 })
    fireEvent.keyDown(document, { key: 'PageDown' })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 1')
    slide.scrollTop = 300
    fireEvent.wheel(slide, { deltaY: 112 })
    expect(screen.getByRole('heading')).toHaveTextContent('Model 2')
  })
  it('supports a one-finger swipe but ignores a pinch', () => {
    render(<TestGallery />)
    const gallery = screen.getByRole('main')
    const point = { clientX: 104, clientY: 345 }
    const end = { changedTouches: [{ clientX: 108, clientY: 162 }] }
    fireEvent.touchStart(gallery, { touches: [point, point] })
    fireEvent.touchEnd(gallery, end)
    expect(screen.getByRole('heading')).toHaveTextContent('Model 1')
    fireEvent.touchStart(gallery, { touches: [point] })
    fireEvent.touchEnd(gallery, end)
    expect(screen.getByRole('heading')).toHaveTextContent('Model 2')
  })
  it.each([{ list: true }, { blocked: true }])(
    'leaves navigation to the active list or panel (%o)',
    (props) => {
      render(<TestGallery {...props} />)
      fireEvent.wheel(screen.getByRole('main'), { deltaY: 90 })
      fireEvent.keyDown(document, { key: 'PageDown' })
      expect(screen.getByRole('heading')).toHaveTextContent('Model 1')
    }
  )
})
