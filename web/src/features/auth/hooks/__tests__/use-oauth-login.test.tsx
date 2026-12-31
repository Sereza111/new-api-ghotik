import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { SystemStatus } from '../../types'
import { useOAuthLogin } from '../use-oauth-login'

const logout = vi.fn()
const createOAuthAuthorization = vi.fn()
const clearAuthentication = vi.fn()

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}))

vi.mock('@/lib/api', () => ({
  clearAuthentication: (...args: unknown[]) => clearAuthentication(...args),
}))

vi.mock('../../api', () => ({
  createOAuthFlow: vi.fn(),
  createOAuthAuthorization: (...args: unknown[]) =>
    createOAuthAuthorization(...args),
  logout: (...args: unknown[]) => logout(...args),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('Telegram OAuth login', () => {
  test('does not replay the proof or redirect before logout is complete', async () => {
    let finishLogout!: () => void
    logout.mockReturnValue(
      new Promise<{ success: boolean }>((resolve) => {
        finishLogout = () => resolve({ success: true })
      })
    )
    const authorizationUrl = 'https://oauth.telegram.org/auth?state=test-state'
    createOAuthAuthorization.mockResolvedValue({
      authorizationUrl,
      state: 'test-state',
    })
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { result } = renderHook(() =>
      useOAuthLogin({
        telegram_oauth_configured: true,
      } as SystemStatus)
    )
    let task: Promise<void>
    await act(async () => {
      task = result.current.handleTelegramLogin()
      void result.current.handleTelegramLogin()
    })
    expect(result.current.isTelegramLoading).toBe(true)
    expect(createOAuthAuthorization).toHaveBeenCalledOnce()
    expect(logout).toHaveBeenCalledOnce()
    expect(open).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
    await act(async () => {
      finishLogout()
      await task
    })
    expect(clearAuthentication).toHaveBeenCalledOnce()
    expect(assign).toHaveBeenCalledWith(authorizationUrl)
    expect(open).not.toHaveBeenCalled()
  })

  test('does not start Telegram with a missing Cloudflare proof', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { result } = renderHook(() =>
      useOAuthLogin({
        telegram_oauth_configured: true,
        turnstile_check: true,
      } as SystemStatus)
    )
    await act(async () => {
      await result.current.handleTelegramLogin()
    })
    expect(createOAuthAuthorization).not.toHaveBeenCalled()
    expect(logout).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })

  test.each([
    'https://oauth.telegram.org/auth?state=unrelated',
    'https://example.test/auth?state=current',
  ])(
    'does not sign out or navigate for an untrusted OAuth result (%s)',
    async (authorizationUrl) => {
      const assign = vi.fn()
      vi.stubGlobal('location', { ...window.location, assign })
      const onConsumed = vi.fn()
      createOAuthAuthorization.mockResolvedValue({
        state: 'current',
        authorizationUrl,
      })
      const { result } = renderHook(() =>
        useOAuthLogin({ telegram_oauth_configured: true }, undefined, {
          onConsumed,
        })
      )
      await act(async () => {
        await result.current.handleTelegramLogin()
      })
      expect(onConsumed).toHaveBeenCalledOnce()
      expect(logout).not.toHaveBeenCalled()
      expect(clearAuthentication).not.toHaveBeenCalled()
      expect(assign).not.toHaveBeenCalled()
      expect(result.current.isTelegramLoading).toBe(false)
    }
  )

  test('does not redirect when the old session could not be revoked', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    createOAuthAuthorization.mockResolvedValue({
      state: 'current',
      authorizationUrl: 'https://oauth.telegram.org/auth?state=current',
    })
    logout.mockResolvedValue({ success: false })
    const { result } = renderHook(() =>
      useOAuthLogin({ telegram_oauth_configured: true })
    )
    await act(async () => {
      await result.current.handleTelegramLogin()
    })
    expect(clearAuthentication).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
    expect(result.current.isLoading).toBe(false)
  })

  test('opens the unified OAuth authorization URL', async () => {
    logout.mockResolvedValue({ success: true })
    createOAuthAuthorization.mockResolvedValue({
      authorizationUrl: 'https://t.me/test_login_bot?start=login_flow-token',
      state: 'telegram-state',
    })
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })

    const status = {
      telegram_oauth_configured: true,
    } as SystemStatus
    const onConsumed = vi.fn()
    const { result } = renderHook(() =>
      useOAuthLogin(status, undefined, {
        turnstileToken: 'turnstile-response',
        legalConsentAccepted: true,
        onConsumed,
      })
    )

    await act(async () => {
      await result.current.handleTelegramLogin()
    })

    expect(logout).toHaveBeenCalledOnce()
    expect(clearAuthentication).toHaveBeenCalledOnce()
    expect(createOAuthAuthorization).toHaveBeenCalledWith(
      'telegram',
      'login',
      undefined,
      undefined,
      undefined,
      { turnstile: 'turnstile-response', legalConsent: true }
    )
    expect(onConsumed).toHaveBeenCalledOnce()
    expect(assign).toHaveBeenCalledWith(
      'https://t.me/test_login_bot?start=login_flow-token'
    )
  })
})
