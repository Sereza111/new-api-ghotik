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
import { Link, useSearch } from '@tanstack/react-router'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { PublicLayout } from '@/components/layout'
import { PageTransition } from '@/components/page-transition'
import { Button } from '@/components/ui/button'

import { EmptyState } from './components/empty-state'
import { LoadingSkeleton } from './components/loading-skeleton'
import { ModelCardGrid } from './components/model-card-grid'
import { ModelDetailsDrawer } from './components/model-details'
import { ModelGallery } from './components/model-gallery'
import { PricingSidebar } from './components/pricing-sidebar'
import { PricingTable } from './components/pricing-table'
import { PricingToolbar } from './components/pricing-toolbar'
import { SearchBar } from './components/search-bar'
import { EXCLUDED_GROUPS, VIEW_MODES } from './constants'
import { useFilters } from './hooks/use-filters'
import { usePricingData } from './hooks/use-pricing-data'
import { useSpeedSelection } from './hooks/use-speed-preview'

export function Pricing() {
  const { t } = useTranslation()
  const speedSelection = useSpeedSelection()
  const search = useSearch({ from: '/pricing/' })
  const gallery = !Object.values(search).some((value) => value !== undefined)
  const [selectedModelName, setSelectedModelName] = useState<string | null>(
    null
  )

  const {
    models,
    vendors,
    groupRatio,
    usableGroup,
    endpointMap,
    autoGroups,
    isLoading,
    error,
    refetch,
    priceRate,
    usdExchangeRate,
  } = usePricingData()

  const {
    searchInput,
    sortBy,
    vendorFilter,
    groupFilter,
    quotaTypeFilter,
    endpointTypeFilter,
    tagFilter,
    tokenUnit,
    viewMode,
    showRechargePrice,
    setSearchInput,
    setSortBy,
    setVendorFilter,
    setGroupFilter,
    setQuotaTypeFilter,
    setEndpointTypeFilter,
    setTagFilter,
    setTokenUnit,
    setViewMode,
    setShowRechargePrice,
    filteredModels,
    hasActiveFilters,
    activeFilterCount,
    availableTags,
    clearFilters,
    clearSearch,
  } = useFilters(models || [])

  const handleModelClick = useCallback((modelName: string) => {
    setSelectedModelName(modelName)
  }, [])

  const selectedModel = useMemo(
    () =>
      selectedModelName
        ? (models || []).find(
            (model) => model.model_name === selectedModelName
          ) || null
        : null,
    [models, selectedModelName]
  )

  const availableGroups = useMemo(
    () =>
      Object.keys(usableGroup || {}).filter(
        (g) => !EXCLUDED_GROUPS.includes(g)
      ),
    [usableGroup]
  )

  const handleClearAll = useCallback(() => {
    clearFilters()
    clearSearch()
  }, [clearFilters, clearSearch])

  const renderPricingContent = () => {
    if (filteredModels.length === 0) {
      return (
        <EmptyState
          searchQuery={searchInput}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={handleClearAll}
        />
      )
    }

    if (viewMode === VIEW_MODES.CARD) {
      return (
        <ModelCardGrid
          models={filteredModels}
          onModelClick={handleModelClick}
          priceRate={priceRate}
          usdExchangeRate={usdExchangeRate}
          tokenUnit={tokenUnit}
          showRechargePrice={showRechargePrice}
          selectedGroup={groupFilter}
        />
      )
    }

    return (
      <PricingTable
        models={filteredModels}
        priceRate={priceRate}
        usdExchangeRate={usdExchangeRate}
        tokenUnit={tokenUnit}
        showRechargePrice={showRechargePrice}
        selectedGroup={groupFilter}
        onModelClick={handleModelClick}
      />
    )
  }

  if (isLoading) {
    return (
      <PublicLayout showMainContainer={false}>
        <div className='mx-auto w-full max-w-[1600px] px-4 pt-20 pb-8 sm:px-6 lg:px-8'>
          <LoadingSkeleton viewMode={viewMode} />
        </div>
      </PublicLayout>
    )
  }

  if (error && !models.length) {
    return (
      <PublicLayout>
        <ErrorState onRetry={() => void refetch()} />
      </PublicLayout>
    )
  }

  const endpoints = endpointMap as Record<
    string,
    { path?: string; method?: string }
  >

  const browser = (
    <PageTransition className='mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 pt-20 pb-10 sm:px-6 lg:px-8'>
      <header className='grid gap-4 border-b pb-5 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,42rem)] lg:items-end'>
        <div>
          <div className='flex items-center gap-4'>
            <h1 className='font-serif text-3xl font-semibold'>{t('Models')}</h1>
            {models.length > 0 && (
              <Button
                variant='outline'
                render={<Link to='/pricing' search={{}} />}
              >
                {t('Gallery')}
              </Button>
            )}
          </div>
          <p className='text-muted-foreground mt-1 text-sm'>
            {t('{{count}} models with current pricing and endpoints', {
              count: models?.length || 0,
            })}
          </p>
          <p className='text-muted-foreground/60 mx-auto mt-2 max-w-2xl text-xs leading-relaxed sm:text-sm'>
            {t(
              'Discover curated AI models, compare pricing and capabilities, and choose the right model for every scenario.'
            )}
          </p>
          <SearchBar
            value={searchInput}
            onChange={setSearchInput}
            onClear={clearSearch}
            placeholder={t('Search model name, provider, endpoint, or tag...')}
            className='mx-auto mt-4 max-w-2xl sm:mt-6'
          />
        </div>
      </header>

      <div className='grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]'>
        <PricingSidebar
          quotaTypeFilter={quotaTypeFilter}
          endpointTypeFilter={endpointTypeFilter}
          vendorFilter={vendorFilter}
          groupFilter={groupFilter}
          tagFilter={tagFilter}
          onQuotaTypeChange={setQuotaTypeFilter}
          onEndpointTypeChange={setEndpointTypeFilter}
          onVendorChange={setVendorFilter}
          onGroupChange={setGroupFilter}
          onTagChange={setTagFilter}
          vendors={vendors || []}
          groups={availableGroups}
          groupRatios={groupRatio}
          tags={availableTags}
          models={models || []}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
          className='hover-scrollbar sticky top-20 hidden max-h-[calc(100dvh-6rem)] self-start overflow-y-auto xl:block'
        />

        <main className='min-w-0 space-y-4'>
          <PricingToolbar
            filteredCount={filteredModels.length}
            totalCount={models?.length}
            sortBy={sortBy}
            onSortChange={setSortBy}
            tokenUnit={tokenUnit}
            onTokenUnitChange={setTokenUnit}
            showRechargePrice={showRechargePrice}
            onRechargePriceChange={setShowRechargePrice}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            quotaTypeFilter={quotaTypeFilter}
            endpointTypeFilter={endpointTypeFilter}
            vendorFilter={vendorFilter}
            groupFilter={groupFilter}
            tagFilter={tagFilter}
            onQuotaTypeChange={setQuotaTypeFilter}
            onEndpointTypeChange={setEndpointTypeFilter}
            onVendorChange={setVendorFilter}
            onGroupChange={setGroupFilter}
            onTagChange={setTagFilter}
            vendors={vendors || []}
            groups={availableGroups}
            groupRatios={groupRatio}
            tags={availableTags}
            models={models || []}
            hasActiveFilters={hasActiveFilters}
            activeFilterCount={activeFilterCount}
            onClearFilters={clearFilters}
          />

          {renderPricingContent()}
        </main>
      </div>
    </PageTransition>
  )

  return (
    <PublicLayout showMainContainer={false}>
      {gallery && models.length > 0 ? (
        <ModelGallery
          speedSelection={speedSelection}
          models={models}
          endpointMap={endpoints}
          onModelClick={handleModelClick}
          detailsOpen={Boolean(selectedModel)}
        />
      ) : (
        browser
      )}
      {selectedModel && (
        <ModelDetailsDrawer
          speedSelection={speedSelection}
          open={Boolean(selectedModel)}
          onOpenChange={(open) => {
            if (!open) setSelectedModelName(null)
          }}
          model={selectedModel}
          groupRatio={groupRatio || {}}
          usableGroup={usableGroup || {}}
          endpointMap={endpoints}
          autoGroups={autoGroups || []}
          priceRate={priceRate ?? 1}
          usdExchangeRate={usdExchangeRate ?? 1}
          tokenUnit={tokenUnit}
          showRechargePrice={showRechargePrice}
        />
      )}
    </PublicLayout>
  )
}
