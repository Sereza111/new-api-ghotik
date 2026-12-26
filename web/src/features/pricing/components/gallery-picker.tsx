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
import { ArrowUpRight, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'

import { useGalleryLabels } from '../hooks/use-gallery-labels'
import {
  artwork,
  galleryKind,
  modelTitle,
  type GalleryFamily,
} from '../lib/model-gallery'
import type { PricingModel } from '../types'
import { GalleryRatePreview } from './gallery-rates'
import { CodeSamplesSection } from './model-details-api'

export function Thumbnail({ model }: { model: PricingModel }) {
  const { url, style } = artwork(model)
  return (
    <span aria-hidden='true' className='vlc-mini' style={style}>
      <img
        src={`${url}-thumb.webp`}
        alt=''
        loading='lazy'
        width={44}
        height={44}
      />
    </span>
  )
}

type PickerProps = { onSelect: (model: PricingModel) => void }

export function GalleryList({
  family,
  active,
  onSelect,
}: PickerProps & { family: GalleryFamily; active: PricingModel }) {
  const { t } = useTranslation()
  const labels = useGalleryLabels()
  return (
    <div className='vlc-list'>
      <div className='vlc-list-heading'>
        <h1>
          {family.name} <span>{family.models.length}</span>
        </h1>
        <Button
          variant='ghost'
          className='vlc-control'
          render={<Link to='/pricing' search={{ view: 'table' }} />}
        >
          <SlidersHorizontal />
          {t('Advanced filters')}
        </Button>
      </div>
      <ul>
        {family.models.map((model) => (
          <li key={model.model_name}>
            <Button
              variant='ghost'
              className='vlc-list-row'
              aria-current={active === model ? 'true' : undefined}
              onClick={() => onSelect(model)}
            >
              <Thumbnail model={model} />
              <span className='vlc-list-name'>
                {modelTitle(model.model_name)}
                <small>{labels[galleryKind(model)]}</small>
              </span>
              <GalleryRatePreview model={model} />
              <ArrowUpRight aria-hidden='true' />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function GallerySearch({
  families,
  onSelect,
  onClose,
}: PickerProps & { families: GalleryFamily[]; onClose: () => void }) {
  const { t } = useTranslation()
  const labels = useGalleryLabels()
  return (
    <Dialog
      open
      title={t('Find a model')}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      contentClassName='sm:max-w-xl'
    >
      <Command label={t('Find a model')}>
        <CommandInput
          autoFocus
          placeholder={t('Search model name, provider, endpoint, or tag...')}
        />
        <CommandList>
          <CommandEmpty>{t('No models found')}</CommandEmpty>
          {families.flatMap((family) =>
            family.models.map((model) => {
              const title = modelTitle(model.model_name)
              const kind = labels[galleryKind(model)]
              return (
                <CommandItem
                  key={model.model_name}
                  value={model.model_name}
                  keywords={[
                    title,
                    family.name,
                    kind,
                    model.vendor_name ?? '',
                    model.tags ?? '',
                    ...(model.supported_endpoint_types ?? []),
                  ]}
                  onSelect={() => onSelect(model)}
                  className='gap-3 py-2'
                >
                  <Thumbnail model={model} />
                  <span className='min-w-0 flex-1 truncate'>
                    {title}
                    <code className='text-muted-foreground block truncate text-xs'>
                      {model.model_name}
                    </code>
                  </span>
                  <span className='text-muted-foreground text-xs'>{kind}</span>
                </CommandItem>
              )
            })
          )}
        </CommandList>
      </Command>
    </Dialog>
  )
}

export type GalleryEndpoints = Record<
  string,
  { path?: string; method?: string }
>

export function GalleryConnection({
  model,
  endpointMap,
  onClose,
}: {
  model: PricingModel
  endpointMap: GalleryEndpoints
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <Dialog
      open
      title={modelTitle(model.model_name)}
      description={model.model_name}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      contentClassName='sm:max-w-3xl'
      footer={
        <>
          <Button variant='outline' render={<Link to='/docs' />}>
            {t('Documentation')}
          </Button>
          <Button render={<Link to='/keys' />}>
            {t('API Keys')}
            <ArrowUpRight />
          </Button>
        </>
      }
    >
      <CodeSamplesSection model={model} endpointMap={endpointMap} />
    </Dialog>
  )
}
