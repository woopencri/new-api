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
const { BotProtectionSection } = await import('../bot-protection-section')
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

const site = 'http://cap-captcha:3000/test-site'
const initial = {
  RegistrationCapEnabled: false,
  RegistrationCapSiteURL: '',
  RegistrationCapSecretKey: '',
  TurnstileCheckEnabled: false,
  TurnstileSiteKey: '',
  TurnstileSecretKey: '',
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

test('enabling Cap requires a full site URL and secret, then saves them together and clears the secret input', async () => {
  const requests = captureSettings()
  await render(
    <BotProtectionSection defaultValues={initial} hasCapSecret={false} />
  )
  const enable = document.querySelector('[role=switch]')
  assert.ok(enable instanceof HTMLElement)
  await act(async () => enable.click())
  await typeValue('Cap site URL', 'https://example.org/')
  await clickButton('Save Changes')
  assert.equal(requests.length, 0)
  assert.equal(field('Cap site URL').getAttribute('aria-invalid'), 'true')
  await typeValue('Cap site URL', `${site}/`)
  await clickButton('Save Changes')
  assert.equal(requests.length, 0)
  assert.equal(field('Cap secret key').getAttribute('aria-invalid'), 'true')
  await typeValue('Cap secret key', 'site-secret')
  await clickButton('Save Changes')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].key, 'RegistrationCapSecret')
  assert.deepEqual(JSON.parse(requests[0].value), {
    enabled: true,
    site_url: site,
    secret_key: 'site-secret',
  })
  assert.equal(field('Cap secret key').value, '')
})

test('a saved secret can be reused after toggling Cap but cannot be sent to a new URL', async () => {
  const requests = captureSettings()
  await render(
    <BotProtectionSection
      defaultValues={{
        ...initial,
        RegistrationCapEnabled: true,
        RegistrationCapSiteURL: site,
      }}
      hasCapSecret
    />
  )
  assert.equal(field('Cap secret key').type, 'password')
  assert.equal(field('Cap secret key').value, '')
  await typeValue('Cap site URL', 'https://captcha.example.com/another-site')
  await clickButton('Save Changes')
  assert.equal(requests.length, 0)
  await typeValue('Cap site URL', site)
  const enable = document.querySelector('[role=switch]')
  assert.ok(enable instanceof HTMLElement)
  await act(async () => enable.click())
  await clickButton('Save Changes')
  assert.equal(requests.length, 1)
  assert.deepEqual(JSON.parse(requests[0].value), {
    enabled: false,
    site_url: site,
    secret_key: '',
  })
})
