import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, LockKeyhole, Power, Shield, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { handleServerError } from '@/lib/handle-server-error'

import { activateVPN, deactivateVPN, getVPNConfig, getVPNStatus } from './api'

function money(value: number) {
  return `$${value.toFixed(2)}`
}

function expiry(value?: number) {
  if (!value) return ''
  return new Date(value).toLocaleString()
}

export function VPN() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { copyToClipboard } = useCopyToClipboard({ notify: false })
  const [revealed, setRevealed] = useState(false)
  const [vless, setVless] = useState('')
  const statusQuery = useQuery({
    queryKey: ['vpn-status'],
    queryFn: async () => (await getVPNStatus()).data,
  })
  const activation = useMutation({
    mutationFn: activateVPN,
    onSuccess: async (result) => {
      setRevealed(false)
      setVless(result.data.status.vless ?? '')
      await queryClient.invalidateQueries({ queryKey: ['vpn-status'] })
      toast.success(t('VPN access activated'))
    },
    onError: (error) => handleServerError(error, t('VPN activation failed')),
    meta: { errorToast: false },
  })
  const config = useMutation({
    mutationFn: getVPNConfig,
    onSuccess: (result) => {
      setVless(result.data.vless)
      setRevealed(true)
    },
    onError: (error) => handleServerError(error, t('VPN link unavailable')),
    meta: { errorToast: false },
  })
  const deactivation = useMutation({
    mutationFn: deactivateVPN,
    onSuccess: async () => {
      setRevealed(false)
      setVless('')
      await queryClient.invalidateQueries({ queryKey: ['vpn-status'] })
      toast.success(t('VPN access disabled'))
    },
    onError: (error) => handleServerError(error, t('VPN disable failed')),
    meta: { errorToast: false },
  })
  const status = statusQuery.data
  if (statusQuery.isPending) {
    return (
      <SectionPageLayout>
        <SectionPageLayout.Title>{t('VPN')}</SectionPageLayout.Title>
        <SectionPageLayout.Content>
          <Skeleton className='h-[460px] w-full rounded-2xl' />
        </SectionPageLayout.Content>
      </SectionPageLayout>
    )
  }
  if (statusQuery.isError || !status) {
    return (
      <SectionPageLayout>
        <SectionPageLayout.Title>{t('VPN')}</SectionPageLayout.Title>
        <SectionPageLayout.Content>
          <p className='text-muted-foreground'>
            {t('VPN status is unavailable')}
          </p>
        </SectionPageLayout.Content>
      </SectionPageLayout>
    )
  }
  const progress = Math.min(status.spend_usd / status.threshold_usd, 1)
  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('VPN')}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        <div className='mx-auto flex w-full max-w-6xl flex-col gap-5 py-3 sm:py-6'>
          <section className='border-border from-foreground/[0.06] via-background to-muted/40 relative overflow-hidden rounded-3xl border bg-gradient-to-br p-6 shadow-sm sm:p-10'>
            <div className='border-foreground/10 pointer-events-none absolute -top-20 -right-20 size-72 rounded-full border [background:repeating-radial-gradient(circle_at_center,transparent_0_13px,hsl(var(--foreground)/.06)_14px_15px)]' />
            <div className='relative grid gap-8 lg:grid-cols-[1.1fr_.9fr] lg:items-center'>
              <div className='space-y-6'>
                <div className='text-muted-foreground flex items-center gap-3 text-xs tracking-[0.24em] uppercase'>
                  <Shield className='size-4' /> VL / Private tunnel
                </div>
                <div>
                  <h1 className='text-4xl font-semibold tracking-tight sm:text-6xl'>
                    VL VPN
                  </h1>
                  <p className='text-muted-foreground mt-3 max-w-lg text-base sm:text-lg'>
                    {t('A private connection for active VL API users')}
                  </p>
                </div>
                <div className='border-border/80 bg-background/70 rounded-2xl border p-4'>
                  <div className='flex items-center justify-between text-sm'>
                    <span>{t('Your 30-day API spend')}</span>
                    <strong>
                      {money(status.spend_usd)} / {money(status.threshold_usd)}
                    </strong>
                  </div>
                  <div className='bg-muted mt-3 h-2 overflow-hidden rounded-full'>
                    <div
                      className='bg-foreground h-full rounded-full transition-[width] duration-700'
                      style={{ width: `${progress * 100}%` }}
                    />
                  </div>
                  <p className='text-muted-foreground mt-3 text-xs'>
                    {t(
                      'Eligibility is recalculated from API charges after refunds'
                    )}
                  </p>
                </div>
                <div className='flex flex-wrap gap-2'>
                  {status.active ? (
                    <span className='bg-foreground text-background inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs'>
                      <Sparkles className='size-3' /> {t('Active')}
                    </span>
                  ) : (
                    <span className='border-border text-muted-foreground inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs'>
                      <LockKeyhole className='size-3' />{' '}
                      {status.eligible
                        ? t('Ready to activate')
                        : t('Locked until $5 spend')}
                    </span>
                  )}
                  {status.expires_at && (
                    <span className='border-border text-muted-foreground rounded-full border px-3 py-1.5 text-xs'>
                      {t('Lease until')} {expiry(status.expires_at)}
                    </span>
                  )}
                </div>
                <div className='flex flex-wrap gap-2'>
                  {!status.active ? (
                    <Button
                      disabled={!status.eligible || activation.isPending}
                      onClick={() => activation.mutate()}
                    >
                      <Power /> {t('Activate VPN')}
                    </Button>
                  ) : (
                    <Button
                      variant='outline'
                      disabled={deactivation.isPending}
                      onClick={() => deactivation.mutate()}
                    >
                      <Power /> {t('Disable VPN')}
                    </Button>
                  )}
                </div>
              </div>
              <div className='border-foreground/10 bg-foreground/[0.04] relative mx-auto flex aspect-square w-full max-w-sm items-center justify-center overflow-hidden rounded-3xl border'>
                <div className='border-foreground/20 absolute size-[78%] rounded-full border' />
                <div className='border-foreground/30 absolute size-[58%] rounded-full border' />
                <div className='border-foreground/40 absolute size-[38%] rounded-full border' />
                <div className='bg-foreground size-3 rounded-full shadow-[0_0_0_12px_hsl(var(--foreground)/.08),0_0_35px_hsl(var(--foreground)/.45)]' />
                <div className='bg-foreground/40 absolute h-px w-[88%] rotate-[23deg]' />
              </div>
            </div>
          </section>
          {status.active && (
            <section className='border-border bg-card rounded-2xl border p-5'>
              <div className='flex flex-wrap items-center justify-between gap-3'>
                <div>
                  <h2 className='font-semibold'>{t('Connection')}</h2>
                  <p className='text-muted-foreground text-sm'>
                    {t('Reveal the VLESS link only on a trusted device')}
                  </p>
                </div>
                {vless ? (
                  <Button
                    variant='outline'
                    onClick={() => setRevealed((value) => !value)}
                  >
                    {revealed ? t('Hide link') : t('Show link')}
                  </Button>
                ) : (
                  <Button
                    variant='outline'
                    disabled={config.isPending}
                    onClick={() => config.mutate()}
                  >
                    {config.isPending ? t('Loading') : t('Get connection link')}
                  </Button>
                )}
              </div>
              {revealed && vless && (
                <div className='mt-4 flex gap-2'>
                  <code className='bg-muted min-w-0 flex-1 truncate rounded-lg p-3 text-xs'>
                    {vless}
                  </code>
                  <Button
                    size='icon'
                    variant='outline'
                    aria-label={t('Copy')}
                    onClick={() => {
                      void copyToClipboard(vless)
                      toast.success(t('Copied'))
                    }}
                  >
                    <Copy />
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
