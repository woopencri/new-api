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

import i18next from 'i18next'

import { campaignSchema, parseCampaignAudience } from './campaign-form'

const schema = campaignSchema(i18next.t)
const campaign = {
  name: 'Return',
  code: 'Back-26',
  amount: 2,
  maxClaims: 10,
  start: '',
  end: '2099-01-01T00:00',
  allUsers: false,
  list: '123\na@example.org',
}

test('TXT lists accept a BOM and Windows lines, preserving only distinct nonblank entries', () => {
  assert.deepEqual(
    parseCampaignAudience('\uFEFF123\r\n\r\na@example.org\r\n123\r\n'),
    ['123', 'a@example.org']
  )
  assert.equal(schema.safeParse(campaign).success, true)
})
test('a missing or invalid allowlist cannot silently open the code to all users', () => {
  for (const list of [
    '',
    '  \r\n',
    '0',
    'ID,email\n2,user@example.org',
    'one@two@three',
  ]) {
    assert.equal(schema.safeParse({ ...campaign, list }).success, false)
  }
  assert.equal(
    schema.safeParse({ ...campaign, allUsers: true, list: '' }).success,
    true
  )
})
test('campaign limits, key namespace and redemption window are validated before confirmation', () => {
  for (const change of [
    { code: 'A'.repeat(32) },
    { code: 'abc' },
    { maxClaims: 0 },
    { maxClaims: 1.5 },
    { amount: -1 },
    { start: campaign.end },
    { end: '2001-01-01T00:00' },
  ]) {
    assert.equal(schema.safeParse({ ...campaign, ...change }).success, false)
  }
})
