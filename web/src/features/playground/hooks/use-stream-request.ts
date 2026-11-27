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
import { useCallback, useEffect, useRef, useState } from 'react'
import { SSE } from 'sse.js'

import { onPlaygroundRequestSettled } from '@/lib/account-usage'
import { getFreshAuthHeaders } from '@/lib/api'

import { API_ENDPOINTS, ERROR_MESSAGES } from '../constants'
import {
  getStreamReadyStateError,
  isStreamClosedReadyState,
  isStreamDoneMessage,
  parseStreamErrorDetails,
  parseStreamMessageUpdates,
} from '../lib'
import { serializePlaygroundRequest } from '../lib/streaming/request-body'
import type { ChatCompletionChunk, ChatCompletionRequest } from '../types'

interface StreamEventSource {
  readyState?: number
  addEventListener: (
    type: string,
    listener: (event: Event & { data?: string; readyState?: number }) => void
  ) => void
  close: () => void
  stream: () => void
}

interface StreamRequestCallbacks {
  onAnnotations?: (annotations: unknown[]) => void
  onUpdate: (type: 'reasoning' | 'content', chunk: string) => void
  onComplete: () => void
  onError: (error: string, errorCode?: string) => void
}

interface StreamRequestControllerRuntime {
  getHeaders: () => Promise<Record<string, string>>
  createSource: (
    payload: ChatCompletionRequest,
    headers: Record<string, string>
  ) => StreamEventSource
  setStreaming: (streaming: boolean) => void
}

export function createStreamRequestController(
  runtime: StreamRequestControllerRuntime
) {
  let source: StreamEventSource | null = null
  let refreshUsage: (() => void) | null = null
  let generation = 0
  let inactivityTimer: ReturnType<typeof setTimeout> | undefined

  const closeActiveSource = (notify: boolean) => {
    clearTimeout(inactivityTimer)
    const activeSource = source
    source = null
    activeSource?.close()
    refreshUsage?.()
    refreshUsage = null
    if (notify) runtime.setStreaming(false)
  }

  const send = async (
    payload: ChatCompletionRequest,
    callbacks: StreamRequestCallbacks
  ) => {
    const requestGeneration = generation + 1
    generation = requestGeneration
    closeActiveSource(true)

    let headers: Record<string, string>
    try {
      headers = await runtime.getHeaders()
    } catch (error: unknown) {
      if (generation !== requestGeneration) return
      callbacks.onError(
        error instanceof Error
          ? error.message
          : ERROR_MESSAGES.STREAM_START_ERROR
      )
      return
    }
    if (generation !== requestGeneration) return

    let nextSource: StreamEventSource
    try {
      nextSource = runtime.createSource(payload, headers)
    } catch (error) {
      callbacks.onError(
        error instanceof Error
          ? error.message
          : ERROR_MESSAGES.STREAM_START_ERROR
      )
      return
    }
    source = nextSource
    refreshUsage = onPlaygroundRequestSettled()
    runtime.setStreaming(true)
    let completed = false
    let receivedFinishReason = false

    const isCurrent = () =>
      generation === requestGeneration && source === nextSource

    const handleError = (errorMessage: string, errorCode?: string) => {
      if (!isCurrent() || completed) return
      completed = true
      closeActiveSource(true)
      callbacks.onError(errorMessage, errorCode)
    }

    const complete = () => {
      if (!isCurrent() || completed) return
      completed = true
      closeActiveSource(true)
      callbacks.onComplete()
    }

    const resetInactivityTimer = () => {
      clearTimeout(inactivityTimer)
      inactivityTimer = setTimeout(
        () => {
          if (receivedFinishReason) complete()
          else handleError(ERROR_MESSAGES.INTERRUPTED)
        },
        5 * 60 * 1000
      )
    }

    nextSource.addEventListener('message', (event) => {
      if (!isCurrent() || completed) return
      resetInactivityTimer()
      const data = event.data ?? ''
      if (isStreamDoneMessage(data)) {
        complete()
        return
      }

      try {
        const response = JSON.parse(data) as ChatCompletionChunk & {
          error?: { message?: string; code?: string }
        }
        if (response.error) {
          const { errorCode, errorMessage } = parseStreamErrorDetails(data)
          handleError(errorMessage, errorCode)
          return
        }
        const updates = parseStreamMessageUpdates(data)

        for (const update of updates) {
          callbacks.onUpdate(update.type, update.chunk)
        }
        const annotations = response.choices?.[0]?.delta?.annotations
        if (Array.isArray(annotations) && annotations.length) {
          callbacks.onAnnotations?.(annotations)
        }
        if (response.choices?.[0]?.finish_reason) {
          // The relay may still be forwarding the usage chunk used for billing.
          // Wait for DONE or EOF instead of cancelling its upstream request.
          receivedFinishReason = true
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to parse SSE message:', error)
        handleError(ERROR_MESSAGES.PARSE_ERROR)
      }
    })

    nextSource.addEventListener('error', (event) => {
      if (!isCurrent() || completed) return
      if (!isStreamClosedReadyState(nextSource.readyState)) {
        // eslint-disable-next-line no-console
        console.error('SSE Error:', event)
        const { errorCode, errorMessage } = parseStreamErrorDetails(event.data)
        handleError(errorMessage, errorCode)
      }
    })

    nextSource.addEventListener('readystatechange', (event) => {
      if (!isCurrent() || completed) return
      const errorMessage = getStreamReadyStateError(
        event.readyState,
        nextSource
      )

      if (errorMessage) {
        handleError(errorMessage)
      } else if (isStreamClosedReadyState(event.readyState)) {
        if (receivedFinishReason) complete()
        else handleError(ERROR_MESSAGES.INTERRUPTED)
      }
    })

    try {
      if (!isCurrent()) return
      resetInactivityTimer()
      nextSource.stream()
    } catch (error: unknown) {
      if (!isCurrent() || completed) return
      // eslint-disable-next-line no-console
      console.error('Failed to start SSE stream:', error)
      handleError(ERROR_MESSAGES.STREAM_START_ERROR)
    }
  }

  const cancel = (notify: boolean) => {
    generation += 1
    closeActiveSource(notify)
  }

  const stop = () => cancel(true)
  const dispose = () => cancel(false)

  return { send, stop, dispose }
}

/**
 * Hook for handling streaming chat completion requests
 */
export function useStreamRequest() {
  const [isStreaming, setIsStreaming] = useState(false)
  const controllerRef = useRef<ReturnType<
    typeof createStreamRequestController
  > | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = createStreamRequestController({
      getHeaders: getFreshAuthHeaders,
      createSource: (payload, headers) =>
        new SSE(API_ENDPOINTS.CHAT_COMPLETIONS, {
          start: false,
          headers,
          method: 'POST',
          payload: serializePlaygroundRequest(payload),
        }) as StreamEventSource,
      setStreaming: setIsStreaming,
    })
  }

  const sendStreamRequest = useCallback(
    (
      payload: ChatCompletionRequest,
      onUpdate: (type: 'reasoning' | 'content', chunk: string) => void,
      onComplete: () => void,
      onError: (error: string, errorCode?: string) => void,
      onAnnotations?: StreamRequestCallbacks['onAnnotations']
    ) =>
      controllerRef.current?.send(payload, {
        onUpdate,
        onAnnotations,
        onComplete,
        onError,
      }),
    []
  )

  const stopStream = useCallback(() => {
    controllerRef.current?.stop()
  }, [])

  useEffect(
    () => () => {
      controllerRef.current?.dispose()
    },
    []
  )

  return {
    sendStreamRequest,
    stopStream,
    isStreaming,
  }
}
