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

type StatusSkyProps = {
  snapshotTime: number | undefined
  gatewayReady: boolean
  gatewayLoading: boolean
}

const skyScene = (
  <div className='vl-status-sky-scene' aria-hidden='true'>
    <div className='vl-status-disc'>
      <div className='vl-status-sun' />
      <img
        className='vl-status-moon'
        src='/service-status-moon.webp?v=2'
        alt=''
        width={928}
        height={928}
        decoding='async'
      />
    </div>
  </div>
)

export function StatusSky(props: StatusSkyProps) {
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

  let gateway = props.gatewayReady
    ? t('Gateway operational')
    : t('Gateway unavailable')
  if (props.gatewayLoading) gateway = t('Checking connection')

  return (
    <header className='vl-status-sky' data-phase={getStatusPhase(now)}>
      {skyScene}
      <div className='vl-status-heading'>
        <h1>
          <span className='vl-status-mark' aria-hidden='true'>
            <Activity className='size-5' strokeWidth={1.6} />
          </span>
          {t('Service Status')}
        </h1>
        <p className='vl-status-window'>{t('Last 24 hours')}</p>
        <p
          className='vl-status-gateway'
          role='status'
          aria-busy={props.gatewayLoading}
          data-ready={props.gatewayReady}
        >
          {gateway}
        </p>
      </div>
      <div className='vl-status-clock'>
        <div className='vl-status-clock-caption'>
          {date.format(now)} <span>UTC+3</span>
        </div>
        <time
          aria-label={t('Current time')}
          dateTime={new Date(now).toISOString()}
          className='vl-status-time'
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
