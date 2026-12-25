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
import type { CapSolveEvent, CapWidget } from '@cap.js/widget'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

export function RegistrationCap(props: { onToken: (token: string) => void }) {
  const { t, i18n } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const onToken = props.onToken
  const language = i18n.resolvedLanguage || i18n.language

  useEffect(() => {
    const host = container.current
    if (!host || failed) return
    let active = true
    let widget: CapWidget | undefined
    const onSolve = (event: CapSolveEvent) => onToken(event.detail.token)
    const clearToken = () => onToken('')
    window.CAP_CUSTOM_WASM_URL = '/static/cap/0.0.8/cap_wasm_bg.wasm'
    window.CAP_CUSTOM_HASHWX_URL = '/static/cap/0.0.8/hashwx.wasm'
    window.CAP_PAKO_URL = '/static/cap/2.1.0/pako_inflate.min.js'
    import('@cap.js/widget')
      .then(() => {
        if (!active) return
        widget = document.createElement('cap-widget')
        widget.setAttribute('data-cap-api-endpoint', '/api/registration/cap/')
        widget.setAttribute('data-cap-action', 'register')
        widget.setAttribute(
          'data-cap-lang',
          language === 'zh' ? 'zh-cn' : language
        )
        widget.addEventListener('solve', onSolve)
        widget.addEventListener('reset', clearToken)
        widget.addEventListener('error', clearToken)
        host.appendChild(widget)
      })
      .catch(() => {
        if (active) setFailed(true)
      })

    return () => {
      active = false
      widget?.removeEventListener('solve', onSolve)
      widget?.removeEventListener('reset', clearToken)
      widget?.removeEventListener('error', clearToken)
      widget?.remove()
      clearToken()
    }
  }, [failed, language, onToken])

  return (
    <div
      className='flex min-h-16 items-center justify-center gap-2'
      aria-label={t('Security Check')}
      role='group'
    >
      {failed ? (
        <>
          <span role='alert'>
            {t('Initialization failed, please try again.')}
          </span>
          <Button
            type='button'
            variant='outline'
            onClick={() => setFailed(false)}
          >
            {t('Retry')}
          </Button>
        </>
      ) : (
        <div ref={container} />
      )}
    </div>
  )
}
