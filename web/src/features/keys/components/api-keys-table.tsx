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
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { flexRender, type Row } from '@tanstack/react-table'
import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  DISABLED_ROW_DESKTOP,
  DISABLED_ROW_MOBILE,
  DATA_TABLE_VIEW_MODES,
  DataTableCardGrid,
  DataTablePage,
  useDataTableViewMode,
  useDebouncedColumnFilter,
  useDataTable,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { useConnectionTour } from '@/features/onboarding/store'
import { useMediaQuery } from '@/hooks'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { createServerError } from '@/lib/server-error-message'

import '@/styles/api-key-cards.css'

import { getApiKeys, searchApiKeys } from '../api'
import {
  API_KEY_STATUS,
  API_KEY_STATUS_OPTIONS,
  API_KEY_STATUSES,
  ERROR_MESSAGES,
} from '../constants'
import type { ApiKey } from '../types'
import { ApiKeyQuotaCell } from './api-key-quota-cell'
import { ApiKeyActivityCell } from './api-key-timestamp-cell'
import {
  ApiKeyCell,
  ModelLimitsCell,
  IpRestrictionsCell,
} from './api-keys-cells'
import { useApiKeysColumns } from './api-keys-columns'
import { useApiKeys } from './api-keys-provider'
import { DataTableBulkActions } from './data-table-bulk-actions'
import { DataTableRowActions } from './data-table-row-actions'

const route = getRouteApi('/_authenticated/keys/')
const API_KEYS_COLUMN_VISIBILITY_STORAGE_KEY = 'api-keys:column-visibility'
const DEFAULT_COLUMN_VISIBILITY = {
  group: false,
  model_limits: false,
  allow_ips: false,
  expired_time: false,
}
function isDisabledApiKeyRow(apiKey: ApiKey) {
  return apiKey.status !== API_KEY_STATUS.ENABLED
}

function ApiKeyCard({ row, now }: { row: Row<ApiKey>; now: number }) {
  const { t } = useTranslation()
  const apiKey = row.original
  const statusConfig = API_KEY_STATUSES[apiKey.status]
  const groupCell = row.getAllCells().find((cell) => cell.column.id === 'group')
  const expiryCell = row
    .getAllCells()
    .find((cell) => cell.column.id === 'expired_time')

  return (
    <div className='min-w-0 text-xs leading-4'>
      <div className='flex items-start gap-2'>
        <Checkbox
          aria-label={t('Select row')}
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          className='mt-0.5 shrink-0'
        />
        <div className='min-w-0 flex-1'>
          <div className='text-sm leading-5 font-semibold [overflow-wrap:anywhere]'>
            {apiKey.name}
          </div>
          <ApiKeyCell apiKey={apiKey} />
        </div>
        {statusConfig && (
          <StatusBadge
            label={t(statusConfig.label)}
            variant={statusConfig.variant}
            copyable={false}
            type='text'
            className='shrink-0 text-xs'
          />
        )}
      </div>
      <div className='my-2 min-w-0'>
        <ApiKeyQuotaCell apiKey={apiKey} now={now} variant='card' />
      </div>
      <Collapsible>
        <div className='border-border/60 flex flex-wrap items-center justify-between gap-2 border-t pt-2'>
          <DataTableRowActions row={row} />
          <CollapsibleTrigger
            render={<Button variant='ghost' size='sm' />}
            className='text-muted-foreground group'
          >
            {t('Details')}{' '}
            <ChevronDown
              aria-hidden='true'
              className='size-3.5 group-aria-expanded:rotate-180'
            />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className='min-w-0 space-y-3 pt-3'>
          <div className='min-w-0'>
            {groupCell &&
              flexRender(
                groupCell.column.columnDef.cell,
                groupCell.getContext()
              )}
          </div>
          <div className='flex flex-wrap items-center gap-x-5 gap-y-1'>
            <ModelLimitsCell apiKey={apiKey} detailsTrigger='click' />
            <IpRestrictionsCell apiKey={apiKey} detailsTrigger='click' />
          </div>

          <div className='grid grid-cols-3 items-start gap-3 border-t pt-2'>
            <div className='col-span-2 min-w-0'>
              <ApiKeyActivityCell apiKey={apiKey} now={now} layout='columns' />
            </div>
            <div className='min-w-0 space-y-1 [&_[data-slot=status-badge]]:text-xs [&_[data-slot=status-badge]]:font-normal'>
              <div className='text-muted-foreground'>{t('Expires')}</div>
              {expiryCell &&
                flexRender(
                  expiryCell.column.columnDef.cell,
                  expiryCell.getContext()
                )}
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

export function ApiKeysTable() {
  const { t } = useTranslation()
  const { refreshTrigger } = useApiKeys()
  const [now, setNow] = useState(() => Date.now())
  const tourPhase = useConnectionTour((state) => state.phase)
  const columns = useApiKeysColumns(now)
  const isMobile = useMediaQuery('(max-width: 640px)')
  const [viewMode, setViewMode] = useDataTableViewMode({
    defaultMode: DATA_TABLE_VIEW_MODES.TABLE,
    storageKey: 'api-keys:view-mode',
  })

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(Date.now())
    }, 30_000)

    return () => window.clearInterval(intervalId)
  }, [])

  const {
    globalFilter,
    onGlobalFilterChange,
    columnFilters,
    onColumnFiltersChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search: route.useSearch(),
    navigate: route.useNavigate(),
    pagination: { defaultPage: 1, defaultPageSize: 20 },
    globalFilter: { enabled: true, key: 'filter' },
    columnFilters: [
      { columnId: 'status', searchKey: 'status', type: 'array' },
      { columnId: '_tokenSearch', searchKey: 'token', type: 'string' },
    ],
  })

  const {
    value: tokenFilter,
    inputValue: tokenFilterInput,
    setInputValue: setTokenFilterInput,
  } = useDebouncedColumnFilter({
    columnFilters,
    columnId: '_tokenSearch',
    onColumnFiltersChange,
  })
  const shouldSearch = Boolean(globalFilter?.trim() || tokenFilter.trim())

  // Fetch data with React Query
  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'keys',
      pagination.pageIndex + 1,
      pagination.pageSize,
      globalFilter,
      tokenFilter,
      refreshTrigger,
    ],
    queryFn: async () => {
      const result = shouldSearch
        ? await searchApiKeys({
            keyword: globalFilter,
            token: tokenFilter,
            p: pagination.pageIndex + 1,
            size: pagination.pageSize,
          })
        : await getApiKeys({
            p: pagination.pageIndex + 1,
            size: pagination.pageSize,
          })

      if (!result.success) {
        throw createServerError(
          result,
          t(
            shouldSearch
              ? ERROR_MESSAGES.SEARCH_FAILED
              : ERROR_MESSAGES.LOAD_FAILED
          )
        )
      }

      return {
        items: result.data?.items || [],
        total: result.data?.total || 0,
      }
    },
    placeholderData: (previousData) => previousData,
  })

  const apiKeys = data?.items || []

  useEffect(() => {
    if (tourPhase !== 'keys' || isFetching) return
    const hasUsableKey = data?.items.some(
      (key) =>
        key.status === API_KEY_STATUS.ENABLED &&
        (key.expired_time === -1 || key.expired_time * 1000 > now) &&
        (key.unlimited_quota || key.remain_quota > 0)
    )
    if (hasUsableKey) useConnectionTour.getState().keyReady()
  }, [data, isFetching, now, tourPhase])

  const { table } = useDataTable({
    data: apiKeys,
    columns,
    enableRowSelection: true,
    getRowId: (apiKey) => String(apiKey.id),
    initialColumnVisibility: DEFAULT_COLUMN_VISIBILITY,
    columnFilters,
    columnVisibilityStorageKey: API_KEYS_COLUMN_VISIBILITY_STORAGE_KEY,
    globalFilter,
    pagination,
    globalFilterFn: () => true,
    onPaginationChange,
    onGlobalFilterChange,
    onColumnFiltersChange,
    manualPagination: true,
    totalCount: data?.total || 0,
    ensurePageInRange,
  })

  const columnVisibility = table.getState().columnVisibility
  useEffect(() => {
    // Restore the dates hidden by the previous default when adopting the combined time column.
    if (
      columnVisibility.activity_time === undefined &&
      columnVisibility.created_time === false &&
      columnVisibility.accessed_time === false &&
      columnVisibility.expired_time === false
    ) {
      table.setColumnVisibility((previous) => ({
        ...previous,
        activity_time: true,
        expired_time: true,
      }))
    }
  }, [columnVisibility, table])

  const emptyTitle = t('No API Keys Found')
  const emptyDescription = t(
    'No API keys available. Create your first API key to get started.'
  )
  const renderCard = (row: Row<ApiKey>) => <ApiKeyCard row={row} now={now} />
  const getCardClassName = (row: Row<ApiKey>) =>
    isDisabledApiKeyRow(row.original) ? DISABLED_ROW_MOBILE : undefined

  return (
    <DataTablePage
      table={table}
      columns={columns}
      isLoading={isLoading}
      isFetching={isFetching}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      enableCardView={!isMobile}
      viewMode={viewMode}
      onViewModeChange={setViewMode}
      renderCard={renderCard}
      cardGridClassName='api-key-card-grid'
      skeletonKeyPrefix='api-keys-skeleton'
      applyHeaderSize
      showMobileBulkActions
      toolbarProps={{
        hideViewOptions: isMobile || viewMode === DATA_TABLE_VIEW_MODES.CARD,
        searchPlaceholder: t('Filter by name...'),
        searchDebounceMs: 500,
        additionalSearch: (
          <Input
            placeholder={t('Filter by API key...')}
            aria-label={t('Filter by API key...')}
            value={tokenFilterInput}
            onChange={(e) => setTokenFilterInput(e.target.value)}
            className='w-full sm:w-50 lg:w-60'
          />
        ),
        filters: [
          {
            columnId: 'status',
            title: t('Status'),
            options: API_KEY_STATUS_OPTIONS,
            singleSelect: true,
          },
        ],
      }}
      mobile={
        <DataTableCardGrid
          table={table}
          isLoading={isLoading}
          renderCard={renderCard}
          getRowClassName={getCardClassName}
          gridClassName='api-key-card-grid'
          emptyTitle={emptyTitle}
          emptyDescription={emptyDescription}
        />
      }
      getRowClassName={
        viewMode === DATA_TABLE_VIEW_MODES.CARD
          ? getCardClassName
          : (row) =>
              isDisabledApiKeyRow(row.original)
                ? DISABLED_ROW_DESKTOP
                : undefined
      }
      bulkActions={<DataTableBulkActions table={table} />}
    />
  )
}
