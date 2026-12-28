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
import { Zap } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { toIntlLocale } from '@/i18n/languages'
import { speedLabel } from '@/lib/service-tier'

import type { useSpeedPreview } from '../hooks/use-speed-preview'

export function SpeedPicker(props: {
  preview: ReturnType<typeof useSpeedPreview>
  detailed?: boolean
}) {
  const { t, i18n } = useTranslation()
  const preview = props.preview
  if (!preview.options.length) return null
  const promo = preview.options.find((p) => p.valid_until && p.next_multiplier)
  const showPromo =
    promo?.valid_until &&
    (props.detailed || preview.selected?.tier === promo.tier)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  return (
    <div className='vl-price-preview'>
      <ToggleGroup
        className='vl-speed-picker'
        size='sm'
        spacing={1}
        aria-label={t('Compare service tier prices')}
        value={[preview.selected?.tier ?? 'default']}
        onValueChange={(values) => {
          if (values.length) preview.choose(values[0])
        }}
      >
        <ToggleGroupItem value='default'>{t('Standard')}</ToggleGroupItem>
        {preview.options.map((speed) => (
          <ToggleGroupItem
            key={speed.tier}
            value={speed.tier}
            className={`vl-speed-${speed.tier}`}
          >
            <Zap aria-hidden='true' fill='currentColor' />
            {speedLabel(speed)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {props.detailed && (
        <p>
          {t(
            'Multipliers apply to token prices, including cache. Choose the mode in your client.'
          )}
        </p>
      )}
      {showPromo && promo?.valid_until ? (
        <p>
          {t('UltraFast ×{{rate}} until {{date}} UTC, then ×{{next}}', {
            rate: promo.multiplier,
            date: new Intl.DateTimeFormat(locale, {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'UTC',
              hourCycle: 'h23',
            }).format(promo.valid_until * 1000),
            next: promo.next_multiplier,
          })}
        </p>
      ) : null}
    </div>
  )
}
