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
import { ExternalLink, Gift, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { IconBadge } from '@/components/ui/icon-badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'

import { useRedemption } from '../hooks/use-redemption'

interface WalletPromoProps {
  initialPromo?: string
  loading: boolean
  enabled?: boolean
  topupLink?: string
  onRedeemed: () => Promise<void>
}

export function WalletPromo({
  initialPromo,
  loading,
  enabled,
  topupLink,
  onRedeemed,
}: WalletPromoProps) {
  const { t } = useTranslation()
  const { redeeming, redeemCode } = useRedemption()
  const [code, setCode] = useState(initialPromo ?? '')

  if (loading) return <Skeleton className='h-24 w-full rounded-xl' />
  if (enabled === false) {
    return (
      <Alert>
        <AlertDescription>
          {t(
            'Redemption codes are disabled until the administrator confirms compliance terms.'
          )}
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <form
      id='wallet-promo'
      className='border-primary/25 bg-card flex scroll-mt-4 flex-col gap-4 rounded-xl border p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between'
      onSubmit={async (event) => {
        event.preventDefault()
        if (!code.trim() || redeeming) return
        if (await redeemCode(code.trim())) {
          setCode('')
          await onRedeemed()
        }
      }}
    >
      <div className='flex items-center gap-3'>
        <IconBadge tone='primary' size='md'>
          <Gift />
        </IconBadge>
        <div className='space-y-1'>
          <Label htmlFor='redemption-code' className='text-base font-semibold'>
            {t('Promo code')}
          </Label>
          <p className='text-muted-foreground text-sm'>
            {t('Use a promo code or a single-use code to add funds.')}
            {topupLink && (
              <>
                {' '}
                <a
                  href={topupLink}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='text-primary inline-flex items-center gap-1 underline-offset-4 hover:underline'
                >
                  {t('Get one here')} <ExternalLink className='size-3' />
                </a>
              </>
            )}
          </p>
        </div>
      </div>
      <div className='grid w-full min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] lg:max-w-md'>
        <Input
          id='redemption-code'
          value={code}
          onChange={(event) => setCode(event.target.value)}
          disabled={redeeming}
          autoComplete='off'
          spellCheck={false}
          placeholder={t('Enter a code')}
          className='h-10 font-mono'
        />
        <Button
          type='submit'
          disabled={redeeming || !code.trim()}
          className='h-10 px-5'
        >
          {redeeming && <Loader2 className='size-4 animate-spin' />}
          {t('Activate')}
        </Button>
      </div>
    </form>
  )
}
