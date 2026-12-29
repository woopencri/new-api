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
  'location',
  'sessionStorage',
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
const { QuotaSettingsSection } = await import('../quota-settings-section')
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

const {
  createRootRoute,
  createRouter,
  createMemoryHistory,
  RouterContextProvider,
} = await import('@tanstack/react-router')

async function render(children: React.ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory(),
  })
  const container = document.createElement('div')
  const actions = document.createElement('div')
  document.body.append(container, actions)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <SettingsPageProvider actionsContainer={actions}>
          <RouterContextProvider router={router}>
            {children}
          </RouterContextProvider>
        </SettingsPageProvider>
      </QueryClientProvider>
    )
  )
}

function captureSettings() {
  const requests: Array<{ key: string; value: boolean }> = []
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

for (const enabled of [false, true]) {
  test(`toggling the zero-output waiver from ${enabled} saves only that setting`, async () => {
    const requests = captureSettings()
    await render(
      <QuotaSettingsSection
        defaultValues={{
          QuotaForNewUser: 0,
          PreConsumedQuota: 100,
          TopUpLink: '',
          general_setting: { docs_link: '' },
          quota_setting: {
            aff_first_topup_percent: 10,
            aff_repeat_topup_percent: 5,
            enable_free_model_pre_consume: true,
            waive_zero_output_charge: enabled,
          },
          AffEnabled: true,
        }}
      />
    )
    const label = [...document.querySelectorAll('label')].find(
      (item) => item.textContent === 'Waive charges for zero output tokens'
    )
    assert.ok(label)
    const toggle = document.querySelector<HTMLElement>(
      `[role="switch"][aria-labelledby="${label.id}"]`
    )
    assert.ok(toggle)
    assert.equal(toggle.getAttribute('aria-checked'), String(enabled))
    await act(async () => toggle.click())
    assert.equal(toggle.getAttribute('aria-checked'), String(!enabled))
    const save = [...document.querySelectorAll('button')].find(
      (item) => item.textContent === 'Save Changes'
    )
    assert.ok(save)
    await act(async () => save.click())
    assert.deepEqual(requests, [
      {
        key: 'quota_setting.waive_zero_output_charge',
        value: !enabled,
      },
    ])
  })
}
