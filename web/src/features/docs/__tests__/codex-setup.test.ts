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
import { describe, expect, it } from 'vitest'

import { getOpenAIBaseUrl } from '@/lib/api-base-url'

import { getCodexSetup } from '../codex-setup'

it('uses the explicitly selected model and escapes values in the copied configuration', () => {
  const setup = getCodexSetup('https://example.com/v1', 'unix', 'model"\\name')
  expect(setup.files[0].snippet).toContain('model = "model\\"\\\\name"')
  expect(setup.files[0].snippet).toContain('[model_providers.vl_api]')
  expect(setup.files[0].snippet).not.toContain('model_catalog_url')
})

describe('Codex setup guide', () => {
  it.each(['windows', 'unix'] as const)(
    'discovers speeds on the same gateway and defaults to standard on %s',
    (platform) => {
      const { files } = getCodexSetup(
        'https://host.test/gateway/v1/',
        platform,
        'gpt-6.3-astra'
      )
      const [root, provider] = files[0].snippet.split(
        '[model_providers.vl_api]'
      )
      expect(root).toContain('service_tier = "default"')
      expect(provider).toContain(
        'model_catalog_url = "https://host.test/gateway/v1/codex/models"'
      )
      expect(files[0].snippet).not.toContain('model_catalog_json')
    }
  )

  it('uses the Responses provider, production base URL, and default model', () => {
    const setup = getCodexSetup('https://new-api.yozik.ru/v1', 'windows')

    expect(setup.files[0]?.snippet).toContain('model = "gpt-6.2-sol"')
    expect(setup.files[0]?.snippet).toContain(
      'base_url = "https://new-api.yozik.ru/v1"'
    )
    expect(setup.files[0]?.snippet).toContain('wire_api = "responses"')
    expect(setup.files[0]?.snippet).toContain(
      'model_catalog_url = "https://new-api.yozik.ru/v1/codex/models"'
    )
    expect(setup.files[0]?.snippet).toContain('requires_openai_auth = true')
    expect(setup.files[0]?.snippet).not.toContain('env_key')
  })

  it('shows the correct Windows paths and excludes ignored settings', () => {
    const setup = getCodexSetup('https://new-api.yozik.ru/v1', 'windows')

    expect(setup.configPath).toBe('%USERPROFILE%\\.codex\\config.toml')
    expect(setup.authPath).toBe('%USERPROFILE%\\.codex\\auth.json')
    for (const setting of [
      'windows_wsl_setup_acknowledged',
      'disable_response_storage',
      'network_access',
    ]) {
      expect(setup.files[0]?.snippet).not.toContain(setting)
    }
  })

  it('uses home paths without Windows-only settings on macOS and Linux', () => {
    const setup = getCodexSetup('https://new-api.yozik.ru/v1', 'unix')

    expect(setup.configPath).toBe('~/.codex/config.toml')
    expect(setup.authPath).toBe('~/.codex/auth.json')
    expect(setup.files[0]?.snippet).not.toContain(
      'windows_wsl_setup_acknowledged'
    )
  })

  it('keeps the API key as a placeholder in auth.json', () => {
    const setup = getCodexSetup('https://new-api.yozik.ru/v1', 'windows')

    expect(setup.files[1]?.snippet).toBe(`{
  "OPENAI_API_KEY": "sk-your-vl-api-key"
}`)
  })
})

it.each([
  ['https://host.test/', 'https://host.test/v1'],
  ['https://host.test/gateway/v1/?q=1', 'https://host.test/gateway/v1'],
  ['https://host.test/gateway/v1/responses', 'https://host.test/gateway/v1'],
])('normalizes %s for OpenAI-compatible clients', (address, expected) => {
  expect(getOpenAIBaseUrl(address)).toBe(expected)
})
