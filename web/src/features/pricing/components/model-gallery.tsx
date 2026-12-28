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
import { useLocation, useNavigate } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  FileText,
  GalleryVerticalEnd,
  List,
  Mouse,
  Search,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { getLobeIcon } from '@/lib/lobe-icon'

import '@/styles/model-gallery.css'

import { useGalleryLabels } from '../hooks/use-gallery-labels'
import { useGalleryNavigation } from '../hooks/use-gallery-navigation'
import type { SpeedSelection } from '../hooks/use-speed-preview'
import {
  artwork,
  galleryKind,
  groupGalleryModels,
  modelTitle,
  type GalleryFamily,
} from '../lib/model-gallery'
import type { PricingModel } from '../types'
import {
  GalleryConnection,
  GalleryList,
  GallerySearch,
  Thumbnail,
  type GalleryEndpoints,
} from './gallery-picker'
import { GalleryRates } from './gallery-rates'

type GalleryProps = {
  speedSelection?: SpeedSelection
  models: PricingModel[]
  endpointMap: GalleryEndpoints
  onModelClick: (name: string) => void
  detailsOpen: boolean
}

function Portrait({ model }: { model: PricingModel }) {
  const { url, art } = artwork(model)
  return (
    <div className='vlc-art' data-art={art} aria-hidden='true'>
      <picture>
        <source media='(max-width: 760px)' srcSet={`${url}-sm.webp`} />
        <img
          fetchPriority='high'
          src={`${url}.webp`}
          alt=''
          draggable={false}
        />
      </picture>
    </div>
  )
}

function ModelHeading({ model }: { model: PricingModel }) {
  const { t } = useTranslation()
  const labels = useGalleryLabels()
  const title = modelTitle(model.model_name)
  const tail = title.lastIndexOf(' ')
  const icon = model.vendor_icon || model.icon
  return (
    <>
      <div className='vlc-byline'>
        {icon && getLobeIcon(icon, 22)}
        {model.vendor_name && <strong>{model.vendor_name}</strong>}
        <span>{labels[galleryKind(model)]}</span>
      </div>
      <h1
        className={title.length > 15 ? 'vlc-long' : undefined}
        aria-live='polite'
        aria-atomic='true'
      >
        {tail > 0 ? (
          <>
            {title.slice(0, tail)}{' '}
            {model.model_name.startsWith('gpt-image-2.') && <br />}
            <span>{title.slice(tail + 1)}</span>
          </>
        ) : (
          title
        )}
      </h1>
      <CopyButton
        size='default'
        className='vlc-id'
        value={model.model_name}
        tooltip={t('Copy model name')}
      >
        <code>{model.model_name}</code>
      </CopyButton>
    </>
  )
}

function Navigation({
  family,
  index,
  goTo,
}: {
  family: GalleryFamily
  index: number
  goTo: (index: number) => void
}) {
  const { t } = useTranslation()
  const count = family.models.length
  const last = index === count - 1
  const next = last ? index - 1 : index + 1
  const other = family.models[next]
  return (
    <div className='vlc-bottom'>
      <div className='vlc-counter'>
        <strong>{String(index + 1).padStart(2, '0')}</strong>
        <span>
          <span style={{ width: `${((index + 1) / count) * 100}%` }} />
        </span>
        {String(count).padStart(2, '0')}
      </div>
      {other && (
        <>
          <Button
            variant='ghost'
            className='vlc-hint'
            onClick={() => goTo(last ? 0 : next)}
          >
            {last ? <ArrowUp /> : <Mouse />}
            {last ? t('Back to top') : t('Scroll down')}
          </Button>
          <div className='vlc-nav'>
            <Button
              variant='ghost'
              className='vlc-coming'
              onClick={() => goTo(next)}
            >
              <span>
                <small>{last ? t('Back') : t('Next up')}</small>
                {modelTitle(other.model_name)}
              </span>
              <Thumbnail model={other} />
            </Button>
            <Button
              variant='ghost'
              className='vlc-control vlc-step'
              size='icon'
              aria-label={t('Previous model')}
              disabled={index === 0}
              onClick={() => goTo(index - 1)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant='ghost'
              className='vlc-control vlc-step'
              size='icon'
              aria-label={t('Next model')}
              disabled={last}
              onClick={() => goTo(index + 1)}
            >
              <ArrowDown />
            </Button>
          </div>
        </>
      )}
    </div>
  )
}

export function ModelGallery({
  speedSelection,
  models,
  endpointMap,
  onModelClick,
  detailsOpen,
}: GalleryProps) {
  const { t } = useTranslation()
  const families = useMemo(() => groupGalleryModels(models), [models])
  const hash = useLocation({ select: (location) => location.hash })
  const navigate = useNavigate({ from: '/pricing/' })
  const family =
    families.find((group) => group.models.some((m) => m.model_name === hash)) ??
    families[0]
  const index = Math.max(
    0,
    family.models.findIndex((m) => m.model_name === hash)
  )
  const model = family.models[index]
  const [list, setList] = useState(false)
  const [panel, setPanel] = useState<'search' | 'connect' | null>(null)
  const [tiers, setTiers] = useState<Record<string, number>>({})
  const [backward, setBackward] = useState(false)
  const remembered = useRef(new Map<string, string>())
  const { root, viewport } = useGalleryNavigation({
    index,
    count: family.models.length,
    list,
    blocked: detailsOpen || panel !== null,
    goTo,
    search: () => setPanel('search'),
  })
  function resetScroll() {
    if (viewport.current) viewport.current.scrollTop = 0
    if (window.scrollY > 1) window.scrollTo(0, 0)
  }
  function choose(target: PricingModel, keepList = false) {
    remembered.current.set(family.name, model.model_name)
    setBackward(
      family.models.includes(target) && family.models.indexOf(target) < index
    )
    if (!keepList) setList(false)
    setPanel(null)
    resetScroll()
    void navigate({
      to: '/pricing',
      hash: target.model_name,
      hashScrollIntoView: false,
      replace: true,
      resetScroll: false,
    })
  }
  function goTo(position: number) {
    const target = family.models[position]
    if (target) choose(target)
  }
  function switchFamily(group: GalleryFamily) {
    const previous = remembered.current.get(group.name)
    if (group !== family) {
      choose(
        group.models.find((m) => m.model_name === previous) ?? group.models[0],
        true
      )
    }
  }
  const { style } = artwork(model)
  return (
    <main
      className='vlc-gallery'
      ref={root}
      style={style}
      aria-label={t('Model gallery')}
    >
      <div className='vlc-tools'>
        <div className='vlc-groups' role='group' aria-label={t('Groups')}>
          {families.map((group) => {
            const icon =
              group.name === 'Grok' ? 'Grok' : group.models[0].vendor_icon
            return (
              <Button
                key={group.name}
                variant='ghost'
                aria-pressed={group === family}
                onClick={() => switchFamily(group)}
              >
                {icon && getLobeIcon(icon, 20)}
                {group.name}
                <span>{group.models.length}</span>
              </Button>
            )
          })}
        </div>
        <Button
          className='vlc-control vlc-search'
          variant='ghost'
          aria-label={t('Find a model')}
          aria-haspopup='dialog'
          onClick={() => setPanel('search')}
        >
          <Search />
          <span>{t('Find a model')}</span>
          <kbd>/</kbd>
        </Button>
        <Button
          className='vlc-control vlc-toggle'
          variant='ghost'
          aria-label={list ? t('Gallery') : t('List')}
          onClick={() => {
            setList(!list)
            resetScroll()
          }}
        >
          {list ? <GalleryVerticalEnd /> : <List />}
          <span>{list ? t('Gallery') : t('List')}</span>
        </Button>
      </div>
      <div className='vlc-viewport' ref={viewport}>
        {list ? (
          <GalleryList active={model} family={family} onSelect={choose} />
        ) : (
          <section
            key={model.model_name}
            className='vlc-slide'
            data-backward={backward}
          >
            <Portrait model={model} />
            <div className='vlc-info'>
              <ModelHeading model={model} />
              <GalleryRates
                speedSelection={speedSelection}
                model={model}
                index={tiers[model.model_name] ?? 0}
                onChange={(value) =>
                  setTiers((prev) => ({ ...prev, [model.model_name]: value }))
                }
              />
              <div className='vlc-actions'>
                <Button
                  className='vlc-primary'
                  onClick={() => setPanel('connect')}
                  aria-haspopup='dialog'
                >
                  {t('Connect')}
                  <ArrowRight />
                </Button>
                <Button
                  className='vlc-control'
                  variant='ghost'
                  onClick={() => onModelClick(model.model_name)}
                  aria-haspopup='dialog'
                >
                  {t('More details')}
                  <FileText />
                </Button>
              </div>
            </div>
          </section>
        )}
      </div>
      {!list && <Navigation index={index} family={family} goTo={goTo} />}
      {panel === 'search' && (
        <GallerySearch
          families={families}
          onSelect={choose}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'connect' && (
        <GalleryConnection
          model={model}
          endpointMap={endpointMap}
          onClose={() => setPanel(null)}
        />
      )}
    </main>
  )
}
