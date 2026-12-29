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
const { default: CampaignDialog } = await import('../campaign-dialog')
const originalAdapter = api.defaults.adapter
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})
let root: ReturnType<typeof createRoot>
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  api.defaults.adapter = originalAdapter
  document.body.innerHTML = ''
  localStorage.clear()
})
after(() => dom.close())

async function renderCampaign(isPublic = false, rejectChanges = false) {
  const requests: Array<{
    method: string | undefined
    url: string | undefined
    body: unknown
  }> = []
  let deleted = false
  let members = [
    { user_id: 42, username: 'member', email: 'member@example.org' },
  ]
  api.defaults.adapter = async (config) => {
    let data: unknown
    const body = config.data ? JSON.parse(config.data) : null
    if (config.method !== 'get') {
      requests.push({ method: config.method, url: config.url, body })
    }
    if (config.method === 'delete') {
      deleted = true
    } else if (config.method === 'post') {
      if (body.action === 'remove') members = []
      data = { changed: 1, audience_size: members.length }
    } else if (config.url?.endsWith('/audience')) {
      data = { items: members, total: members.length }
    } else {
      data = {
        items: deleted
          ? []
          : [
              {
                id: 7,
                name: 'Spring',
                code: 'SPRING',
                enabled: true,
                all_users: isPublic,
                audience_size: isPublic ? 0 : members.length,
                quota: 20,
                max_claims: 100,
                claimed: 0,
                starts_at: 0,
                created_at: 1,
                expires_at: 4000000000,
              },
            ],
        total: deleted ? 0 : 1,
      }
    }
    return {
      data:
        config.method === 'post' && rejectChanges
          ? { success: false, message: 'User not found' }
          : { success: true, data },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <CampaignDialog onClose={() => {}} />
      </QueryClientProvider>
    )
  )
  await waitForText('SPRING')
  return requests
}

async function waitForText(text: string) {
  await act(async () => {
    await dom.happyDOM.waitUntilComplete()
  })
  assert.ok(
    document.body.textContent?.includes(text),
    document.body.textContent ?? ''
  )
}

function confirmation() {
  const dialog = document.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  return dialog
}
async function enterList(text: string) {
  const input = document.querySelector('textarea')
  assert.ok(input)
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value'
  )?.set
  assert.ok(setValue)
  await act(async () => {
    setValue.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function click(label: string, scope: ParentNode = document) {
  const button = [...scope.querySelectorAll('button')].find(
    (item) =>
      item.textContent === label || item.getAttribute('aria-label') === label
  )
  assert.ok(button, label)
  assert.equal(button.disabled, false)
  await act(async () => button.click())
}

test('deleting a campaign requires confirmation and removes it from the list', async () => {
  const requests = await renderCampaign()
  await click('Delete')
  const dialog = document.querySelector('[role="alertdialog"]')
  assert.ok(dialog?.textContent?.includes('SPRING'))
  assert.equal(requests.length, 0)
  await click('Cancel', confirmation())
  await click('Delete')
  await click('Delete', confirmation())
  await waitForText('No data')
  assert.deepEqual(requests, [
    { method: 'delete', url: '/api/redemption/campaigns/7', body: null },
  ])
})

test('removing the last member by ID keeps the campaign private', async () => {
  const requests = await renderCampaign()
  await click('Whitelist')
  await waitForText('member@example.org')
  await click('Remove user 42')
  assert.equal(requests.length, 0)
  await click('Remove from whitelist', confirmation())
  await waitForText('The whitelist is empty. Nobody can claim this code.')
  assert.deepEqual(requests, [
    {
      method: 'post',
      url: '/api/redemption/campaigns/7/audience',
      body: { action: 'remove', audience: ['42'] },
    },
  ])
  await click('Back')
  await waitForText('Whitelist · 0')
})

test('switching a public code requires a valid list and explicit confirmation', async () => {
  const requests = await renderCampaign(true)
  await click('Whitelist')
  await click('Switch to whitelist')
  const input = document.querySelector('textarea')
  assert.ok(input)
  assert.equal(input.getAttribute('aria-invalid'), 'true')
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  await enterList('42\n42')
  await click('Switch to whitelist')
  const dialog = document.querySelector('[role="alertdialog"]')
  assert.ok(dialog)
  assert.equal(requests.length, 0)
  await click('Switch to whitelist', dialog)
  await waitForText('member@example.org')
  assert.deepEqual(requests[0]?.body, { action: 'restrict', audience: ['42'] })
})

test('opening a restricted code requires a separate confirmation even with a populated list', async () => {
  const requests = await renderCampaign()
  await click('Whitelist')
  await waitForText('member@example.org')
  await click('Open to all users')
  assert.ok(confirmation().textContent?.includes('clears the whitelist'))
  assert.equal(requests.length, 0)
  await click('Open to all users', confirmation())
  await waitForText('This code is public.')
  assert.deepEqual(requests[0]?.body, { action: 'public', audience: [] })
})

test('adding a pasted batch sends only distinct entries after confirmation', async () => {
  const requests = await renderCampaign()
  await click('Whitelist')
  await waitForText('member@example.org')
  await enterList('52\r\nuser@example.org\n52')
  await click('Add to whitelist')
  assert.equal(requests.length, 0)
  await click('Add to whitelist', confirmation())
  assert.deepEqual(requests[0]?.body, {
    action: 'add',
    audience: ['52', 'user@example.org'],
  })
})

test('a rejected batch preserves the entries for correction and leaves existing members visible', async () => {
  await renderCampaign(false, true)
  await click('Whitelist')
  await waitForText('member@example.org')
  await enterList('99\nmissing@example.org')
  await click('Add to whitelist')
  await click('Add to whitelist', confirmation())
  await waitForText('member@example.org')
  assert.equal(document.querySelector('[role="alertdialog"]'), null)
  assert.equal(
    document.querySelector('textarea')?.value,
    '99\nmissing@example.org'
  )
})
