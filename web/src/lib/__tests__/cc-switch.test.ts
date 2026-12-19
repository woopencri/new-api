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

import { buildCCSwitchURL, resolveCCSwitchProvider } from '../cc-switch'

const origin = 'https://console.example.com'
const site = {
  server_address: 'https://site.example.com/',
  logo: '/assets/site.png',
  cc_switch: {
    name_prefix: 'LinAPI-',
    base_url: 'https://api.example.com/gateway/v1/',
    icon_url: 'https://cdn.example.com/logo.png?v=2&variant=a+b',
  },
}

test('Codex keeps a single /v1 and separates the API endpoint from the homepage', () => {
  const provider = resolveCCSwitchProvider('codex', site, origin)
  const link = new URL(buildCCSwitchURL(provider, ' ', {}, 'sk-example'))
  assert.equal(link.protocol, 'ccswitch:')
  assert.equal(link.host, 'v1')
  assert.equal(link.pathname, '/import')
  assert.deepEqual(Object.fromEntries(link.searchParams), {
    resource: 'provider',
    app: 'codex',
    apiFormat: 'openai_responses',
    name: 'LinAPI-Codex',
    endpoint: 'https://api.example.com/gateway/v1',
    apiKey: 'sk-example',
    iconUrl: site.cc_switch.icon_url,
    homepage: 'https://site.example.com',
    enabled: 'true',
  })
})

test('Claude preserves edited names, model aliases and special characters in the key', () => {
  const provider = resolveCCSwitchProvider('claude', site, origin)
  const params = new URL(
    buildCCSwitchURL(
      provider,
      '研发 & QA',
      {
        model: 'model+1',
        opusModel: 'opus/2',
        haikuModel: ' ',
      },
      'test+&='
    )
  ).searchParams
  assert.equal(params.get('name'), '研发 & QA')
  assert.equal(params.get('apiKey'), 'sk-test+&=')
  assert.equal(params.get('endpoint'), 'https://api.example.com/gateway')
  assert.equal(params.get('model'), 'model+1')
  assert.equal(params.get('opusModel'), 'opus/2')
  assert.equal(params.has('haikuModel'), false)
})

test('blank overrides use the server address and resolve the site logo against the console', () => {
  const provider = resolveCCSwitchProvider(
    'gemini',
    { ...site, cc_switch: {} },
    origin
  )
  assert.equal(provider.name, 'My Gemini')
  assert.equal(provider.endpoint, 'https://site.example.com')
  assert.equal(provider.iconUrl, 'https://console.example.com/assets/site.png')
})

test('missing status uses the browser origin and bundled logo', () => {
  const provider = resolveCCSwitchProvider('codex', null, origin)
  assert.equal(provider.name, 'My Codex')
  assert.equal(provider.endpoint, 'https://console.example.com/v1')
  assert.equal(provider.iconUrl, 'https://console.example.com/logo.png')
})

test('unsupported site icons are omitted without blocking import', () => {
  for (const logo of [
    'http://example.com/logo.png',
    'data:image/png;base64,AA',
    'https://127.0.0.1/logo.png',
    'https://cdn.example.com:8080/logo.png',
  ]) {
    const provider = resolveCCSwitchProvider('claude', { logo }, origin)
    const params = new URL(buildCCSwitchURL(provider, '', {}, 'example'))
      .searchParams
    assert.equal(params.has('iconUrl'), false)
    assert.equal(params.get('name'), 'My Claude')
  }
})
