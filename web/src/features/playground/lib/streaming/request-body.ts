import i18next from 'i18next'

import { useSystemConfigStore } from '@/stores/system-config-store'

import type { ChatCompletionRequest, ImageGenerationRequest } from '../../types'

export function getPlaygroundRequestLimitMiB(configured?: number) {
  return configured && configured > 0 ? configured : 128
}

export function serializePlaygroundRequest(
  payload: ChatCompletionRequest | ImageGenerationRequest
): string {
  const body = JSON.stringify(payload)
  const size = getPlaygroundRequestLimitMiB(
    useSystemConfigStore.getState().config.maxRequestBodyMiB
  )
  const limit = size * 1024 * 1024
  // UTF-8 needs at most three bytes per UTF-16 code unit. Measure only
  // near the boundary; base64 attachments are ASCII.
  if (
    body.length > limit ||
    (body.length * 3 > limit && new Blob([body]).size > limit)
  ) {
    throw new Error(
      i18next.t(
        'This conversation exceeds the {{size}} MiB request limit. Remove attachments or start a new chat.',
        { size }
      )
    )
  }
  return body
}
