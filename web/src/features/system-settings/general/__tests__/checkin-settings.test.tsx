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
import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'

import type { AxiosAdapter } from 'axios'
import { Window } from 'happy-dom'

const dom = new Window({ url: 'https://console.example.com' })
for (const key of [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'Node',
  'Element',
  'Event',
  'CustomEvent',
  'MutationObserver',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'getComputedStyle',
  'localStorage',
  'ResizeObserver',
  'KeyboardEvent',
  'MouseEvent',
  'DocumentFragment',
  'NodeFilter',
  'ShadowRoot',
  'HTMLButtonElement',
  'PointerEvent',
  'FocusEvent',
  'CSS',
] as const) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: dom[key],
  })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } =
  await import('@tanstack/react-query')
const i18next = (await import('i18next')).default
const { initReactI18next } = await import('react-i18next')
await i18next.use(initReactI18next).init({ lng: 'en', resources: {} })
const { api } = await import('@/lib/api')
const { CheckinSettingsSection } = await import('../checkin-settings-section')
const { SettingsPageProvider } =
  await import('../../components/settings-page-context')
const originalAdapter = api.defaults.adapter
const client = new QueryClient()
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  api.defaults.adapter = originalAdapter
  document.body.innerHTML = ''
  localStorage.clear()
})
after(() => dom.close())

async function render(children: React.ReactNode) {
  const container = document.createElement('div')
  const actions = document.createElement('div')
  document.body.append(container, actions)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SettingsPageProvider actionsContainer={actions}>
          {children}
        </SettingsPageProvider>
      </QueryClientProvider>
    )
  )
}

function captureSettings() {
  const requests: Array<{ key: string; value: string }> = []
  const adapter: AxiosAdapter = async (config) => {
    requests.push(JSON.parse(config.data))
    return {
      data: { success: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  api.defaults.adapter = adapter
  return requests
}

for (const requireTopUp of [false, true]) {
  test(`changing the check-in requirement from ${requireTopUp} saves only the new restriction`, async () => {
    const requests = captureSettings()
    await render(
      <CheckinSettingsSection
        defaultValues={{
          enabled: true,
          requireTopUp,
          minQuota: 1,
          maxQuota: 10,
        }}
      />
    )
    const label = [...document.querySelectorAll('label')].find(
      (item) =>
        item.textContent === 'Require a top-up or code redemption to check in'
    )
    assert.ok(label)
    const toggle = document.querySelector<HTMLElement>(
      `[role="switch"][aria-labelledby="${label.id}"]`
    )
    assert.ok(toggle)
    assert.equal(toggle.getAttribute('aria-checked'), String(requireTopUp))
    const save = [...document.querySelectorAll('button')].find(
      (item) => item.textContent === 'Save check-in settings'
    )
    assert.ok(save?.disabled)
    await act(async () => toggle.click())
    assert.equal(toggle.getAttribute('aria-checked'), String(!requireTopUp))
    assert.equal(save.disabled, false)
    await act(async () => save.click())
    assert.deepEqual(requests, [
      { key: 'checkin_setting.require_topup', value: String(!requireTopUp) },
    ])
    assert.equal(save.disabled, true)
  })
}
