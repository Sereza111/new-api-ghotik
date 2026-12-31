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
import { Activity, ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { FortuneAtmosphere } from '@/features/home/components/fortune-atmosphere'
import { useSystemConfig } from '@/hooks/use-system-config'

import './auth-layout.css'

type AuthLayoutProps = {
  children: React.ReactNode
}

function LunarOrbit() {
  return (
    <div aria-hidden='true' className='vl-auth-orbit'>
      <svg viewBox='0 0 640 640' fill='none'>
        <g stroke='currentColor'>
          <circle cx='320' cy='320' r='266' opacity='.23' />
          <circle
            cx='320'
            cy='320'
            r='278'
            strokeDasharray='1 6.28'
            opacity='.5'
          />
          <path d='M320 2V80M320 560V638M2 320H80M560 320H638' opacity='.4' />
          <path d='M36 320l6-6 6 6-6 6zM592 320l6-6 6 6-6 6zM320 36l6 6-6 6-6-6zM320 592l6 6-6 6-6-6z' />
          <path
            d='M-10 320a330 95 0 0 1 660 0'
            pathLength='1000'
            strokeDasharray='227 546 227'
            transform='rotate(-25 320 320)'
            opacity='.5'
          />
        </g>
      </svg>
      <img
        src='/model-gallery/luna.webp'
        srcSet='/model-gallery/luna-sm.webp 672w, /model-gallery/luna.webp 1430w'
        sizes='(max-width: 899px) 200px, 52vw'
        alt=''
        fetchPriority='low'
        draggable={false}
      />
      <svg viewBox='0 0 640 640' fill='none'>
        <g transform='rotate(-25 320 320)'>
          <path
            d='M-10 320a330 95 0 0 0 660 0'
            stroke='currentColor'
            opacity='.53'
          />
          <circle cx='584' cy='377' r='4' fill='currentColor' />
          <circle cx='584' cy='377' r='9' stroke='currentColor' opacity='.5' />
        </g>
        <path
          d='M139 98v28m-14-14h28m352 380v36m-18-18h36'
          stroke='currentColor'
          opacity='.72'
        />
        <path
          d='M139 100l2 10 10 2-10 2-2 10-2-10-10-2 10-2zM505 493l3 14 14 3-14 3-3 14-3-14-14-3 14-3z'
          fill='currentColor'
        />
      </svg>
    </div>
  )
}

export function AuthLayout({ children }: AuthLayoutProps) {
  const { t } = useTranslation()
  const { systemName, logo, loading } = useSystemConfig()

  return (
    <main data-auth-layout='gothic' className='vl-auth'>
      <aside className='vl-auth-art'>
        <FortuneAtmosphere />
        <Link to='/' className='vl-auth-brand'>
          {loading ? (
            <Skeleton className='h-8 w-28' />
          ) : (
            <>
              <img src={logo} alt='' width='32' height='32' />
              {systemName}
            </>
          )}
        </Link>
        <LunarOrbit />
        <div className='vl-auth-caption'>
          <p>{t('One key. Every model.')}</p>
          <Link to='/service-status'>
            <Activity aria-hidden='true' size={16} />
            {t('Live service status')}
            <ArrowUpRight aria-hidden='true' size={15} />
          </Link>
        </div>
      </aside>

      <section className='vl-auth-workspace'>
        <div className='vl-auth-panel'>{children}</div>
      </section>
    </main>
  )
}
