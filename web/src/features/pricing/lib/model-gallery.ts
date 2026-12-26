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
import type { CSSProperties } from 'react'

import type { PricingModel } from '../types'

// Only editorial order and artwork live here. Visibility, groups and rates
// always come from the viewer's pricing response.
const featured = [
  'gpt-5.6-sol',
  'gpt-6.3-astra',
  'gpt-5.6-luna',
  'gpt-5.6-terra',
  'gpt-6-sol',
  'gpt-6-astra',
  'gpt-6-luna',
  'gpt-6.1-sol',
  'gpt-6.1-terra',
  'gpt-6.2-sol',
  'gpt-6.2-astra',
  'gpt-image-2.6-sunburst',
  'gpt-image-2.6-flare',
  'gpt-image-2.5-sunburst',
  'gpt-image-2.5-flare',
  'gpt-image-2',
  'grok-4.7',
  'grok-4.6',
  'grok-4.5',
  'grok-imagine-image-2.0',
  'grok-imagine-video-1.5',
  'grok-voice',
]
const sortIndex = new Map(featured.map((name, index) => [name, index]))
const colors = {
  sol: '#ffb363',
  astra: '#a4ccff',
  luna: '#c7dee5',
  terra: '#92c6ff',
  sunburst: '#ffce94',
  flare: '#ff9f85',
  image: '#93e6dd',
  grok: '#c0d3fa',
  imagine: '#d9b4ff',
  video: '#ff9ca7',
  voice: '#96cfff',
}
const variants = new Map<string, [number, number]>([
  ['gpt-6-sol', [112, 10]],
  ['gpt-6-astra', [36, 32]],
  ['gpt-6-luna', [-58, 23]],
  ['gpt-6.1-sol', [-39, -11]],
  ['gpt-6.1-terra', [-26, -25]],
  ['gpt-6.2-sol', [44, 3]],
  ['gpt-6.2-astra', [-25, -18]],
  ['gpt-image-2.5-sunburst', [33, -19]],
  ['gpt-image-2.5-flare', [-64, -67]],
  ['grok-4.6', [35, 32]],
  ['grok-4.5', [-26, -24]],
])

export type GalleryFamily = { name: string; models: PricingModel[] }
export type GalleryKind = 'text' | 'image' | 'video' | 'voice'

export function galleryKind(model: PricingModel): GalleryKind {
  const types = model.supported_endpoint_types ?? []
  if (types.includes('openai-audio-speech')) return 'voice'
  if (types.includes('openai-video')) return 'video'
  if (types.includes('image-generation')) return 'image'
  return 'text'
}

function familyName(model: PricingModel): string {
  if (/^gpt(?:-|$)/i.test(model.model_name)) return 'GPT'
  if (/^grok(?:-|$)/i.test(model.model_name)) return 'Grok'
  return (
    model.vendor_name ||
    model.enable_groups?.find((g) => g && g !== 'auto' && g !== 'default') ||
    'API'
  )
}

export function groupGalleryModels(models: PricingModel[]): GalleryFamily[] {
  const groups = new Map<string, PricingModel[]>()
  const seen = new Set<string>()
  const rank = (model: PricingModel) =>
    sortIndex.get(model.model_name) ?? featured.length
  const sorted = [...models].sort(
    (a, b) => rank(a) - rank(b) || a.model_name.localeCompare(b.model_name)
  )
  for (const m of sorted) {
    if (!m.model_name || seen.has(m.model_name)) continue
    seen.add(m.model_name)
    const name = familyName(m)
    const list = groups.get(name) ?? []
    list.push(m)
    groups.set(name, list)
  }
  return Array.from(groups, ([name, items]) => ({ name, models: items }))
}

export function modelTitle(id: string): string {
  if (!/^(?:gpt|grok)-/i.test(id)) return id
  return id
    .replace(/^gpt-image-/i, 'GPT Image ')
    .replace(/^gpt-([\d.]+)/i, 'GPT-$1')
    .replace(/^grok-/i, 'Grok ')
    .replaceAll(/-(?=[a-z]|\d+\.\d+$)/gi, ' ')
    .replaceAll(/\b[a-z]/g, (s) => s.toUpperCase())
}

function portrait(model: PricingModel): keyof typeof colors {
  const id = model.model_name.toLowerCase()
  for (const art of [
    'sol',
    'astra',
    'luna',
    'terra',
    'sunburst',
    'flare',
  ] as const) {
    if (id.endsWith(`-${art}`)) return art
  }
  const kind = galleryKind(model)
  if (kind === 'image' && id.startsWith('grok-')) return 'imagine'
  if (kind !== 'text') return kind
  return id.startsWith('grok-') ? 'grok' : 'astra'
}

export function artwork(model: PricingModel) {
  const art = portrait(model)
  const [angle, hue] = variants.get(model.model_name) ?? [0, 0]
  const url = `/model-gallery/${art}`
  const style = {
    '--angle': `${angle}deg`,
    '--hue': `${hue}deg`,
    '--accent': colors[art],
  } as CSSProperties
  return { art, url, style }
}
