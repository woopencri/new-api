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
import { test } from 'node:test'

import { Window } from 'happy-dom'

test('popup acknowledgements survive reload per account and never regress', async (t) => {
  const dom = new Window({ url: 'http://localhost/' })
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: dom,
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
    dom.close()
  })

  const { useNotificationStore: store } = await import('./notification-store')
  store.getState().markPopupRead(1, 3)
  assert.equal(store.getState().readPopupVersions[2], undefined)
  store.getState().markPopupRead(2, 4)
  store.getState().markPopupRead(1, 2)
  store.getState().markNoticeRead('Public notice')
  const key = store.persist.getOptions().name
  assert.ok(key)
  const saved = dom.localStorage.getItem(key)
  assert.ok(saved)
  store.setState({ readPopupVersions: {} })
  dom.localStorage.setItem(key, saved)
  await store.persist.rehydrate()
  assert.deepEqual(store.getState().readPopupVersions, { 1: 3, 2: 4 })
  assert.equal(store.getState().lastReadNotice, 'Public notice')
})
