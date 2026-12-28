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
export const CODEX_TEST_COMMAND = 'codex "Reply with OK"'
export const CODEX_EXAMPLE_MODEL = 'gpt-6.2-sol'
export type CodexPlatform = 'windows' | 'unix'

export type SetupFile = {
  filename: string
  snippet: string
}

export type CodexSetup = {
  configPath: string
  authPath: string
  files: SetupFile[]
}

export function getCodexSetup(
  baseUrl: string,
  platform: CodexPlatform,
  model?: string
): CodexSetup {
  const isWindows = platform === 'windows'
  const configPath = isWindows
    ? '%USERPROFILE%\\.codex\\config.toml'
    : '~/.codex/config.toml'
  const authPath = isWindows
    ? '%USERPROFILE%\\.codex\\auth.json'
    : '~/.codex/auth.json'
  const selectedModel = model || CODEX_EXAMPLE_MODEL
  // Keep the manual setup usable for custom aliases outside the GPT catalog.
  const catalog = /^gpt-\d+(?:\.\d+)?-(?:astra|sol|luna|terra)$/.test(
    selectedModel
  )
    ? `model_catalog_url = ${JSON.stringify(`${baseUrl.replace(/\/+$/, '')}/codex/models`)}\n`
    : ''

  return {
    configPath,
    authPath,
    files: [
      {
        filename: configPath,
        snippet: `model_provider = "vl_api"
model = ${JSON.stringify(selectedModel)}
service_tier = "default"

[model_providers.vl_api]
name = "VL API"
base_url = ${JSON.stringify(baseUrl)}
${catalog}wire_api = "responses"
requires_openai_auth = true`,
      },
      {
        filename: authPath,
        snippet: `{
  "OPENAI_API_KEY": "sk-your-vl-api-key"
}`,
      },
    ],
  }
}
