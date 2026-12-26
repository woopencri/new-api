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
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import * as z from 'zod'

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
import { Switch } from '@/components/ui/switch'

import {
  SettingsForm,
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'

const botProtectionSchema = z.object({
  RegistrationCapEnabled: z.boolean(),
  RegistrationCapSiteURL: z.string().trim(),
  RegistrationCapSecretKey: z.string().trim(),
  TurnstileCheckEnabled: z.boolean(),
  TurnstileSiteKey: z.string().optional(),
  TurnstileSecretKey: z.string().optional(),
})

type BotProtectionFormValues = z.infer<typeof botProtectionSchema>

type BotProtectionSectionProps = {
  hasCapSecret: boolean
  defaultValues: BotProtectionFormValues
}

export function BotProtectionSection({
  hasCapSecret,
  defaultValues,
}: BotProtectionSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()

  const form = useForm<BotProtectionFormValues>({
    resolver: zodResolver(botProtectionSchema),
    defaultValues,
  })

  useEffect(() => {
    form.reset(defaultValues)
  }, [defaultValues, form])

  const onSubmit = async (data: BotProtectionFormValues) => {
    const enabled = data.RegistrationCapEnabled
    const site = data.RegistrationCapSiteURL.replace(/\/+$/, '')
    const secret = data.RegistrationCapSecretKey
    const changedSite = site !== defaultValues.RegistrationCapSiteURL
    if (
      changedSite ||
      secret ||
      enabled !== defaultValues.RegistrationCapEnabled
    ) {
      if (site || enabled || secret || hasCapSecret) {
        const parsed = z.url({ protocol: /^https?$/ }).safeParse(site)
        const url = parsed.success ? new URL(parsed.data) : null
        if (
          !url ||
          url.pathname === '/' ||
          url.username ||
          url.password ||
          /[?#\\]/.test(site)
        ) {
          form.setError('RegistrationCapSiteURL', {
            message: t('Enter the full Cap site URL including the site key.'),
          })
          return
        }
        if (!secret && (changedSite || !hasCapSecret)) {
          form.setError('RegistrationCapSecretKey', {
            message: t('Enter the secret key for this Cap site.'),
          })
          return
        }
      }
      const result = await updateOption.mutateAsync({
        key: 'RegistrationCapSecret',
        value: JSON.stringify({ enabled, site_url: site, secret_key: secret }),
      })
      if (!result.success) return
      form.resetField('RegistrationCapSecretKey')
    }
    for (const key of [
      'TurnstileSiteKey',
      'TurnstileSecretKey',
      'TurnstileCheckEnabled',
    ] as const) {
      if (data[key] === defaultValues[key]) continue
      const result = await updateOption.mutateAsync({
        key,
        value: data[key] ?? '',
      })
      if (!result.success) return
    }
  }

  return (
    <SettingsSection title={t('Bot Protection')}>
      <Form {...form}>
        <SettingsForm onSubmit={form.handleSubmit(onSubmit)} autoComplete='off'>
          <SettingsPageFormActions
            onSave={form.handleSubmit(onSubmit)}
            isSaving={form.formState.isSubmitting || updateOption.isPending}
          />
          <FormField
            control={form.control}
            name='RegistrationCapEnabled'
            render={({ field }) => (
              <SettingsSwitchItem>
                <SettingsSwitchContent>
                  <FormLabel>{t('Enable Cap for registration')}</FormLabel>
                  <FormDescription>
                    {t(
                      'Cap takes priority over Turnstile for password registration. Changes apply without restarting.'
                    )}
                  </FormDescription>
                </SettingsSwitchContent>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </SettingsSwitchItem>
            )}
          />
          <FormField
            control={form.control}
            name='RegistrationCapSiteURL'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Cap site URL')}</FormLabel>
                <FormControl>
                  <Input
                    placeholder='http://cap-captcha:3000/your-site-key'
                    autoComplete='off'
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t('Enter the full Cap site URL including the site key.')}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='RegistrationCapSecretKey'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Cap secret key')}</FormLabel>
                <FormControl>
                  <Input
                    type='password'
                    autoComplete='new-password'
                    placeholder={
                      hasCapSecret
                        ? t('Leave blank to keep the existing key')
                        : t('Enter the secret key for this Cap site.')
                    }
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t(
                    'Use the site secret from Cap. Enter it again when changing the site URL.'
                  )}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={form.control}
            name='TurnstileCheckEnabled'
            render={({ field }) => (
              <SettingsSwitchItem>
                <SettingsSwitchContent>
                  <FormLabel>{t('Enable Turnstile')}</FormLabel>
                  <FormDescription>
                    {t(
                      'Protect login and registration with Cloudflare Turnstile'
                    )}
                  </FormDescription>
                </SettingsSwitchContent>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                  />
                </FormControl>
              </SettingsSwitchItem>
            )}
          />

          <FormField
            control={form.control}
            name='TurnstileSiteKey'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Site Key')}</FormLabel>
                <FormControl>
                  <Input
                    placeholder={t('Your Turnstile site key')}
                    autoComplete='off'
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name='TurnstileSecretKey'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Secret Key')}</FormLabel>
                <FormControl>
                  <Input
                    type='password'
                    placeholder={t('Your Turnstile secret key')}
                    autoComplete='new-password'
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
