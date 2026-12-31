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
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Turnstile } from '../turnstile'

type Options = {
  size: 'compact' | 'flexible'
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => boolean
  'timeout-callback': () => void
}

function loadCloudflare() {
  const widgets: Options[] = []
  const remove = vi.fn()
  vi.stubGlobal('turnstile', {
    render: (_element: HTMLElement, options: Options) => {
      widgets.push(options)
      return String(widgets.length)
    },
    remove,
  })
  return { widgets, remove }
}

function script() {
  const api = document.querySelector<HTMLScriptElement>('#cf-turnstile')
  if (!api) throw new Error('Missing Turnstile script')
  return api
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.querySelector('#cf-turnstile')?.remove()
})

describe('Cloudflare check', () => {
  test('only rebuilds across the 300px breakpoint and rejects the previous proof', () => {
    let resize!: (width: number) => void
    let width = 360
    const disconnect = vi.fn()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly callback: (
          entries: { contentRect: { width: number } }[]
        ) => void
        constructor(
          callback: (entries: { contentRect: { width: number } }[]) => void
        ) {
          this.callback = callback
        }
        observe() {
          resize = (next: number) => {
            width = next
            this.callback([{ contentRect: { width } }])
          }
        }
        disconnect = disconnect
      }
    )
    const measure = vi
      .spyOn(Element.prototype, 'clientWidth', 'get')
      .mockImplementation(() => width)
    try {
      const { widgets, remove } = loadCloudflare()
      const expire = vi.fn()
      const verify = vi.fn()
      const form = render(
        <Turnstile siteKey='site' onVerify={verify} onExpire={expire} />
      )
      expect(widgets[0].size).toBe('flexible')
      act(() => resize(300))
      expect(widgets).toHaveLength(1)
      act(() => widgets[0].callback('first'))
      act(() => resize(280))
      expect(expire).toHaveBeenCalledOnce()
      expect(remove).toHaveBeenCalledWith('1')
      expect(widgets[1].size).toBe('compact')
      act(() => widgets[0].callback('late'))
      expect(verify).toHaveBeenCalledOnce()
      act(() => resize(380))
      expect(widgets[2].size).toBe('flexible')
      form.unmount()
      expect(disconnect).toHaveBeenCalled()
    } finally {
      measure.mockRestore()
    }
  })

  test('changing the configured site key invalidates the previous proof', () => {
    const { widgets } = loadCloudflare()
    const expire = vi.fn()
    const verify = vi.fn()
    const form = render(
      <Turnstile siteKey='one' onVerify={verify} onExpire={expire} />
    )
    act(() => widgets[0].callback('first'))
    form.rerender(
      <Turnstile siteKey='two' onVerify={verify} onExpire={expire} />
    )
    expect(expire).toHaveBeenCalledOnce()
    expect(screen.queryByText('Cloudflare check passed')).toBeNull()
    act(() => widgets[1].callback('second'))
    expect(verify).toHaveBeenLastCalledWith('second')
  })
  test('explains the required step before the script loads and survives changing forms', () => {
    const abandoned = vi.fn()
    const first = render(<Turnstile siteKey='site' onVerify={abandoned} />)
    const loading = script()
    expect(
      screen.getByText('Please complete the Cloudflare check')
    ).toBeVisible()
    expect(screen.getByText('Loading Cloudflare…')).toBeVisible()
    first.unmount()
    const active = vi.fn()
    render(<Turnstile siteKey='site' onVerify={active} />)
    expect(script()).toBe(loading)
    const { widgets } = loadCloudflare()
    fireEvent.load(loading)
    expect(widgets).toHaveLength(1)
    act(() => widgets[0].callback('fresh-proof'))
    expect(active).toHaveBeenCalledWith('fresh-proof')
    expect(abandoned).not.toHaveBeenCalled()
    expect(screen.getByText('Cloudflare check passed')).toBeVisible()
  })

  test('typing does not recreate a challenge, expiry invalidates the latest proof, unmount removes it', () => {
    const { widgets, remove } = loadCloudflare()
    const onVerify = vi.fn()
    const expired = vi.fn()
    const form = render(
      <Turnstile siteKey='site' onVerify={onVerify} onExpire={vi.fn()} />
    )
    act(() => widgets[0].callback('old-proof'))
    form.rerender(
      <Turnstile siteKey='site' onVerify={onVerify} onExpire={expired} />
    )
    expect(widgets).toHaveLength(1)
    act(() => widgets[0]['expired-callback']())
    expect(expired).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
    form.unmount()
    expect(remove).toHaveBeenCalledWith('1')
    act(() => widgets[0].callback('late-proof'))
    expect(onVerify).toHaveBeenCalledOnce()
  })

  test('failed script can be retried with the keyboard without submitting the form', async () => {
    const user = userEvent.setup()
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault())
    const onVerify = vi.fn()
    render(
      <form onSubmit={submit}>
        <Turnstile siteKey='site' onVerify={onVerify} />
      </form>
    )
    const old = script()
    fireEvent.error(old)
    const retry = screen.getByRole('button', { name: 'Retry' })
    await user.tab()
    expect(retry).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(submit).not.toHaveBeenCalled()
    expect(script()).not.toBe(old)
    const { widgets } = loadCloudflare()
    fireEvent.load(script())
    act(() => widgets[0].callback('fresh-proof'))
    expect(onVerify).toHaveBeenCalledWith('fresh-proof')
  })

  test('slow loading offers recovery without discarding a late success', () => {
    vi.useFakeTimers()
    render(<Turnstile siteKey='site' onVerify={vi.fn()} />)
    act(() => vi.advanceTimersByTime(12000))
    expect(
      screen.getByText('Cloudflare is taking longer than usual')
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
    const { widgets } = loadCloudflare()
    fireEvent.load(script())
    act(() => widgets[0].callback('fresh-proof'))
    expect(screen.getByText('Cloudflare check passed')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  test.each(['error-callback', 'timeout-callback'] as const)(
    'a %s leaves a working retry and rejects stale responses',
    async (error) => {
      const user = userEvent.setup()
      const { widgets, remove } = loadCloudflare()
      const onVerify = vi.fn()
      render(<Turnstile siteKey='site' onVerify={onVerify} />)
      act(() => {
        widgets[0][error]()
      })
      await user.click(screen.getByRole('button', { name: 'Retry' }))
      expect(remove).toHaveBeenCalledWith('1')
      act(() => widgets[0].callback('late-proof'))
      expect(onVerify).not.toHaveBeenCalled()
      act(() => widgets[1].callback('fresh-proof'))
      expect(onVerify).toHaveBeenCalledWith('fresh-proof')
    }
  )
})
