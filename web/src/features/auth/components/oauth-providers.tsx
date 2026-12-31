import GoogleColor from '@lobehub/icons/es/Google/components/Color'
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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import {
  IconDiscord,
  IconGithub,
  IconLinuxDo,
  IconTelegram,
  IconWeChat,
} from '@/assets/brand-icons'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { useOAuthLogin } from '../hooks/use-oauth-login'
import type { SystemStatus } from '../types'

type OAuthProvidersProps = {
  status: SystemStatus | null
  disabled?: boolean
  className?: string
  compact?: boolean
  hideDivider?: boolean
  onWeChatLogin?: () => void
  isWeChatLoading?: boolean
  redirectTo?: string
  turnstileToken?: string
  legalConsentAccepted?: boolean
  onLoginProofConsumed?: () => void
}

type ProviderButton = {
  key: string
  label: string
  shortLabel?: string
  onClick: () => void
  icon?: ReactNode
  disabled?: boolean
}

export function OAuthProviders({
  status,
  disabled = false,
  className,
  compact = false,
  hideDivider = false,
  onWeChatLogin,
  isWeChatLoading = false,
  redirectTo,
  turnstileToken,
  legalConsentAccepted,
  onLoginProofConsumed,
}: OAuthProvidersProps) {
  const { t } = useTranslation()
  const {
    isLoading,
    isTelegramLoading,
    githubButtonText,
    githubButtonDisabled,
    handleGitHubLogin,
    handleDiscordLogin,
    handleOIDCLogin,
    handleLinuxDOLogin,
    handleTelegramLogin,
    handleCustomOAuthLogin,
  } = useOAuthLogin(status, redirectTo, {
    turnstileToken,
    legalConsentAccepted,
    onConsumed: onLoginProofConsumed,
  })

  const providerButtons: ProviderButton[] = []

  if (status?.wechat_login && onWeChatLogin) {
    providerButtons.push({
      key: 'wechat',
      shortLabel: 'WeChat',
      label: t('Continue with WeChat'),
      onClick: onWeChatLogin,
      icon: <IconWeChat className='h-4 w-4' />,
      disabled: isWeChatLoading,
    })
  }

  if (status?.github_oauth) {
    providerButtons.push({
      key: 'github',
      shortLabel: githubButtonDisabled ? undefined : 'GitHub',
      label: githubButtonText || t('Continue with GitHub'),
      onClick: handleGitHubLogin,
      icon: <IconGithub className='h-4 w-4' />,
      disabled: githubButtonDisabled,
    })
  }

  if (status?.discord_oauth) {
    providerButtons.push({
      key: 'discord',
      shortLabel: 'Discord',
      label: t('Continue with Discord'),
      onClick: handleDiscordLogin,
      icon: <IconDiscord className='h-4 w-4' />,
    })
  }

  if (status?.oidc_enabled) {
    const oidcDisplayName = status.oidc_display_name?.trim() || 'OIDC'
    const isGoogleProvider = oidcDisplayName.toLowerCase() === 'google'
    providerButtons.push({
      key: 'oidc',
      shortLabel: oidcDisplayName,
      label: t('Continue with {{name}}', {
        name: oidcDisplayName,
      }),
      onClick: handleOIDCLogin,
      icon: isGoogleProvider ? (
        <GoogleColor data-icon='inline-start' aria-hidden='true' />
      ) : undefined,
    })
  }

  if (status?.linuxdo_oauth) {
    providerButtons.push({
      key: 'linuxdo',
      shortLabel: 'LinuxDO',
      label: t('Continue with LinuxDO'),
      onClick: handleLinuxDOLogin,
      icon: <IconLinuxDo className='h-4 w-4' />,
    })
  }

  if (status?.telegram_oauth) {
    providerButtons.push({
      key: 'telegram',
      shortLabel: 'Telegram',
      label: t('Continue with Telegram'),
      onClick: handleTelegramLogin,
      icon: <IconTelegram data-icon='inline-start' />,
    })
  }

  // Custom OAuth providers
  const customProviders = status?.custom_oauth_providers
  if (customProviders && customProviders.length > 0) {
    for (const provider of customProviders) {
      providerButtons.push({
        key: `custom-${provider.slug}`,
        shortLabel: provider.name,
        label: t('Continue with {{name}}', { name: provider.name }),
        onClick: () => handleCustomOAuthLogin(provider),
      })
    }
  }

  if (providerButtons.length === 0) return null

  return (
    <div className={cn('space-y-3', className)}>
      {!hideDivider && (
        <div className='relative'>
          <div className='absolute inset-0 flex items-center'>
            <span className='w-full border-t' />
          </div>
          <div className='relative flex justify-center text-xs uppercase'>
            <span className='bg-background text-muted-foreground px-2'>
              {t('Or continue with')}
            </span>
          </div>
        </div>
      )}

      <div
        className={cn('gap-2', compact ? 'grid grid-cols-2' : 'flex flex-col')}
      >
        {providerButtons.map((provider) => {
          const opening = provider.key === 'telegram' && isTelegramLoading
          const text = compact
            ? (provider.shortLabel ?? provider.label)
            : provider.label
          return (
            <Button
              key={provider.key}
              data-provider={provider.key}
              aria-label={provider.label}
              aria-busy={opening || undefined}
              variant='outline'
              type='button'
              disabled={disabled || isLoading || provider.disabled}
              onClick={provider.onClick}
              className={cn(
                'h-11 w-full min-w-0 justify-center gap-2 rounded-lg',
                compact && 'only:col-span-full'
              )}
            >
              {opening ? <LoadingState inline size='sm' /> : provider.icon}
              <span className='truncate'>{text}</span>
            </Button>
          )
        })}
      </div>
      {isTelegramLoading && (
        <p role='status' className='text-muted-foreground text-center text-sm'>
          {t('Opening Telegram…')}
        </p>
      )}
    </div>
  )
}
