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
  'customElements',
  'location',
  'sessionStorage',
  'HTMLFormElement',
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
// Represent the external widget at its DOM event boundary without starting workers.
customElements.define('cap-widget', class extends HTMLElement {})
const originalFetch = globalThis.fetch
Object.assign(globalThis, {
  fetch: async () =>
    new Response(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])),
})
const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } =
  await import('@tanstack/react-query')
const {
  createRootRoute,
  createRouter,
  createMemoryHistory,
  RouterContextProvider,
} = await import('@tanstack/react-router')
const i18next = (await import('i18next')).default
const { initReactI18next } = await import('react-i18next')
await i18next.use(initReactI18next).init({ lng: 'zh', resources: {} })
const { api } = await import('@/lib/api')
const { SignUpForm } = await import('../components/sign-up-form')
const originalAdapter = api.defaults.adapter
const client = new QueryClient()
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  api.defaults.adapter = originalAdapter
  document.body.innerHTML = ''
})
after(() => {
  globalThis.fetch = originalFetch
  return dom.close()
})

async function render(email: boolean, adapter: AxiosAdapter) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory(),
  })
  client.setQueryData(['status'], {
    registration_cap: true,
    email_verification: email,
    oauth_register_enabled: false,
  })
  api.defaults.adapter = adapter
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RouterContextProvider router={router}>
          <SignUpForm />
        </RouterContextProvider>
      </QueryClientProvider>
    )
  )
  const widget = document.querySelector('cap-widget')
  assert.ok(widget, document.body.textContent || 'missing widget')
  return widget
}

function button(label: string) {
  const element = [...document.querySelectorAll('button')].find(
    (el) => el.textContent === label
  )
  assert.ok(element, label)
  return element
}

async function enterEmail() {
  const email = document.querySelector('input[type=email]')
  assert.ok(email instanceof HTMLInputElement)
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    )?.set?.call(email, 'user@example.com')
    email.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

test('failed email delivery clears the spent token and lets the user retry with a fresh challenge', async () => {
  const widget = await render(true, async (config) => ({
    data: { success: false, message: 'Please retry' },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  }))
  await enterEmail()
  await act(async () => {
    widget.dispatchEvent(
      new CustomEvent('solve', { detail: { token: 'used' } })
    )
  })
  const send = button('Send code')
  assert.equal(send.disabled, false)
  await act(async () => send.click())
  assert.equal(send.disabled, true)
  const retry = document.querySelector('cap-widget')
  assert.ok(retry)
  await act(async () => {
    retry.dispatchEvent(new CustomEvent('solve', { detail: { token: 'new' } }))
  })
  assert.equal(send.disabled, false)
})

test('email signup consumes Cap on send and allows submitting the emailed code without a second check', async () => {
  const requests: string[] = []
  const sentTokens: unknown[] = []
  const widget = await render(true, async (config) => {
    requests.push(config.url ?? '')
    sentTokens.push(config.headers.get('X-Cap-Token'))
    assert.equal(config.params.email, 'user@example.com')
    assert.ok(!JSON.stringify(config.params).includes('one-time'))
    return {
      data: { success: true },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  })
  await enterEmail()
  const send = button('Send code')
  assert.equal(send.disabled, true)
  await act(async () => {
    widget.dispatchEvent(
      new CustomEvent('solve', { detail: { token: 'one-time' } })
    )
  })
  assert.equal(send.disabled, false)
  await act(async () => send.click())
  assert.deepEqual(requests, ['/api/verification'])
  assert.deepEqual(sentTokens, ['one-time'])
  assert.equal(document.querySelector('cap-widget'), null)
  assert.equal(button('Create account').disabled, false)
})

test('without email verification an expired Cap token disables registration until verified again', async () => {
  const widget = await render(false, async () => {
    throw new Error('no request expected')
  })
  const submit = button('Create account')
  assert.equal(submit.disabled, true)
  await act(async () => {
    widget.dispatchEvent(
      new CustomEvent('solve', { detail: { token: 'short-lived' } })
    )
  })
  assert.equal(submit.disabled, false)
  await act(async () => {
    widget.dispatchEvent(new CustomEvent('reset'))
  })
  assert.equal(submit.disabled, true)
})
