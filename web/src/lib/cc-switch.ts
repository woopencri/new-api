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
import { DEFAULT_LOGO } from './constants'

export type CCSwitchSettings = {
  name_prefix: string
  base_url: string
  icon_url: string
}

export const ccSwitchApps = {
  claude: { label: 'Claude', apiFormat: 'anthropic' },
  codex: { label: 'Codex', apiFormat: 'openai_responses' },
  gemini: { label: 'Gemini', apiFormat: 'gemini_native' },
} as const

export type CCSwitchApp = keyof typeof ccSwitchApps

export function isCCSwitchBaseURL(value: string): boolean {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\?#,]/.test(value)) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password
  } catch {
    return false
  }
}

export function isCCSwitchIconURL(value: string): boolean {
  if (!/^https:\/\/[^/]/i.test(value) || /[\s\\]/.test(value)) return false
  try {
    const url = new URL(value)
    const host = url.hostname.replace(/\.$/, '')
    return (
      !url.username &&
      !url.password &&
      !url.port &&
      host.includes('.') &&
      !/^[\d.]+$/.test(host) &&
      !host.endsWith('.localhost') &&
      !host.endsWith('.local')
    )
  } catch {
    return false
  }
}

type Site = {
  server_address?: string
  logo?: string
  cc_switch?: Partial<CCSwitchSettings>
}

export function resolveCCSwitchProvider(
  app: CCSwitchApp,
  site: Site | null,
  origin: string
) {
  const settings = site?.cc_switch
  const prefix = settings?.name_prefix?.trim().replace(/-+$/, '')
  const label = ccSwitchApps[app].label
  const name = prefix ? `${prefix}-${label}` : `My ${label}`
  const server = site?.server_address?.trim() || ''
  const homepage = isCCSwitchBaseURL(server)
    ? server.replace(/\/+$/, '')
    : origin
  const customBase = settings?.base_url?.trim() || ''
  const base = (isCCSwitchBaseURL(customBase) ? customBase : homepage)
    .replace(/\/+$/, '')
    .replace(/\/v1$/, '')
  const endpoint = app === 'codex' ? `${base}/v1` : base

  let iconUrl = settings?.icon_url?.trim() || ''
  if (!isCCSwitchIconURL(iconUrl)) {
    const logo = site?.logo?.trim() || DEFAULT_LOGO
    try {
      iconUrl = new URL(logo, origin).href
    } catch {
      iconUrl = ''
    }
  }
  return {
    app,
    name,
    homepage,
    endpoint,
    iconUrl: isCCSwitchIconURL(iconUrl) ? iconUrl : '',
  }
}

export function buildCCSwitchURL(
  provider: ReturnType<typeof resolveCCSwitchProvider>,
  name: string,
  models: Record<string, string>,
  tokenKey: string
): string {
  const params = new URLSearchParams({
    resource: 'provider',
    app: provider.app,
    apiFormat: ccSwitchApps[provider.app].apiFormat,
    name: name.trim() || provider.name,
    endpoint: provider.endpoint,
    apiKey: tokenKey.startsWith('sk-') ? tokenKey : `sk-${tokenKey}`,
    homepage: provider.homepage,
    enabled: 'true',
  })
  if (provider.iconUrl) params.set('iconUrl', provider.iconUrl)
  for (const [key, value] of Object.entries(models)) {
    if (value.trim()) params.set(key, value.trim())
  }
  return `ccswitch://v1/import?${params.toString()}`
}
