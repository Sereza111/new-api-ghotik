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
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronsLeftRight,
  FileCode2,
  KeyRound,
  Link2,
  MousePointer2,
  Plus,
  Terminal,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  CODEX_TEST_COMMAND,
  getCodexSetup,
  type CodexPlatform,
} from '@/features/docs/codex-setup'

import '@/styles/onboarding.css'

export function ConnectionPreview(props: {
  baseUrl: string
  onClose: () => void
  onUseKeys?: () => void
}) {
  const { t } = useTranslation()
  const [step, setStep] = useState(0)
  const [platform, setPlatform] = useState<CodexPlatform>('windows')
  const setup = getCodexSetup(props.baseUrl, platform)
  const steps = [
    {
      icon: KeyRound,
      label: t('API Keys'),
      title: t('Create API Key'),
      description: t(
        'Open API Keys in the console, click Create API Key, give it a name, and save. Keep the key private.'
      ),
    },
    {
      icon: Link2,
      label: t('Connect'),
      title: t('Open manual setup here'),
      description: t(
        'Click Connect beside your key to open the manual setup instructions.'
      ),
    },
    {
      icon: FileCode2,
      label: 'config.toml',
      title: t('Configure Codex'),
      description: t(
        'Install Codex CLI and save the configuration for your operating system. Choose a model available to your key.'
      ),
    },
    {
      icon: KeyRound,
      label: 'auth.json',
      title: t('Save your API key'),
      description: t(
        'Open {{path}}. Set OPENAI_API_KEY to your VL API key. Create the file if needed and keep any other entries.',
        {
          path: setup.authPath,
        }
      ),
    },
    {
      icon: Terminal,
      label: t('First request'),
      title: t('Send a test message'),
      description: t(
        'Check your wallet balance, send a short message in your app, and look for the request in Usage Logs.'
      ),
    },
  ]
  const current = steps[step]
  const last = step === steps.length - 1
  const isFile = step === 2 || step === 3
  const file = step === 2 ? setup.files[0] : setup.files[1]
  const next = () => {
    if (last) props.onClose()
    else setStep(step + 1)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
      title={t('Manual connection to Codex')}
      description={t('Explore each step with an example key.')}
      titleClassName='pr-10 font-serif text-2xl sm:text-3xl'
      contentClassName='connection-preview sm:max-w-3xl'
      showCloseButton={false}
      footerClassName='connection-preview-footer'
      footer={
        <>
          {props.onUseKeys && (
            <Button size='sm' variant='ghost' onClick={props.onUseKeys}>
              {t('Set up my key')}
              <ArrowRight />
            </Button>
          )}
          {!last && (
            <Button
              size='sm'
              variant='ghost'
              className='connection-preview-skip'
              onClick={() => setStep(steps.length - 1)}
            >
              {t('Skip to the test request')}
            </Button>
          )}
          <div className='flex flex-1 justify-end gap-2'>
            <Button
              size='sm'
              variant='outline'
              disabled={step === 0}
              onClick={() => setStep(step - 1)}
            >
              <ArrowLeft />
              {t('Back')}
            </Button>
            <Button size='sm' onClick={next}>
              {last ? t('Done') : t('Next')}
              {last ? <Check /> : <ArrowRight />}
            </Button>
          </div>
        </>
      }
    >
      <Button
        className='absolute end-4 top-4'
        variant='ghost'
        size='icon-sm'
        aria-label={t('Stop tutorial')}
        onClick={props.onClose}
      >
        <X />
      </Button>
      <nav
        className='connection-preview-rail'
        aria-label={t('Connection tutorial')}
      >
        {steps.map(({ icon: Icon, label }, index) => {
          return (
            <Button
              key={label}
              variant='ghost'
              size='sm'
              className='connection-preview-stop'
              aria-label={label}
              aria-current={index === step ? 'step' : undefined}
              onClick={() => setStep(index)}
            >
              <Icon aria-hidden='true' />
              <span>{label}</span>
            </Button>
          )
        })}
      </nav>
      <section className='connection-preview-stage' aria-live='polite'>
        <div className='connection-preview-copy'>
          <p className='text-primary text-xs font-semibold'>
            {t('Step {{current}} of {{total}}', {
              current: step + 1,
              total: steps.length,
            })}
          </p>
          <h3 className='mt-2 font-serif text-2xl leading-tight'>
            {current.title}
          </h3>
          <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
            {current.description}
          </p>
          {step === 2 && (
            <a
              className='text-primary mt-2 inline-block text-sm underline underline-offset-4'
              href='https://developers.openai.com/codex/cli/'
              target='_blank'
              rel='noopener noreferrer'
            >
              {t('Client installation guide')}
            </a>
          )}
        </div>
        <div className='connection-preview-screen'>
          <div className='connection-preview-titlebar'>
            <span>{step < 2 ? 'VL API' : 'Codex CLI'}</span>
            <span>{t('Example')}</span>
          </div>
          {step < 2 && (
            <div className='connection-preview-keys'>
              <div className='flex items-center justify-between gap-2'>
                <strong className='font-serif text-lg'>{t('API Keys')}</strong>
                {step === 0 && (
                  <Button size='sm' onClick={next}>
                    <Plus />
                    {t('Create API Key')}
                  </Button>
                )}
              </div>
              {step === 0 ? (
                <p className='text-muted-foreground border-t pt-4 text-sm'>
                  {t(
                    'No API keys available. Create your first API key to get started.'
                  )}
                </p>
              ) : (
                <div className='flex flex-wrap items-center justify-between gap-3 border-t pt-4'>
                  <span className='inline-flex items-center gap-2 font-mono text-sm'>
                    <KeyRound className='text-primary size-4' />
                    sk-••••••••
                  </span>
                  <Button size='sm' onClick={next}>
                    <ChevronsLeftRight />
                    {t('Connect')}
                  </Button>
                </div>
              )}
              <MousePointer2
                aria-hidden='true'
                className='connection-preview-cursor'
              />
            </div>
          )}
          {isFile && (
            <div className='p-3 sm:p-4'>
              <ToggleGroup
                aria-label={t('Operating system')}
                value={[platform]}
                onValueChange={(values) => {
                  const selected = values.find((value) => value !== platform)
                  if (selected === 'windows' || selected === 'unix') {
                    setPlatform(selected)
                  }
                }}
                variant='outline'
                size='sm'
              >
                <ToggleGroupItem value='windows'>
                  {t('Windows')}
                </ToggleGroupItem>
                <ToggleGroupItem value='unix'>
                  {t('macOS / Linux')}
                </ToggleGroupItem>
              </ToggleGroup>
              <p className='text-primary mt-4 font-mono text-xs break-all'>
                {file.filename}
              </p>
              <pre
                className='connection-preview-code'
                tabIndex={0}
                aria-label={file.filename}
              >
                <code>{file.snippet}</code>
              </pre>
            </div>
          )}
          {last && (
            <div className='p-4 sm:p-5'>
              <p className='flex items-start gap-2 font-mono text-sm'>
                <Terminal
                  aria-hidden='true'
                  className='text-primary mt-0.5 size-4 shrink-0'
                />
                <code>{CODEX_TEST_COMMAND}</code>
              </p>
              <p className='text-muted-foreground mt-5 text-xs'>
                {t('Response')}
              </p>
              <p className='mt-1 flex items-center gap-2 font-mono'>
                <Check className='text-primary size-4' aria-hidden='true' />
                OK
              </p>
            </div>
          )}
        </div>
      </section>
    </Dialog>
  )
}
