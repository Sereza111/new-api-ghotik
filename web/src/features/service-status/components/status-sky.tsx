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
import { Activity } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { toIntlLocale } from '@/i18n/languages'

import { getStatusPhase, STATUS_TIME_ZONE } from '../hourly'

export function StatusSky(props: { snapshotTime: number | undefined }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [now, setNow] = useState(Date.now)
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone: STATUS_TIME_ZONE,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    [locale]
  )
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone: STATUS_TIME_ZONE,
        day: 'numeric',
        month: 'long',
      }),
    [locale]
  )

  useEffect(() => {
    const tick = () => setNow(Date.now())
    const interval = window.setInterval(tick, 1000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])

  return (
    <header className='vl-status-sky' data-phase={getStatusPhase(now)}>
      <div className='vl-status-sky-scene' aria-hidden='true'>
        <div className='vl-status-stars' />
        <div className='vl-status-orbit' />
        <div className='vl-status-sun' />
        <img
          className='vl-status-moon'
          src='/service-status-moon.webp'
          alt=''
          width={398}
          height={400}
          decoding='async'
        />
      </div>
      <div className='vl-status-heading'>
        <h1 className='flex items-center gap-3 font-serif text-3xl font-semibold sm:text-4xl'>
          <Activity
            className='size-6 shrink-0 text-[#9cd3e9]'
            aria-hidden='true'
          />
          {t('Service Status')}
        </h1>
        <p className='vl-status-window'>{t('Last 24 hours')}</p>
      </div>
      <div className='vl-status-clock'>
        <div className='vl-status-clock-caption'>
          {date.format(now)} <span>UTC+3</span>
        </div>
        <time
          aria-label={t('Current time')}
          dateTime={new Date(now).toISOString()}
          className='font-mono text-3xl font-semibold tabular-nums sm:text-4xl'
        >
          {clock.format(now)}
        </time>
        {props.snapshotTime !== undefined && (
          <div className='vl-status-updated'>
            {t('Last updated')}{' '}
            <time dateTime={new Date(props.snapshotTime).toISOString()}>
              {date.format(props.snapshotTime) !== date.format(now)
                ? `${date.format(props.snapshotTime)} · `
                : ''}
              {clock.format(props.snapshotTime)}
            </time>
          </div>
        )}
      </div>
    </header>
  )
}
