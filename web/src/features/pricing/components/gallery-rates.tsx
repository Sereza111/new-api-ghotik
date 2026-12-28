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
  ArrowDownRight,
  ArrowUpRight,
  Database,
  Image as ImageIcon,
  Mic,
  Play,
  ReceiptText,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber } from '@/lib/format'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { useBillingTime } from '../hooks/use-billing-time'
import {
  useSpeedPreview,
  type SpeedSelection,
} from '../hooks/use-speed-preview'
import {
  formatGalleryPrice,
  galleryPrices,
  type GalleryRate,
  type GalleryTier,
} from '../lib/gallery-prices'
import { galleryKind } from '../lib/model-gallery'
import type { PricingModel } from '../types'
import { ModelPriceCell } from './model-price-cell'
import { PriceComparison } from './price-comparison'
import { SpeedPicker } from './speed-picker'

function useRates(model: PricingModel) {
  const { i18n } = useTranslation()
  const time = useBillingTime(model.billing_expr)
  useSystemConfigStore((state) => state.config.currency)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const tiers = galleryPrices(
    model,
    time === undefined ? undefined : new Date(time)
  )
  return { tiers, locale }
}

function Rate({
  row,
  locale,
  voice,
}: {
  row: GalleryRate
  locale?: string
  voice: boolean
}) {
  const { t } = useTranslation()
  const { metric, price, reference, discount } = row
  const labels = {
    input: t('Token input'),
    output: t('Token output'),
    cache: t('Cache Read'),
    image: t('Image generation'),
    second: t('Video generation'),
    request: voice ? t('Text to speech') : t('Request'),
  }
  const icons = {
    input: ArrowDownRight,
    output: ArrowUpRight,
    cache: Database,
    image: ImageIcon,
    second: Play,
    request: voice ? Mic : ReceiptText,
  }
  const Icon = icons[metric]
  return (
    <div className='vlc-rate'>
      <dt>
        <Icon aria-hidden='true' />
        {labels[metric]}
      </dt>
      <dd>
        <PriceComparison
          className='vlc-comparison'
          currentPrices={[formatGalleryPrice(price, locale)]}
          referencePrices={
            reference === null
              ? undefined
              : [formatGalleryPrice(reference, locale)]
          }
          discountPercent={
            discount === null ? null : formatNumber(discount, locale)
          }
        />
      </dd>
    </div>
  )
}

function useUnitLabel(tier?: GalleryTier) {
  const { t } = useTranslation()
  switch (tier?.rows[0].metric) {
    case 'second':
      return t('Price per second')
    case 'image':
      return t('Price per image')
    case 'request':
      return t('Price per request')
    default:
      return t('Price per 1M tokens')
  }
}

export function GalleryRates({
  model,
  speedSelection,
  index,
  onChange,
}: {
  model: PricingModel
  speedSelection?: SpeedSelection
  index: number
  onChange: (index: number) => void
}) {
  const { t } = useTranslation()
  const { tiers, locale } = useRates(model)
  const preview = useSpeedPreview(model, speedSelection)
  const tier = tiers[index] ?? tiers[0]
  const unit = useUnitLabel(tier)
  if (!tier) {
    return (
      <div className='vlc-rates'>
        <ModelPriceCell model={model} showExpression={false} />
      </div>
    )
  }
  const label = tier.size ? t('Size') : t('Context')
  const kind = galleryKind(model)
  function tierName(item: GalleryTier) {
    if (item.size) return item.size
    const limit = formatCompactNumber(item.limit, locale)
    return item.above
      ? t('Above {{limit}}', { limit })
      : t('Up to {{limit}}', { limit })
  }
  return (
    <div className='vlc-rates'>
      <div className='vlc-ratehead'>
        <h2>{unit}</h2>
        {tiers.length > 1 && (
          <label>
            <span>{label}</span>
            <NativeSelect
              aria-label={label}
              value={tiers.indexOf(tier)}
              onChange={(event) => onChange(Number(event.currentTarget.value))}
            >
              {tiers.map((item, i) => (
                <NativeSelectOption key={tierName(item)} value={i}>
                  {tierName(item)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        )}
      </div>
      <SpeedPicker preview={preview} />
      <dl
        aria-live='polite'
        aria-atomic='true'
        data-speed={preview.selected?.tier}
      >
        {tier.rows.map((row) => (
          <Rate
            key={row.metric}
            row={
              preview.selected
                ? {
                    ...row,
                    price: row.price * preview.multiplier,
                    reference: null,
                    discount: null,
                  }
                : row
            }
            locale={locale}
            voice={kind === 'voice'}
          />
        ))}
      </dl>
      {model.model_name.startsWith('grok-imagine-') ? (
        <p className='vlc-note vlc-warning'>
          {t(
            'Generation may be limited by the provider. Check availability before connecting.'
          )}
        </p>
      ) : null}
      {model.model_name === 'grok-voice' && (
        <p className='vlc-note'>{t('MP3 audio. Default voice: Eve.')}</p>
      )}
      {kind === 'image' && tiers.length > 1 && (
        <p className='vlc-note'>
          {t('Cost depends on resolution and number of images.')}
        </p>
      )}
    </div>
  )
}

export function GalleryRatePreview({ model }: { model: PricingModel }) {
  const { t } = useTranslation()
  const { tiers, locale } = useRates(model)
  const [first] = tiers
  const unit = useUnitLabel(first)
  if (!first) return <span>{t('More details')}</span>
  const rows = first.rows.filter((row) => row.metric !== 'cache')
  return (
    <span className='vlc-preview'>
      <span>
        {rows.map((row) => formatGalleryPrice(row.price, locale)).join(' / ')}
      </span>
      <small>
        {rows.length === 2 ? t('Input / output per 1M tokens') : unit}
        {first.size ? ` · ${first.size}` : ''}
      </small>
    </span>
  )
}
