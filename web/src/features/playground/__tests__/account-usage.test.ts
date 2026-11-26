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
import type { AxiosResponse } from 'axios'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { sendChatCompletion, sendImageGeneration } from '../api'
import { createStreamRequestController } from '../hooks/use-stream-request'

const chat = { model: 'chat', messages: [], stream: false }
const image = {
  model: 'image',
  prompt: 'a tree',
  n: 1,
  quality: 'medium',
  size: '1024x1024',
} as const

function signIn(sid: string) {
  useAuthStore.getState().auth.setBundle({
    access_token: 'test',
    access_expires_at: 1000,
    token_type: 'Bearer',
    user: {
      id: 7,
      username: 'ada',
      role: 1,
      quota: 1000,
      used_quota: 0,
      request_count: 0,
    },
    session: {
      sid,
      current: true,
      login_method: 'test',
      ip: '',
      user_agent: '',
      created_at: 0,
      last_active_at: 0,
      expires_at: 1000,
    },
  })
}

function selfResponse(quota: number, requestCount = 1) {
  return {
    data: {
      success: true,
      data: {
        id: 7,
        quota,
        used_quota: 1000 - quota,
        request_count: requestCount,
      },
    },
  }
}

function pendingRead() {
  let resolve!: (value: AxiosResponse) => void
  const promise = new Promise<AxiosResponse>((onResolve) => {
    resolve = onResolve
  })
  return { promise, resolve }
}

beforeEach(() => {
  vi.useFakeTimers()
  signIn('current')
  vi.spyOn(api, 'post').mockResolvedValue({ data: {} })
})

afterEach(() => {
  useAuthStore.getState().auth.reset()
  vi.clearAllTimers()
  vi.useRealTimers()
})

describe('Playground account usage', () => {
  test('refresh keeps the exact balance when two debits round to the same JSON number', async () => {
    const quota = 9007199254740992
    const response = { ...selfResponse(quota).data.data, used_quota: 125 }
    vi.spyOn(api, 'get')
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { ...response, quota_exact: '9007199254740993' },
        },
      })
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { ...response, quota_exact: '9007199254740992' },
        },
      })
    await sendChatCompletion(chat)
    expect(useAuthStore.getState().auth.user?.quota_exact).toBe(
      '9007199254740993'
    )
    await vi.runAllTimersAsync()
    expect(useAuthStore.getState().auth.user?.quota_exact).toBe(
      '9007199254740992'
    )
  })

  test('a legacy response clears the previous exact balance', async () => {
    const response = selfResponse(875).data
    vi.spyOn(api, 'get')
      .mockResolvedValueOnce({
        data: { ...response, data: { ...response.data, quota_exact: '875' } },
      })
      .mockResolvedValueOnce(selfResponse(875))
    await sendChatCompletion(chat)
    expect(useAuthStore.getState().auth.user?.quota_exact).toBe('875')
    await vi.runAllTimersAsync()
    expect(useAuthStore.getState().auth.user?.quota_exact).toBeUndefined()
  })
  test.each([
    ['chat', () => sendChatCompletion(chat)],
    ['image', () => sendImageGeneration(image)],
    [
      'image edit',
      () => sendImageGeneration({ ...image, images: [{ image_url: 'test' }] }),
    ],
  ] as const)(
    '%s reconciles the initial balance with the batched server debit',
    async (_label, send) => {
      const read = vi
        .spyOn(api, 'get')
        .mockResolvedValueOnce(selfResponse(1000, 0))
        .mockResolvedValueOnce(selfResponse(875))
      await send()
      await vi.runAllTimersAsync()
      expect(useAuthStore.getState().auth.user).toMatchObject({
        quota: 875,
        used_quota: 125,
        request_count: 1,
      })
      expect(read).toHaveBeenCalledTimes(2)
    }
  )

  test.each(['stop', 'dispose', 'done'] as const)(
    'an active stream refreshes on %s and never on output chunks',
    async (end) => {
      const read = vi.spyOn(api, 'get').mockResolvedValue(selfResponse(875))
      const source = new EventTarget()
      const controller = createStreamRequestController({
        getHeaders: async () => ({}),
        createSource: () => Object.assign(source, { close() {}, stream() {} }),
        setStreaming: () => {},
      })
      await controller.send(
        { ...chat, stream: true },
        { onUpdate() {}, onComplete() {}, onError() {} }
      )
      source.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({ choices: [{ delta: { content: 'token' } }] }),
        })
      )
      expect(read).not.toHaveBeenCalled()
      if (end === 'done') {
        source.dispatchEvent(new MessageEvent('message', { data: '[DONE]' }))
      } else {
        controller[end]()
      }
      controller.dispose()
      await vi.runAllTimersAsync()
      expect(useAuthStore.getState().auth.user?.quota).toBe(875)
      expect(read).toHaveBeenCalledTimes(2)
    }
  )

  test('an aborted non-stream request still reconciles usage', async () => {
    const read = vi.spyOn(api, 'get').mockResolvedValue(selfResponse(975))
    vi.mocked(api.post).mockRejectedValueOnce(
      new DOMException('cancelled', 'AbortError')
    )
    await expect(sendChatCompletion(chat)).rejects.toThrow('cancelled')
    await vi.runAllTimersAsync()
    expect(useAuthStore.getState().auth.user?.quota).toBe(975)
    expect(read).toHaveBeenCalledTimes(2)
  })

  test('late reads from the first comparison lane cannot roll back the second debit', async () => {
    const older = pendingRead()
    const reads = vi
      .spyOn(api, 'get')
      .mockReturnValueOnce(older.promise)
      .mockResolvedValue(selfResponse(775, 2))
    await sendChatCompletion(chat)
    await sendChatCompletion(chat)
    await vi.runAllTimersAsync()
    older.resolve(selfResponse(875) as AxiosResponse)
    await vi.advanceTimersByTimeAsync(0)
    expect(useAuthStore.getState().auth.user).toMatchObject({
      quota: 775,
      request_count: 2,
    })
    expect(reads).toHaveBeenCalledTimes(3)
  })

  test('a new login of the same user discards pending reads and the delayed refresh', async () => {
    const older = pendingRead()
    const reads = vi.spyOn(api, 'get').mockReturnValue(older.promise)
    await sendChatCompletion(chat)
    signIn('other-session')
    older.resolve(selfResponse(875) as AxiosResponse)
    await vi.runAllTimersAsync()
    expect(useAuthStore.getState().auth.user?.quota).toBe(1000)
    expect(reads).toHaveBeenCalledTimes(1)
  })
})
