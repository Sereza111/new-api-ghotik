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
import { useNavigate } from '@tanstack/react-router'
import { GraduationCap, ArrowRight } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useConnectionTour } from '@/features/onboarding/store'
import { useAuthStore } from '@/stores/auth-store'

const ConnectionPreview = lazy(() =>
  import('@/features/onboarding/connection-preview').then((module) => ({
    default: module.ConnectionPreview,
  }))
)

export function ConnectionQuickstart(props: { baseUrl: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const userId = useAuthStore((state) => state.auth.user?.id)
  const [preview, setPreview] = useState(false)
  const steps = [
    {
      title: t('Create API Key'),
      text: t(
        'Open API Keys in the console, click Create API Key, give it a name, and save. Keep the key private.'
      ),
    },
    {
      title: t('Connect'),
      text: t(
        'Click Connect beside your key to open the manual setup instructions.'
      ),
    },
    {
      title: t('Configure your application'),
      text: t(
        'Choose your app, copy the API key and API address, then select a model. Follow the instructions to paste these values into your app settings.'
      ),
    },
    {
      title: t('Send a test message'),
      text: t(
        'Check your wallet balance, send a short message in your app, and look for the request in Usage Logs.'
      ),
    },
  ]

  return (
    <section
      aria-labelledby='connection-quickstart-title'
      className='flex flex-col gap-6 border-b py-10'
    >
      <div className='flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between'>
        <div className='flex max-w-2xl flex-col gap-2'>
          <h2
            id='connection-quickstart-title'
            className='font-serif text-2xl font-semibold'
          >
            {t('First connection, step by step')}
          </h2>
          <p className='text-muted-foreground text-sm leading-6'>
            {t(
              'Connect your app manually, or follow the highlighted buttons in the interactive tutorial.'
            )}
          </p>
        </div>
        <Button onClick={() => setPreview(true)}>
          <GraduationCap aria-hidden='true' />
          {t('Start interactive tutorial')}
          <ArrowRight aria-hidden='true' />
        </Button>
      </div>
      <ol className='grid gap-4 md:grid-cols-2'>
        {steps.map((step, index) => (
          <li
            key={step.title}
            className='bg-card flex gap-4 rounded-xl border p-5'
          >
            <span
              aria-hidden='true'
              className='bg-primary/10 text-primary grid size-8 shrink-0 place-items-center rounded-full font-mono text-sm'
            >
              {index + 1}
            </span>
            <div className='flex min-w-0 flex-col gap-2'>
              <h3 className='font-semibold'>{step.title}</h3>
              <p className='text-muted-foreground text-sm leading-6'>
                {step.text}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className='text-muted-foreground text-sm leading-6'>
        {t(
          'Detailed setup examples for each client are below. Use your API key, not your account password.'
        )}
      </p>
      <p className='text-muted-foreground text-sm leading-6'>
        {t(
          'You can replay the tutorial from the Connection tutorial button in the console header or from this page.'
        )}
      </p>
      {preview && (
        <Suspense fallback={null}>
          <ConnectionPreview
            baseUrl={props.baseUrl}
            onClose={() => setPreview(false)}
            onUseKeys={
              userId
                ? async () => {
                    await navigate({ to: '/keys' })
                    if (useAuthStore.getState().auth.user?.id === userId) {
                      const tour = useConnectionTour.getState()
                      tour.showWelcome(userId)
                      tour.start()
                    }
                  }
                : undefined
            }
          />
        </Suspense>
      )}
    </section>
  )
}
