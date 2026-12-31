import { CircleCheck, ShieldCheck } from 'lucide-react'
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
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: Record<string, unknown>) => string
      remove: (widget: string) => void
    }
  }
}

interface TurnstileProps {
  siteKey: string
  onVerify: (token: string) => void
  onExpire?: () => void
  className?: string
}

type CheckState =
  | 'loading'
  | 'checking'
  | 'slow'
  | 'error'
  | 'expired'
  | 'passed'
const SCRIPT_ID = 'cf-turnstile'

export function Turnstile(props: TurnstileProps) {
  const { t } = useTranslation()
  const mount = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<CheckState>('loading')
  const verify = useEffectEvent((token: string) => props.onVerify(token))
  const expire = useEffectEvent(() => props.onExpire?.())
  const invalidateOldProof = useEffectEvent(() => {
    if (state === 'passed') props.onExpire?.()
  })
  const siteKey = props.siteKey

  useEffect(() => {
    const element = mount.current
    if (!element) return
    invalidateOldProof()
    if (!siteKey) {
      setState('error')
      return
    }

    setState('loading')
    let active = true
    let passed = false
    let widget: string | undefined
    let compact = element.clientWidth < 300
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(([entry]) => {
            if (!active || !entry || entry.contentRect.width <= 0) return
            const needsCompact = entry.contentRect.width < 300
            if (needsCompact === compact) return
            compact = needsCompact
            if (widget === undefined) return
            // The flexible widget cannot shrink below 300px. Only replace it when
            // crossing that boundary, never on a keystroke or an ordinary resize.
            active = false
            setAttempt((current) => current + 1)
          })
    observer?.observe(element)
    const timer = window.setTimeout(() => setState('slow'), 12000)
    const fail = (reason: 'error' | 'expired') => {
      if (!active) return
      active = false
      window.clearTimeout(timer)
      setState(reason)
      if (passed) expire()
    }
    const render = () => {
      if (!active || widget !== undefined) return
      if (!window.turnstile) {
        fail('error')
        return
      }
      setState((current) => (current === 'slow' ? 'slow' : 'checking'))
      try {
        widget = window.turnstile.render(element, {
          sitekey: siteKey,
          size: compact ? 'compact' : 'flexible',
          retry: 'never',
          'refresh-expired': 'manual',
          'refresh-timeout': 'manual',
          callback: (token: string) => {
            if (!active || passed || !token) return
            window.clearTimeout(timer)
            passed = true
            setState('passed')
            verify(token)
          },
          'error-callback': () => {
            fail('error')
            return true
          },
          'expired-callback': () => fail('expired'),
          'timeout-callback': () => fail('expired'),
        })
      } catch {
        fail('error')
      }
    }
    // Every mounted form must subscribe, even when a previous form started
    // the download. Never retain a callback for an unmounted login form.
    const existing = document.querySelector<HTMLScriptElement>(`#${SCRIPT_ID}`)
    const script = existing ?? document.createElement('script')
    const failed = () => {
      script.remove()
      fail('error')
    }
    if (window.turnstile) {
      render()
    } else {
      script.addEventListener('load', render)
      script.addEventListener('error', failed)
      if (!existing) {
        script.id = SCRIPT_ID
        script.src =
          'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        script.async = true
        script.fetchPriority = 'high'
        document.head.appendChild(script)
      }
    }
    return () => {
      active = false
      observer?.disconnect()
      window.clearTimeout(timer)
      script.removeEventListener('load', render)
      script.removeEventListener('error', failed)
      if (widget !== undefined) window.turnstile?.remove(widget)
    }
  }, [siteKey, attempt])

  const retry = () => {
    if (!window.turnstile) document.querySelector(`#${SCRIPT_ID}`)?.remove()
    setState('loading')
    setAttempt((current) => current + 1)
  }
  const failed = state === 'error' || state === 'expired'
  const passed = state === 'passed'
  const Icon = passed ? CircleCheck : ShieldCheck
  const message = {
    loading: t('Loading Cloudflare…'),
    checking: t('Checking…'),
    slow: t('Cloudflare is taking longer than usual'),
    error: t('Could not load Cloudflare. Check your connection and try again.'),
    expired: t('The Cloudflare check expired. Please try again.'),
    passed: t('Cloudflare check passed'),
  }[state]

  return (
    <div
      className={cn('vl-turnstile w-full min-w-0 space-y-2', props.className)}
    >
      <div role='status' aria-atomic='true' className='space-y-2 text-sm'>
        <div className='flex items-center gap-2 font-medium'>
          <Icon aria-hidden='true' className='size-4 shrink-0' />
          {passed ? message : t('Please complete the Cloudflare check')}
        </div>
        {(failed || state === 'slow') && (
          <div className='flex items-center justify-between gap-2'>
            <span className='text-muted-foreground text-xs'>{message}</span>
            <Button type='button' variant='outline' size='sm' onClick={retry}>
              {t('Retry')}
            </Button>
          </div>
        )}
        {state === 'checking' && <span className='sr-only'>{message}</span>}
      </div>
      <div
        className={cn(
          'grid min-h-[65px] w-full place-items-center',
          failed && 'hidden'
        )}
      >
        {state === 'loading' && (
          <LoadingState
            inline
            size='sm'
            message={message}
            className='col-start-1 row-start-1'
          />
        )}
        <div
          ref={mount}
          className='col-start-1 row-start-1 grid w-full min-w-0 justify-items-center'
        />
      </div>
    </div>
  )
}
