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

import { Badge } from '@/components/ui/badge'
import { speedLabel, type SpeedPrice } from '@/lib/service-tier'

export function SpeedBadge(props: { speed: SpeedPrice }) {
  const { t } = useTranslation()
  return (
    <Badge
      variant='outline'
      className={`vl-speed-badge vl-speed-${props.speed.tier}`}
    >
      <Zap aria-hidden='true' fill='currentColor' />
      <span className='sr-only'>{t('Applied service tier')} </span>
      {speedLabel(props.speed)}
    </Badge>
  )
}
