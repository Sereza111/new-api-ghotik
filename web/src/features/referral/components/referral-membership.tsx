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
import { ArrowUpRight, Check, LockKeyhole } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from '@/components/ui/progress'
import { useMediaQuery } from '@/hooks/use-media-query'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import type { ReferralOverview } from '../types'

// Presentation only: qualification thresholds and discounts come from the API.
const MEMBERSHIP_LEVELS = [
  { code: 'starter', name: 'Starter' },
  { code: 'bronze', name: 'Bronze' },
  { code: 'silver', name: 'Silver' },
  { code: 'gold', name: 'Gold' },
]

function formatMembershipCardNumber(value: string) {
  return value.match(/.{1,4}/g)?.join(' ') ?? value
}

export function ReferralMembership(props: { overview: ReferralOverview }) {
  const { t, i18n } = useTranslation()
  const canTilt = useMediaQuery(
    '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)'
  )
  const stageRef = useRef<HTMLDivElement>(null)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const level = props.overview.level
  const currentIndex = MEMBERSHIP_LEVELS.findIndex(
    (item) => item.code === level.code
  )
  const levelName = t(MEMBERSHIP_LEVELS[currentIndex]?.name ?? level.name)
  const isHighestLevel = level.next_threshold == null
  const progress = isHighestLevel
    ? 100
    : Math.min(100, Math.max(0, level.progress_percent))
  const remaining = Math.max(
    0,
    (level.next_threshold ?? 0) - props.overview.qualified_count
  )

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !canTilt) return
    let frame: number | null = null
    let clientX = 0
    let clientY = 0

    const resetLight = () => {
      if (frame !== null) window.cancelAnimationFrame(frame)
      frame = null
      for (const variable of ['rotate-x', 'rotate-y', 'glare-x', 'glare-y']) {
        stage.style.removeProperty(`--referral-card-${variable}`)
      }
    }

    const trackLight = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      clientX = event.clientX
      clientY = event.clientY
      if (frame !== null) return
      frame = window.requestAnimationFrame(() => {
        frame = null
        const bounds = stage.getBoundingClientRect()
        if (!bounds.width || !bounds.height) return
        const x = Math.min(
          1,
          Math.max(0, (clientX - bounds.left) / bounds.width)
        )
        const y = Math.min(
          1,
          Math.max(0, (clientY - bounds.top) / bounds.height)
        )
        stage.style.setProperty(
          '--referral-card-rotate-x',
          `${(0.5 - y) * 7}deg`
        )
        stage.style.setProperty(
          '--referral-card-rotate-y',
          `${(x - 0.5) * 9}deg`
        )
        stage.style.setProperty('--referral-card-glare-x', `${x * 100}%`)
        stage.style.setProperty('--referral-card-glare-y', `${y * 100}%`)
      })
    }

    stage.addEventListener('pointermove', trackLight, { passive: true })
    stage.addEventListener('pointerleave', resetLight)
    stage.addEventListener('pointercancel', resetLight)
    return () => {
      stage.removeEventListener('pointermove', trackLight)
      stage.removeEventListener('pointerleave', resetLight)
      stage.removeEventListener('pointercancel', resetLight)
      resetLight()
    }
  }, [canTilt])

  return (
    <div className='grid min-w-0 gap-7 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-10'>
      <div
        ref={stageRef}
        className='referral-member-stage'
        data-tier={level.code}
        role='group'
        aria-label={t('{{level}} membership card', { level: levelName })}
      >
        <div className='referral-member-shell'>
          <Card className='referral-member-card' data-card-hover='false'>
            <div className='referral-member-texture' aria-hidden='true' />
            <div className='referral-member-glare' aria-hidden='true' />
            <CardHeader className='referral-member-layer relative flex flex-row items-center justify-between gap-3'>
              <span className='text-xs font-medium tracking-[0.2em] uppercase'>
                VL · {t('Membership')}
              </span>
              <span className='referral-member-filigree' aria-hidden='true' />
            </CardHeader>
            <CardContent className='referral-member-layer relative flex flex-1 items-center justify-between gap-5 py-3 sm:py-5'>
              <div className='min-w-0'>
                <p className='referral-member-label mb-1 text-xs'>
                  {t('Your current level')}
                </p>
                <h2 className='referral-member-title font-serif font-semibold tracking-tight break-words'>
                  {levelName}
                </h2>
                <p className='referral-member-label mt-4 text-[10px] tracking-wider uppercase'>
                  {t('Member number')}
                </p>
                <p className='referral-member-number mt-1 font-mono font-semibold tabular-nums'>
                  {formatMembershipCardNumber(
                    props.overview.membership_card_number
                  )}
                </p>
              </div>
              <div className='referral-member-emblem' aria-hidden='true'>
                <img
                  src='/service-mark.svg'
                  alt=''
                  width={64}
                  height={64}
                  className='referral-seal-mark'
                />
              </div>
            </CardContent>
            <CardFooter className='referral-member-footer referral-member-layer relative flex-wrap justify-between gap-4'>
              <div className='min-w-0'>
                <p className='referral-member-label mb-1 text-[10px] tracking-wider uppercase'>
                  {t('Referral code')}
                </p>
                <p className='font-mono text-sm tracking-[0.1em] wrap-anywhere'>
                  {props.overview.referral_code}
                </p>
              </div>
              <div className='text-right'>
                <p className='referral-member-label mb-1 text-[10px] tracking-wider uppercase'>
                  {t('Qualified')}
                </p>
                <p className='text-lg font-medium tabular-nums'>
                  {formatNumber(props.overview.qualified_count, locale)}
                </p>
              </div>
            </CardFooter>
          </Card>
        </div>
      </div>

      <div className='flex min-w-0 flex-col gap-5'>
        <h2 className='font-serif text-3xl leading-tight tracking-tight sm:text-4xl'>
          {t('Referral level and benefits')}
        </h2>

        <div className='flex flex-col gap-3'>
          <Progress value={progress} className='referral-level-progress'>
            <ProgressLabel>
              {isHighestLevel
                ? t('Highest referral level reached')
                : t('{{current}} of {{target}} qualified referrals', {
                    current: formatNumber(
                      props.overview.qualified_count,
                      locale
                    ),
                    target: formatNumber(level.next_threshold, locale),
                  })}
            </ProgressLabel>
            <ProgressValue className='text-foreground font-semibold'>
              {() =>
                t('{{percent}}%', {
                  percent: formatNumber(Math.round(progress), locale),
                })
              }
            </ProgressValue>
          </Progress>
          {!isHighestLevel ? (
            <p className='text-muted-foreground flex items-center gap-2 text-xs leading-relaxed'>
              <ArrowUpRight
                className='text-primary size-3.5 shrink-0'
                aria-hidden='true'
              />
              {t('{{count}} more qualified referrals to the next level', {
                count: remaining,
              })}
            </p>
          ) : null}
        </div>

        {currentIndex >= 0 ? (
          <ol
            className='referral-levels grid grid-cols-2 gap-2 sm:grid-cols-4'
            aria-label={t('Referral levels')}
          >
            {MEMBERSHIP_LEVELS.map((item, index) => {
              const isCurrent = index === currentIndex
              const unlocked = index <= currentIndex
              let status = t('Locked')
              if (isCurrent) status = t('Your current level')
              else if (unlocked) status = t('Unlocked')
              else if (index === currentIndex + 1) status = t('Next level')

              return (
                <li
                  key={item.code}
                  className='referral-level'
                  data-tier={item.code}
                  aria-current={isCurrent ? 'step' : undefined}
                  data-unlocked={unlocked}
                >
                  <div className='mb-3 flex items-center justify-between gap-2'>
                    <span
                      className='referral-level-material'
                      aria-hidden='true'
                    />
                    {unlocked ? (
                      <Check
                        className='text-primary size-3.5'
                        aria-hidden='true'
                      />
                    ) : (
                      <LockKeyhole
                        className='text-muted-foreground size-3'
                        aria-hidden='true'
                      />
                    )}
                  </div>
                  <p className='text-sm font-semibold'>{t(item.name)}</p>
                  <p className='text-muted-foreground mt-1 text-[11px] leading-snug'>
                    {status}
                  </p>
                </li>
              )
            })}
          </ol>
        ) : null}
      </div>
    </div>
  )
}
