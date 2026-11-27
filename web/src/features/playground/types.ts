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
// Message types
export type MessageRole = 'user' | 'assistant' | 'system'

export type MessageStatus = 'loading' | 'streaming' | 'complete' | 'error'

export type PlaygroundMessageLayoutMode = 'alternating' | 'left'

export type PlaygroundLane = 'primary' | 'secondary'

export type ReasoningEffort =
  | 'none'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max'

export interface MessageVersion {
  id: string
  content: string
}

export type MessageSource = { href: string; title: string }

export interface Message {
  key: string
  from: MessageRole
  versions: MessageVersion[]
  createdAt?: number
  startedAt?: number
  completedAt?: number
  durationMs?: number
  sources?: MessageSource[]
  reasoning?: {
    content: string
    duration: number
    startedAt?: number
    completedAt?: number
    durationMs?: number
  }
  isReasoningStreaming?: boolean
  isReasoningComplete?: boolean
  isContentComplete?: boolean
  status?: MessageStatus
  errorCode?: string | null
  images?: GeneratedImage[]
  inputImages?: string[]
  inputFiles?: InputFileAttachment[]
  lane?: PlaygroundLane
  turnId?: string
}

export interface InputFileAttachment {
  id: string
  filename: string
  dataUrl: string
}

export interface GeneratedImage {
  id: string
  src: string
  format?: 'png' | 'jpeg' | 'webp' | 'gif' | 'svg'
  revisedPrompt?: string
}

// API payload types
export interface ChatCompletionMessage {
  role: MessageRole
  content: string | ContentPart[]
}

export interface ContentPart {
  type: 'text' | 'image_url' | 'file'
  text?: string
  image_url?: {
    url: string
  }
  file?: {
    filename: string
    file_data: string
  }
}

export interface ChatCompletionRequest {
  model: string
  group?: string
  messages: ChatCompletionMessage[]
  stream: boolean
  temperature?: number
  top_p?: number
  max_tokens?: number
  frequency_penalty?: number
  presence_penalty?: number
  seed?: number
  reasoning_effort?: ReasoningEffort
  web_search_options?: {
    search_context_size?: 'low' | 'medium' | 'high'
  }
}

export interface ChatCompletionChunk {
  id: string
  object: string
  created: number
  model: string
  choices: Array<{
    index: number
    delta: {
      role?: MessageRole
      annotations?: unknown
      content?: string
      reasoning_content?: string | null
      reasoning?: string | null
    }
    finish_reason: string | null
  }>
}

export interface ChatCompletionResponse {
  id: string
  object: string
  created: number
  model: string
  choices: Array<{
    index: number
    message: {
      role: MessageRole
      annotations?: unknown
      content: string
      reasoning_content?: string | null
      reasoning?: string | null
    }
    finish_reason: string
  }>
  usage?: {
    prompt_tokens: number
    completion_tokens: number
    total_tokens: number
  }
}

export interface ImageGenerationRequest {
  model: string
  group?: string
  prompt: string
  n: number
  quality: 'medium'
  size: '1024x1024'
  images?: Array<{ image_url: string }>
}

export interface ImageGenerationResponse {
  created?: number
  output_format?: string
  data: Array<{
    url?: string
    b64_json?: string
    output_format?: string
    revised_prompt?: string
  }>
}

// Configuration types
export interface PlaygroundComparisonConfig {
  enabled: boolean
  model: string
  group: string
}

export interface PlaygroundConfig {
  model: string
  group: string
  temperature: number
  top_p: number
  max_tokens: number
  frequency_penalty: number
  presence_penalty: number
  seed: number | null
  stream: boolean
  reasoning_effort: ReasoningEffort
  web_search_enabled: boolean
  comparison: PlaygroundComparisonConfig
}

export interface ParameterEnabled {
  temperature: boolean
  top_p: boolean
  max_tokens: boolean
  frequency_penalty: boolean
  presence_penalty: boolean
  seed: boolean
}

export interface PlaygroundSessionSummary {
  id: string
  title: string
  model: string
  message_count: number
  revision: number
  created_at: number
  updated_at: number
}

export interface PlaygroundSessionDetail extends PlaygroundSessionSummary {
  config: PlaygroundConfig
  parameter_enabled: ParameterEnabled
  messages: Message[]
}

export interface PlaygroundSessionInput {
  title?: string
  config?: PlaygroundConfig
  parameter_enabled?: ParameterEnabled
  messages?: Message[]
}

export interface PlaygroundSessionUpdate extends PlaygroundSessionInput {
  revision: number
}

// Model and group options
export interface ModelOption {
  label: string
  value: string
}

export interface GroupOption {
  label: string
  value: string
  ratio: number | string
  desc?: string
}
