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
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { FieldSet } from '@/components/ui/field'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  isCCSwitchBaseURL,
  isCCSwitchIconURL,
  type CCSwitchSettings,
} from '@/lib/cc-switch'

import { FormDirtyIndicator } from '../components/form-dirty-indicator'
import { SettingsForm } from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'
import { safeJsonParse } from '../utils/json-parser'

export function CCSwitchSection(props: { value: string }) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const saved = safeJsonParse<Partial<CCSwitchSettings>>(props.value, {
    fallback: {},
  })
  const schema = z.object({
    name_prefix: z.string().trim(),
    base_url: z
      .string()
      .trim()
      .refine(
        (url) => !url || isCCSwitchBaseURL(url),
        t(
          'Enter one HTTP or HTTPS URL without credentials, query parameters or fragments.'
        )
      ),
    icon_url: z
      .string()
      .trim()
      .refine(
        (url) => !url || isCCSwitchIconURL(url),
        t('Use a public HTTPS domain without credentials or a custom port.')
      ),
  })
  const form = useForm<CCSwitchSettings>({
    resolver: zodResolver(schema),
    values: {
      name_prefix: saved.name_prefix ?? '',
      base_url: saved.base_url ?? '',
      icon_url: saved.icon_url ?? '',
    },
  })
  const submit = form.handleSubmit((values) => {
    updateOption.mutate(
      {
        key: 'CCSwitchSettings',
        value: JSON.stringify(values),
      },
      {
        onSuccess: (result) => {
          if (result.success) form.reset(values)
        },
      }
    )
  })
  const fields = [
    {
      name: 'name_prefix',
      label: t('Provider name prefix'),
      placeholder: 'LinAPI',
      description: t(
        'LinAPI becomes LinAPI-Codex. Leave blank to keep names like My Codex.'
      ),
    },
    {
      name: 'base_url',
      label: t('API URL'),
      placeholder: 'https://api.example.com',
      description: t(
        'Defaults to the server address. Only Codex uses the /v1 suffix.'
      ),
    },
    {
      name: 'icon_url',
      label: t('Provider icon URL'),
      placeholder: 'https://example.com/logo.png',
      description: t(
        'Leave blank to use the site logo. Use a public HTTPS image up to 256 KB (PNG, JPEG, WebP or SVG).'
      ),
    },
  ] as const

  return (
    <SettingsSection title={t('CC Switch')}>
      <Form {...form}>
        <SettingsForm onSubmit={submit}>
          <SettingsPageFormActions
            onSave={submit}
            onReset={() => form.reset()}
            isSaving={updateOption.isPending}
            isResetDisabled={!form.formState.isDirty}
          />
          <FormDirtyIndicator isDirty={form.formState.isDirty} />
          <FieldSet disabled={updateOption.isPending} className='gap-5'>
            {fields.map((item) => (
              <FormField
                key={item.name}
                control={form.control}
                name={item.name}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{item.label}</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder={item.placeholder} />
                    </FormControl>
                    <FormDescription>{item.description}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
          </FieldSet>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
