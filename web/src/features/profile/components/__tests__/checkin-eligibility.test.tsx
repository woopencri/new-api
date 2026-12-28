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
const { QueryClient, QueryClientProvider, notifyManager, defaultScheduler } =
  await import('@tanstack/react-query')
const i18next = (await import('i18next')).default
const { initReactI18next } = await import('react-i18next')
await i18next.use(initReactI18next).init({ lng: 'en', resources: {} })
const { api } = await import('@/lib/api')
const {
  createRootRoute,
  createRouter,
  createMemoryHistory,
  RouterContextProvider,
} = await import('@tanstack/react-router')
const { CheckinCalendarCard } = await import('../checkin-calendar-card')
const originalAdapter = api.defaults.adapter
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  notifyManager.setScheduler(defaultScheduler)
  api.defaults.adapter = originalAdapter
  document.body.innerHTML = ''
  localStorage.clear()
})
after(() => dom.close())

async function renderCheckin(required: boolean | null, checked = false) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory(),
  })
  const posts: string[] = []
  api.defaults.adapter = async (config) => {
    if (config.method === 'post') posts.push(config.url ?? '')
    return {
      data: {
        success: required !== null,
        data: {
          enabled: true,
          topup_required: required,
          stats: { checked_in_today: checked, records: [] },
          quota_awarded: 10,
        },
      },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  notifyManager.setScheduler(queueMicrotask)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RouterContextProvider router={router}>
          <CheckinCalendarCard
            checkinEnabled
            turnstileEnabled={false}
            turnstileSiteKey=''
          />
        </RouterContextProvider>
      </QueryClientProvider>
    )
  )
  return posts
}

function button(label: string) {
  const item = [...document.querySelectorAll('button')].find(
    (el) => el.textContent === label
  )
  assert.ok(item, label)
  return item
}

test('a required top-up disables check-in and links the explanation to the wallet', async () => {
  const posts = await renderCheckin(true)
  const action = button('Check in now')
  assert.equal(action.disabled, true)
  const hint = document.querySelector(
    `[id="${action.getAttribute('aria-describedby')}"]`
  )
  assert.match(hint?.textContent ?? '', /Campaign codes do not count/)
  assert.equal(hint?.querySelector('a')?.getAttribute('href'), '/wallet')
  await act(async () => action.click())
  assert.deepEqual(posts, [])
})

test('an eligible user can submit a check-in without a top-up prompt', async () => {
  const posts = await renderCheckin(false)
  const action = button('Check in now')
  assert.equal(action.disabled, false)
  assert.equal(document.querySelector('a[href="/wallet"]'), null)
  await act(async () => action.click())
  assert.deepEqual(posts, ['/api/user/checkin'])
})

test('a completed check-in stays disabled for an eligible user', async () => {
  await renderCheckin(false, true)
  assert.equal(button('Checked in').disabled, true)
})

test('unavailable status offers a retry instead of a check-in or payment prompt', async () => {
  await renderCheckin(null)
  assert.equal(button('Retry').disabled, false)
  assert.doesNotMatch(
    document.body.textContent ?? '',
    /Check in now|Top up now/
  )
})
