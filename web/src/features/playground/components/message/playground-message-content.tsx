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
import { FileTextIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import {
  CodeBlock,
  CodeBlockCopyButton,
} from '@/components/ai-elements/code-block'
import { Loader } from '@/components/ai-elements/loader'
import { MessageContent } from '@/components/ai-elements/message'
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from '@/components/ai-elements/reasoning'
import { Response } from '@/components/ai-elements/response'
import { Shimmer } from '@/components/ai-elements/shimmer'
import {
  Source,
  Sources,
  SourcesContent,
  SourcesTrigger,
} from '@/components/ai-elements/sources'
import { cn } from '@/lib/utils'

import { MESSAGE_STATUS } from '../../constants'
import {
  getMessageAlignmentClass,
  getMessageContentState,
  isErrorMessage,
  type MessageAlignment,
} from '../../lib'
import { getMessageContentStyles } from '../../lib/message/message-styles'
import type { Message } from '../../types'
import { GeneratedImageGrid } from './generated-image-grid'
import { MessageError } from './message-error'
import { MessageMetadata } from './message-metadata'

type PlaygroundMessageContentProps = {
  actions: ReactNode
  alignment: MessageAlignment
  errorActions?: ReactNode
  isSourceVisible?: boolean
  message: Message
  versionContent: string
}

export function PlaygroundMessageContent({
  actions,
  alignment,
  errorActions,
  isSourceVisible = false,
  message,
  versionContent,
}: PlaygroundMessageContentProps) {
  const { t } = useTranslation()
  const {
    displayContent,
    hasReasoning,
    hasSources,
    reasoningContent,
    showLoader,
    showMessageContent,
    sources,
  } = getMessageContentState(message, versionContent)
  const isError = isErrorMessage(message)
  const images = message.images ?? []
  const hasImages = images.length > 0
  const inputImages = message.inputImages ?? []
  const hasInputImages = inputImages.length > 0
  const inputFiles = message.inputFiles ?? []
  const hasInputFiles = inputFiles.length > 0
  const isMessageFinal =
    message.status !== MESSAGE_STATUS.LOADING &&
    message.status !== MESSAGE_STATUS.STREAMING

  return (
    <div
      className={cn(
        'flex w-full min-w-0 flex-col',
        getMessageAlignmentClass(alignment)
      )}
    >
      {hasSources && (
        <Sources>
          <SourcesTrigger count={sources.length} />
          <SourcesContent>
            {sources.map((source) => (
              <Source
                href={source.href}
                key={`${source.href}-${source.title}`}
                title={source.title}
              />
            ))}
          </SourcesContent>
        </Sources>
      )}

      {hasReasoning && (
        <Reasoning
          defaultOpen
          duration={message.reasoning?.duration}
          isStreaming={message.isReasoningStreaming}
        >
          <ReasoningTrigger />
          <ReasoningContent>{reasoningContent}</ReasoningContent>
        </Reasoning>
      )}

      {showLoader && (
        <div className='flex items-center gap-2 py-2'>
          <Loader />
          <Shimmer className='text-sm' duration={1}>
            {t('Responding...')}
          </Shimmer>
        </div>
      )}

      {isError && (
        <>
          <MessageError message={message} className='mb-2' />
          <MessageMetadata alignment={alignment} message={message} />
          {errorActions}
        </>
      )}

      {!isError &&
        (showMessageContent ||
          hasImages ||
          hasInputImages ||
          hasInputFiles) && (
          <>
            {hasInputImages && (
              <div className='mb-3 grid w-full max-w-md grid-cols-3 gap-2 sm:grid-cols-4'>
                {inputImages.map((image, index) => (
                  <img
                    alt={t('Image')}
                    className='border-border/70 bg-muted/20 aspect-square size-full rounded-xl border object-cover'
                    decoding='async'
                    height={320}
                    // A sent turn's media positions are immutable; duplicate images are valid.
                    // oxlint-disable-next-line react/no-array-index-key
                    key={`${message.key}-image-${index}`}
                    loading='lazy'
                    src={image}
                    width={320}
                  />
                ))}
              </div>
            )}
            {hasInputFiles && (
              <div className='mb-2 flex w-full max-w-md flex-wrap gap-2'>
                {inputFiles.map((file) => (
                  <div
                    aria-label={`${t('File')}: ${file.filename}`}
                    className='border-border/70 bg-muted/30 flex max-w-full min-w-0 items-center gap-2 rounded-md border px-2.5 py-2 text-sm'
                    key={file.id}
                  >
                    <FileTextIcon className='size-4 shrink-0' />
                    <span className='truncate'>{file.filename}</span>
                  </div>
                ))}
              </div>
            )}
            {hasImages && <GeneratedImageGrid images={images} />}
            {showMessageContent &&
              (isSourceVisible ? (
                <CodeBlock
                  code={versionContent}
                  className='my-0 group-[.is-assistant]:w-full group-[.is-assistant]:max-w-[78ch]'
                  collapsedLines={24}
                  defaultCollapsed={false}
                  language='markdown'
                  maxExpandedLines={48}
                  showLineNumbers
                  showToolbar
                  title={t('Raw response')}
                >
                  <CodeBlockCopyButton />
                </CodeBlock>
              ) : (
                <MessageContent
                  variant='flat'
                  className={cn(getMessageContentStyles())}
                >
                  <Response final={isMessageFinal}>{displayContent}</Response>
                </MessageContent>
              ))}
            <MessageMetadata alignment={alignment} message={message} />
            {actions}
          </>
        )}
    </div>
  )
}
