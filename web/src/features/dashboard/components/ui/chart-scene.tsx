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
import type { ReactNode } from 'react'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import '@/styles/dashboard.css'

interface ChartSceneProps<Value extends string> {
  label: string
  value: Value
  onValueChange: (value: Value) => void
  charts: ReadonlyArray<{
    value: Value
    label: string
    content: ReactNode
  }>
}

export function ChartScene<Value extends string>(
  props: ChartSceneProps<Value>
) {
  return (
    <Tabs
      className='dashboard-chart-scene min-w-0 gap-3'
      value={props.value}
      onValueChange={(value) => {
        const chart = props.charts.find((item) => item.value === value)
        if (chart) props.onValueChange(chart.value)
      }}
    >
      <TabsList
        aria-label={props.label}
        className='dashboard-chart-nav border-border/55 bg-muted/40 h-auto max-w-full flex-wrap justify-start gap-1 rounded-[14px] border p-1'
      >
        {props.charts.map((chart) => (
          <TabsTrigger
            key={chart.value}
            value={chart.value}
            className='h-auto min-h-9 flex-none rounded-[10px] px-3.5 py-1.5 text-xs whitespace-normal sm:text-sm'
          >
            {chart.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {props.charts.map((chart) => (
        <TabsContent
          key={chart.value}
          value={chart.value}
          className='dashboard-chart-panel focus-visible:ring-ring min-w-0 rounded-[18px] focus-visible:ring-2'
        >
          {chart.value === props.value ? chart.content : null}
        </TabsContent>
      ))}
    </Tabs>
  )
}
