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
const { CCSwitchSection } =
  await import('@/features/system-settings/content/cc-switch-section')
const { SettingsPageProvider } =
  await import('@/features/system-settings/components/settings-page-context')
const { CCSwitchDialog } =
  await import('../components/dialogs/cc-switch-dialog')

const originalAdapter = api.defaults.adapter
const originalOpen = window.open
const client = new QueryClient()
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  api.defaults.adapter = originalAdapter
  window.open = originalOpen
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

function field(label: string) {
  const target = [...document.querySelectorAll('label')].find(
    (item) => item.textContent === label
  )
  const input = document.querySelector(`[id="${target?.htmlFor}"]`)
  assert.ok(input instanceof HTMLInputElement, label)
  return input
}

async function typeValue(label: string, value: string) {
  const input = field(label)
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set
  assert.ok(setter)
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function clickButton(label: string) {
  const button = [...document.querySelectorAll('button')].find(
    (item) => item.textContent === label
  )
  assert.ok(button, label)
  await act(async () => button.click())
}

test('invalid icon blocks saving until corrected, then all import defaults are saved together', async () => {
  const requests: { key: string; value: string }[] = []
  const adapter: AxiosAdapter = async (config) => {
    requests.push(JSON.parse(config.data))
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: true },
    }
  }
  api.defaults.adapter = adapter
  await render(<CCSwitchSection value='{}' />)
  await typeValue('Provider name prefix', ' LinAPI ')
  await typeValue('API URL', 'https://api.example.com?token=test')
  await typeValue('Provider icon URL', 'http://cdn.example.com/logo.png')
  await clickButton('Save Changes')
  assert.equal(field('API URL').getAttribute('aria-invalid'), 'true')
  assert.equal(field('Provider icon URL').getAttribute('aria-invalid'), 'true')
  assert.equal(requests.length, 0)
  await typeValue('API URL', 'https://api.example.com')
  await typeValue('Provider icon URL', 'https://cdn.example.com/logo.png')
  await clickButton('Save Changes')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].key, 'CCSwitchSettings')
  assert.deepEqual(JSON.parse(requests[0].value), {
    name_prefix: 'LinAPI',
    base_url: 'https://api.example.com',
    icon_url: 'https://cdn.example.com/logo.png',
  })
})

test('switching to Codex previews the final endpoint and imports the edited name without a model', async () => {
  client.setQueryData(['status'], {
    cc_switch: { name_prefix: 'LinAPI', base_url: 'https://api.example.com' },
  })
  client.setQueryData(['user-models-ccswitch'], { data: [] })
  let target = ''
  window.open = (url) => {
    target = String(url)
    return null
  }
  await render(
    <CCSwitchDialog open tokenKey='example' onOpenChange={() => {}} />
  )
  assert.equal(field('Name').value, 'LinAPI-Claude')
  const codex = [...document.querySelectorAll('label')].find(
    (label) => label.textContent === 'Codex'
  )
  assert.ok(codex)
  await act(async () => codex.click())
  assert.equal(field('Name').value, 'LinAPI-Codex')
  assert.ok(document.body.textContent?.includes('https://api.example.com/v1'))
  await typeValue('Name', 'Personal')
  await clickButton('Open CC Switch')
  const params = new URL(target).searchParams
  assert.equal(params.get('endpoint'), 'https://api.example.com/v1')
  assert.equal(params.get('name'), 'Personal')
  assert.equal(params.get('iconUrl'), 'https://console.example.com/logo.png')
  assert.equal(params.has('model'), false)
})
