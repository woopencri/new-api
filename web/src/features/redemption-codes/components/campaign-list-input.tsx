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
import type { UseFormRegisterReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

export function CampaignListInput(props: {
  field: UseFormRegisterReturn<'list'>
  invalid: boolean
  reading: boolean
  onReading: (reading: boolean) => void
  onImport: (value: string) => void
  onFailure: (message: string) => void
}) {
  const { t } = useTranslation()
  async function importList(file: File) {
    props.onReading(true)
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error()
      props.onImport(await file.text())
    } catch {
      props.onFailure(t('Could not read the list. Use a TXT file up to 3 MB.'))
    } finally {
      props.onReading(false)
    }
  }
  return (
    <div className='space-y-2'>
      <Label htmlFor='campaign-list'>{t('Whitelist')}</Label>
      <p className='text-muted-foreground text-xs'>
        {t('Enter up to 10,000 user IDs or email addresses, one per line.')}
      </p>
      <Input
        type='file'
        aria-label={t('Whitelist')}
        accept='.txt,text/plain'
        disabled={props.reading}
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void importList(file)
          e.target.value = ''
        }}
      />
      <Textarea
        id='campaign-list'
        className='max-h-36'
        rows={4}
        readOnly={props.reading}
        {...props.field}
        aria-invalid={props.invalid}
      />
    </div>
  )
}
