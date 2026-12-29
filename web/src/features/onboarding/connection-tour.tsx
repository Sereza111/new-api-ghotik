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
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { GraduationCap } from 'lucide-react'
import { lazy, Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useStatus } from '@/hooks/use-status'
import { getOpenAIBaseUrl } from '@/lib/api-base-url'
import { promoCodePattern } from '@/lib/promo-link'
import { useAuthStore } from '@/stores/auth-store'

import '@/styles/onboarding.css'

import { ConnectionSpotlight } from './connection-spotlight'
import { useConnectionTour } from './store'

const ConnectionPreview = lazy(() =>
  import('./connection-preview').then((module) => ({
    default: module.ConnectionPreview,
  }))
)

export function ConnectionTour() {
  const { status } = useStatus()
  const navigate = useNavigate()
  const onKeysPage = useRouterState({
    select: (state) => /^\/keys\/?$/.test(state.location.pathname),
  })
  const promoLanding = useRouterState({
    select: ({ location }) =>
      /^\/wallet\/?$/.test(location.pathname) &&
      typeof location.search.promo === 'string' &&
      promoCodePattern.test(location.search.promo),
  })
  const user = useAuthStore((state) => state.auth.user)
  const tourUserId = useConnectionTour((state) => state.userId)
  const phase = useConnectionTour((state) => state.phase)
  const initialize = useConnectionTour((state) => state.initialize)
  const dismiss = useConnectionTour((state) => state.dismiss)
  const start = useConnectionTour((state) => state.start)

  useEffect(() => {
    const synchronizeIdentity = () => {
      const current = useAuthStore.getState().auth.user
      // Defer the automatic welcome while redeeming. An explicit tutorial
      // launch still works, and leaving the page resumes normal onboarding.
      initialize(
        current?.id ?? null,
        promoLanding ? undefined : current?.request_count,
        current?.role ?? 0
      )
    }
    synchronizeIdentity()
    return useAuthStore.subscribe((state, previous) => {
      if (state.auth.user !== previous.auth.user) synchronizeIdentity()
    })
  }, [initialize, promoLanding])

  useEffect(() => {
    if (!onKeysPage && (phase.startsWith('manual-') || phase === 'verify')) {
      useConnectionTour.getState().connectionClosed()
    }
  }, [onKeysPage, phase])

  if (!user || tourUserId !== user.id) return null
  if (phase !== 'idle' && phase !== 'welcome' && onKeysPage) {
    return <ConnectionSpotlight phase={phase} />
  }
  if (phase !== 'welcome') return null
  return (
    <Suspense fallback={null}>
      <ConnectionPreview
        baseUrl={getOpenAIBaseUrl(status?.server_address)}
        onClose={dismiss}
        onUseKeys={async () => {
          await navigate({ to: '/keys' })
          start()
        }}
      />
    </Suspense>
  )
}

export function ConnectionTutorialButton() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.auth.user)
  const phase = useConnectionTour((state) => state.phase)
  const tourUserId = useConnectionTour((state) => state.userId)
  const showWelcome = useConnectionTour((state) => state.showWelcome)
  if (!user) return null
  const active =
    tourUserId === user.id && phase !== 'idle' && phase !== 'welcome'
  return (
    <Button
      variant={active ? 'secondary' : 'ghost'}
      size='icon'
      className='min-[1600px]:w-auto min-[1600px]:gap-1.5 min-[1600px]:px-2.5'
      aria-label={
        active ? t('Continue connection tutorial') : t('Connection tutorial')
      }
      title={t('Connection tutorial')}
      onClick={() => {
        if (active) void navigate({ to: '/keys' })
        else showWelcome(user.id)
      }}
    >
      <GraduationCap aria-hidden='true' />
      <span className='hidden min-[1600px]:inline'>
        {t('Connection tutorial')}
      </span>
    </Button>
  )
}
