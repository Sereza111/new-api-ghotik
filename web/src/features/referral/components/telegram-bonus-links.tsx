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
import { Link } from '@tanstack/react-router'
import { Gift, Send } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { buttonVariants } from '@/components/ui/button'
import type { SystemStatus } from '@/features/auth/types'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

export function TelegramBonusLinks(props: {
  status?: SystemStatus | null
  overview?: boolean
}) {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const status = props.status
  if (!status?.telegram_channel_bonus_enabled) return null

  const username = status.telegram_bot_name?.trim().replace(/^@/, '')
  const botUrl =
    username && /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username)
      ? `https://t.me/${username}`
      : undefined
  const channel = status.telegram_channel_url
  const channelUrl =
    channel && /^https:\/\/t\.me\/[A-Za-z][A-Za-z0-9_]{4,31}$/.test(channel)
      ? channel
      : undefined
  if (!botUrl && !channelUrl) return null

  const invited = (user?.inviter_id ?? 0) > 0
  const canBind =
    invited &&
    !user?.telegram_id &&
    status.telegram_oauth &&
    status.telegram_oauth_configured !== false
  const linkClass = 'h-auto min-h-9 whitespace-normal text-center'
  const links = (
    <div className='grid gap-2 sm:flex sm:flex-wrap'>
      {channelUrl && (
        <a
          className={cn(buttonVariants({ variant: 'outline' }), linkClass)}
          href={channelUrl}
          target='_blank'
          rel='noopener noreferrer'
        >
          <Send aria-hidden='true' />
          {t('Telegram channel')}
        </a>
      )}
      {canBind && (
        <Link
          to='/security'
          className={cn(buttonVariants({ variant: 'secondary' }), linkClass)}
        >
          {t('Bind Telegram Account')}
        </Link>
      )}
      {botUrl && (
        <a
          className={cn(buttonVariants(), linkClass)}
          href={invited ? `${botUrl}?start=bonus` : botUrl}
          target='_blank'
          rel='noopener noreferrer'
        >
          {invited ? t('Check bonus in Telegram') : t('Open Telegram bot')}
        </a>
      )}
      {props.overview && (
        <Link
          to='/referral'
          className={cn(buttonVariants({ variant: 'ghost' }), linkClass)}
        >
          {t('Referral Program')}
        </Link>
      )}
    </div>
  )
  if (!props.overview) return <div className='mt-4'>{links}</div>
  return (
    <section className='border-primary/30 bg-card flex flex-col gap-3 rounded-xl border p-4 shadow-xs sm:p-5 lg:flex-row lg:items-center lg:justify-between'>
      <div className='min-w-0'>
        <h2 className='flex items-center gap-2 text-lg font-semibold'>
          <Gift className='text-primary size-5' aria-hidden='true' />
          {t('Channel subscription bonus')}
        </h2>
        <p className='text-muted-foreground mt-1 text-sm'>
          {t(
            'Accounts registered through a referral link can claim the channel bonus.'
          )}
        </p>
      </div>
      {links}
    </section>
  )
}
