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
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { PromoCodes } from './components/promo-codes'
import { RedemptionsDialogs } from './components/redemptions-dialogs'
import { RedemptionsPrimaryButtons } from './components/redemptions-primary-buttons'
import { RedemptionsProvider } from './components/redemptions-provider'
import { RedemptionsTable } from './components/redemptions-table'

const route = getRouteApi('/_authenticated/redemption-codes/')

export function Redemptions() {
  const { t } = useTranslation()
  const tab = route.useSearch().tab ?? 'single'
  const navigate = route.useNavigate()
  const [creating, setCreating] = useState(false)
  return (
    <RedemptionsProvider>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>
          {t('Redemption Codes')}
        </SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          {tab === 'promos' ? (
            <Button size='sm' onClick={() => setCreating(true)}>
              <Plus />
              {t('Create promo code')}
            </Button>
          ) : (
            <RedemptionsPrimaryButtons />
          )}
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <Tabs
            className='h-full min-h-0 w-full flex-1 gap-4'
            value={tab}
            onValueChange={(value) => {
              setCreating(false)
              void navigate({
                search: (prev) => ({
                  ...prev,
                  tab: value === 'promos' ? 'promos' : undefined,
                }),
              })
            }}
          >
            <TabsList className='max-w-full'>
              <TabsTrigger value='single'>{t('Single-use codes')}</TabsTrigger>
              <TabsTrigger value='promos'>{t('Promo codes')}</TabsTrigger>
            </TabsList>
            <TabsContent
              value='single'
              className='flex min-h-0 flex-1 flex-col'
            >
              <RedemptionsTable />
            </TabsContent>
            <TabsContent
              value='promos'
              className='min-h-0 flex-1 overflow-auto'
            >
              <PromoCodes creating={creating} onCreatingChange={setCreating} />
            </TabsContent>
          </Tabs>
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <RedemptionsDialogs />
    </RedemptionsProvider>
  )
}
