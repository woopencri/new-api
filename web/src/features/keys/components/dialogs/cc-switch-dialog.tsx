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
import { useQuery } from '@tanstack/react-query'
import { useState, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useStatus } from '@/hooks/use-status'
import { getUserModels } from '@/lib/api'
import {
  buildCCSwitchURL,
  ccSwitchApps,
  resolveCCSwitchProvider,
  type CCSwitchApp,
} from '@/lib/cc-switch'

const primaryModel = { key: 'model', labelKey: 'Primary Model' }
const MODEL_FIELDS = {
  claude: [
    primaryModel,
    { key: 'haikuModel', labelKey: 'Haiku Model' },
    { key: 'sonnetModel', labelKey: 'Sonnet Model' },
    { key: 'opusModel', labelKey: 'Opus Model' },
  ],
  codex: [primaryModel],
  gemini: [primaryModel],
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  tokenKey: string
}

export function CCSwitchDialog(props: Props) {
  const { t } = useTranslation()
  const { status, loading } = useStatus()
  const [app, setApp] = useState<CCSwitchApp>('claude')
  const provider = resolveCCSwitchProvider(app, status, window.location.origin)
  const [name, setName] = useState<string>()
  const [models, setModels] = useState<Record<string, string>>({})

  const { data: modelsData } = useQuery({
    queryKey: ['user-models-ccswitch'],
    queryFn: getUserModels,
    enabled: props.open,
    staleTime: 5 * 60 * 1000,
  })

  const modelOptions = useMemo(() => {
    const items = modelsData?.data ?? []
    return items.map((m) => ({ value: m, label: m }))
  }, [modelsData?.data])

  useEffect(() => {
    if (props.open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setModels({})
      setApp('claude')
      setName(undefined)
    }
  }, [props.open])

  const handleAppChange = (val: string) => {
    setApp(val as CCSwitchApp)
    setName(undefined)
    setModels({})
  }

  const handleSubmit = () => {
    const url = buildCCSwitchURL(provider, name ?? '', models, props.tokenKey)
    window.open(url, '_blank', 'noopener,noreferrer')
    props.onOpenChange(false)
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t('Import to CC Switch')}
      contentClassName='sm:max-w-md'
      contentHeight='auto'
      bodyClassName={
        MODEL_FIELDS[app].length === 1 ? 'space-y-4 pb-52' : 'space-y-4'
      }
      footer={
        <>
          <Button variant='outline' onClick={() => props.onOpenChange(false)}>
            {t('Cancel')}
          </Button>
          <Button disabled={loading || !props.tokenKey} onClick={handleSubmit}>
            {t('Open CC Switch')}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <div className='space-y-2'>
          <Label>{t('Application')}</Label>
          <RadioGroup
            value={app}
            onValueChange={handleAppChange}
            className='flex gap-4'
          >
            {Object.entries(ccSwitchApps).map(([key, cfg]) => (
              <div key={key} className='flex items-center gap-2'>
                <RadioGroupItem value={key} id={`app-${key}`} />
                <Label htmlFor={`app-${key}`} className='cursor-pointer'>
                  {cfg.label}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </div>

        <div className='space-y-2'>
          <Label htmlFor='cc-switch-name'>{t('Name')}</Label>
          <Input
            id='cc-switch-name'
            value={name ?? provider.name}
            onChange={(event) => setName(event.target.value)}
            placeholder={provider.name}
          />
          <p className='text-muted-foreground text-xs break-all'>
            {t('API URL')} · {provider.endpoint}
          </p>
        </div>

        {MODEL_FIELDS[app].map((field) => (
          <div key={field.key} className='space-y-2'>
            <Label htmlFor={`cc-switch-${field.key}`}>
              {t(field.labelKey)}
            </Label>
            <ComboboxInput
              id={`cc-switch-${field.key}`}
              options={modelOptions}
              allowCustomValue
              value={models[field.key] || ''}
              onValueChange={(v) =>
                setModels((prev) => ({ ...prev, [field.key]: v }))
              }
              placeholder={t('Select or enter model name')}
              emptyText={t('No models found')}
            />
          </div>
        ))}
      </div>
    </Dialog>
  )
}
