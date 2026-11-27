import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { DEFAULT_CONFIG, DEFAULT_PARAMETER_ENABLED } from '../../../constants'
import { createUserMessage } from '../../../lib/message/message-utils'
import { buildChatCompletionPayload } from '../../../lib/streaming/payload-builder'
import { PlaygroundInput } from '../playground-input'

function renderInput(
  generating = false,
  onSubmit: () => void | Promise<void> = vi.fn(),
  model = 'claude-opus-4-6'
) {
  const onStop = vi.fn()
  const onConfigChange = vi.fn()
  render(
    <PlaygroundInput
      config={{ ...DEFAULT_CONFIG, model }}
      onSubmit={onSubmit}
      onStop={onStop}
      disabled={generating}
      isGenerating={generating}
      models={[{ value: model, label: model }]}
      modelValue={model}
      onModelChange={vi.fn()}
      groups={[]}
      groupValue='default'
      onGroupChange={vi.fn()}
      onConfigChange={onConfigChange}
    />
  )
  return { onStop, onConfigChange }
}

afterEach(() => vi.unstubAllGlobals())

test('keeps Stop usable while the request disables the composer', async () => {
  const user = userEvent.setup()
  const { onStop } = renderInput(true)
  const stop = screen.getByRole('button', { name: 'Stop' })
  expect(stop).toBeEnabled()
  await user.click(stop)
  expect(onStop).toHaveBeenCalledOnce()
})

test('sends every picked, pasted and dropped attachment above the old size and count limits', async () => {
  const data = new Map<string, File>()
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL(file: File) {
        data.set(`blob:${file.name}`, file)
        return `blob:${file.name}`
      }
      static revokeObjectURL() {}
    }
  )
  const files = Array.from(
    { length: 21 },
    (_, index) =>
      new File(
        [index === 0 ? new Uint8Array(21 * 1024 * 1024) : String(index)],
        `file-${index}.pdf`,
        { type: 'application/pdf' }
      )
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => ({ blob: async () => data.get(url) }))
  )
  const submit = vi.fn()
  renderInput(false, submit)
  fireEvent.change(screen.getByLabelText('Upload files'), {
    target: { files: files.slice(0, 10) },
  })
  const textarea = screen.getByRole('textbox', { name: 'Message' })
  const form = textarea.closest('form')
  if (!form) throw new Error('Composer form not found')
  fireEvent.paste(textarea, {
    clipboardData: {
      items: files
        .slice(10, 15)
        .map((file) => ({ kind: 'file', getAsFile: () => file })),
    },
  })
  fireEvent.drop(form, {
    dataTransfer: { files: files.slice(15), types: ['Files'] },
  })
  expect(screen.getByText('file-0.pdf')).toBeVisible()
  expect(screen.getByText('file-20.pdf')).toBeVisible()
  fireEvent.submit(form)
  await waitFor(() => expect(submit).toHaveBeenCalledOnce(), { timeout: 8000 })
  const [text, images, attachments] = submit.mock.calls[0]
  const payload = buildChatCompletionPayload(
    [createUserMessage(text, 0, images, attachments)],
    DEFAULT_CONFIG,
    DEFAULT_PARAMETER_ENABLED
  )
  const content = payload.messages[0].content
  if (!Array.isArray(content)) {
    throw new Error('Expected multipart message content')
  }
  const documents = content.filter((part) => part.type === 'file')
  expect(documents.map((part) => part.file?.filename)).toEqual(
    files.map((file) => file.name)
  )
  expect(documents[0].file?.file_data.length).toBeGreaterThan(28 * 1024 * 1024)
})

test('offers reasoning as an accessible choice without a parameter or search toggle', async () => {
  const user = userEvent.setup()
  const { onConfigChange } = renderInput()
  expect(
    screen.queryByRole('button', { name: 'Parameters' })
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Enable web search' })
  ).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Reasoning effort/ }))
  await user.click(await screen.findByRole('menuitemradio', { name: 'High' }))
  expect(onConfigChange).toHaveBeenCalledWith('reasoning_effort', 'high')
})

test.each(['gpt-6.2-sol', 'gpt-6.2-astra'])(
  'selects the maximum API reasoning level for %s',
  async (model) => {
    const user = userEvent.setup()
    const { onConfigChange } = renderInput(false, vi.fn(), model)
    await user.click(screen.getByRole('button', { name: /Reasoning effort/ }))
    await user.click(
      await screen.findByRole('menuitemradio', { name: 'Maximum' })
    )
    expect(onConfigChange).toHaveBeenCalledWith('reasoning_effort', 'max')
  }
)

test('preserves text and attachments when asynchronous submission fails', async () => {
  let rejectSubmission: (error: Error) => void = () => undefined
  const submission = new Promise<void>((_, reject) => {
    rejectSubmission = reject
  })
  const onSubmit = vi.fn(() => submission)
  const photo = new File(['photo'], 'reference.png', { type: 'image/png' })
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL() {
        return 'blob:reference'
      }
      static revokeObjectURL() {}
    }
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ blob: async () => photo }))
  )
  renderInput(false, onSubmit)
  fireEvent.change(screen.getByLabelText('Upload files'), {
    target: { files: [photo] },
  })
  const textarea = screen.getByRole('textbox', { name: 'Message' })
  fireEvent.change(textarea, { target: { value: 'Inspect this photo' } })
  const form = textarea.closest('form')
  if (!form) throw new Error('Composer form not found')
  fireEvent.submit(form)
  await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce())
  expect(screen.getByText('reference.png')).toBeVisible()
  await act(async () => {
    rejectSubmission(new Error('Request failed'))
  })
  expect(screen.getByText('reference.png')).toBeVisible()
  expect(textarea).toHaveValue('Inspect this photo')
})
