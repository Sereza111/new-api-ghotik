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
import {
  ChartAverageIcon,
  ConnectIcon,
  Settings02Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useTranslation } from 'react-i18next'

import { AnimateInView } from '@/components/animate-in-view'

export function HowItWorks() {
  const { t } = useTranslation()

  const steps = [
    {
      num: '1',
      title: t('Create an API key'),
      desc: t(
        'Open API Keys in the console, click Create API Key, give it a name, and save. Keep the key private.'
      ),
      icon: <HugeiconsIcon icon={Settings02Icon} className='size-5' />,
    },
    {
      num: '2',
      title: t('Connect'),
      desc: t(
        'Choose your app, copy the API key and API address, then select a model. Follow the instructions to paste these values into your app settings.'
      ),
      icon: <HugeiconsIcon icon={ConnectIcon} className='size-5' />,
    },
    {
      num: '3',
      title: t('Monitor'),
      desc: t(
        'Check your wallet balance, send a short message in your app, and look for the request in Usage Logs.'
      ),
      icon: <HugeiconsIcon icon={ChartAverageIcon} className='size-5' />,
    },
  ]

  return (
    <section className='border-border/60 relative z-10 border-t px-6 py-24 md:py-32'>
      <div className='mx-auto grid max-w-6xl gap-14 lg:grid-cols-[0.72fr_1.28fr] lg:gap-20'>
        <AnimateInView className='max-w-sm'>
          <p className='text-muted-foreground mb-3 text-xs font-medium tracking-widest uppercase'>
            {t('How It Works')}
          </p>
          <h2 className='font-serif text-3xl leading-none font-semibold tracking-normal md:text-5xl'>
            {t('Three steps to get started')}
          </h2>
        </AnimateInView>

        <div className='border-border/60 border-b'>
          {steps.map((step, i) => (
            <AnimateInView
              key={step.num}
              delay={i * 100}
              animation='fade-up'
              className='border-border/60 grid grid-cols-[3rem_1fr] gap-5 border-t py-7 md:grid-cols-[4rem_1fr] md:gap-7 md:py-9'
            >
              <div className='text-muted-foreground flex flex-col items-center gap-3 pt-1'>
                {step.icon}
                <span className='font-mono text-[11px] tabular-nums'>
                  0{step.num}
                </span>
              </div>
              <div>
                <h3 className='mb-2 text-base font-semibold'>{step.title}</h3>
                <p className='text-muted-foreground max-w-md text-sm leading-relaxed'>
                  {step.desc}
                </p>
              </div>
            </AnimateInView>
          ))}
        </div>
      </div>
    </section>
  )
}
