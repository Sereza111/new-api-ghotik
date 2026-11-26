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
import { render, screen, within } from '@testing-library/react'
import { describe, expect, test } from 'vitest'

import { UsageInsightsCharts } from '../usage-insights-charts'
import type { UsageInsightsMetrics } from '../usage-insights-data'

const metrics: UsageInsightsMetrics = {
  promptTokens: 2_000_000,
  completionTokens: 1_000_000,
  totalTokens: 3_000_000,
  cacheTokens: 900_000,
  requestCount: 6,
  comparison: {
    officialCost: 40,
    actualCost: 4,
    savings: 36,
    requestCount: 3,
  },
}

describe('UsageInsightsCharts', () => {
  test('presents the breakdown and the same traffic on both sides of the comparison', () => {
    render(<UsageInsightsCharts metrics={metrics} />)

    const usage = within(screen.getByRole('region', { name: 'Tokens used' }))
    const cost = within(
      screen.getByRole('region', { name: 'Official provider price' })
    )

    expect(usage.getByText('Input tokens')).toBeVisible()
    expect(usage.getByText('Tokens read from cache')).toBeVisible()
    expect(cost.getByText('Official price')).toBeVisible()
    expect(cost.getByText('Our price')).toBeVisible()
    expect(cost.getByText('Estimated savings')).toBeVisible()
    expect(cost.getByText(/3 of 6 requests included/)).toBeVisible()
  })

  test('shows when the observed cost exceeds the reference estimate', () => {
    render(
      <UsageInsightsCharts
        metrics={{
          ...metrics,
          comparison: {
            officialCost: 5,
            actualCost: 10,
            requestCount: 3,
            savings: -5,
          },
        }}
      />
    )

    expect(screen.getByText('Estimated additional cost')).toBeVisible()
    expect(screen.queryByText('Estimated savings')).not.toBeInTheDocument()
  })

  test('omits price figures when requests have no matching reference rates', () => {
    render(<UsageInsightsCharts metrics={{ ...metrics, comparison: null }} />)

    const cost = within(
      screen.getByRole('region', { name: 'Official provider price' })
    )
    expect(cost.getByText('No comparable official prices')).toBeVisible()
    expect(cost.queryByText('Estimated savings')).not.toBeInTheDocument()
    expect(cost.queryByText('Our price')).not.toBeInTheDocument()
  })
})
