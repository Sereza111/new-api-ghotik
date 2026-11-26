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
import { getRouteApi } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout/components/section-page-layout'
import { Skeleton } from '@/components/ui/skeleton'

import {
  DASHBOARD_DEFAULT_SECTION,
  type DashboardSectionId,
} from './section-registry'

const route = getRouteApi('/_authenticated/dashboard/$section')

const OverviewDashboard = lazy(() =>
  import('./components/overview/overview-dashboard').then((module) => ({
    default: module.OverviewDashboard,
  }))
)
const AnalyticsDashboard = lazy(() =>
  import('./analytics-dashboard').then((module) => ({
    default: module.AnalyticsDashboard,
  }))
)

export function Dashboard() {
  const { t } = useTranslation()
  const params = route.useParams()
  const section = (params.section ??
    DASHBOARD_DEFAULT_SECTION) as DashboardSectionId
  const overview = section === 'overview'

  return (
    <Suspense
      fallback={
        <SectionPageLayout>
          <SectionPageLayout.Title>
            {overview ? t('Overview') : t('Dashboard')}
          </SectionPageLayout.Title>
          <SectionPageLayout.Content>
            <div aria-busy='true' className='flex flex-col gap-4'>
              <Skeleton className='h-24 w-full rounded-xl' />
              <Skeleton className='h-[300px] w-full rounded-xl sm:h-96' />
            </div>
          </SectionPageLayout.Content>
        </SectionPageLayout>
      }
    >
      {overview ? (
        <OverviewDashboard />
      ) : (
        <AnalyticsDashboard section={section} />
      )}
    </Suspense>
  )
}
