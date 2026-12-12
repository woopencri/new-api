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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import * as z from 'zod'

import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

import { updateNoticeSettings } from '../api'
import {
  SettingsControlGroup,
  SettingsForm,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import type { NoticeSettings } from '../types'

const noticeSchema = z.object({
  Notice: z.string(),
  PopupNoticeEnabled: z.boolean(),
  PopupNoticeSync: z.boolean(),
  PopupNoticeContent: z.string(),
})

type NoticeSectionProps = {
  defaultValues: NoticeSettings
}

export function NoticeSection(props: NoticeSectionProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const form = useForm<NoticeSettings>({
    resolver: zodResolver(noticeSchema),
    values: props.defaultValues,
  })
  const sync = useWatch({ control: form.control, name: 'PopupNoticeSync' })
  const update = useMutation({
    mutationFn: updateNoticeSettings,
    onSuccess: (response, values) => {
      if (!response.success) return
      form.reset(values)
      void queryClient.invalidateQueries({ queryKey: ['system-options'] })
      void queryClient.invalidateQueries({ queryKey: ['notice'] })
      toast.success(t('Setting updated successfully'))
    },
  })
  const onSubmit = form.handleSubmit((values) => update.mutate(values))

  return (
    <SettingsSection title={t('System Notice')}>
      <Form {...form}>
        <SettingsForm onSubmit={onSubmit}>
          <SettingsPageFormActions
            onSave={onSubmit}
            isSaving={update.isPending}
            isSaveDisabled={!form.formState.isDirty}
            saveLabel='Save notice'
          />
          <FormField
            control={form.control}
            name='Notice'
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Announcement content')}</FormLabel>
                <FormControl>
                  <Textarea
                    rows={8}
                    placeholder={t(
                      'Planned maintenance on Friday at 22:00 UTC...'
                    )}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <SettingsControlGroup>
            <FormField
              control={form.control}
              name='PopupNoticeEnabled'
              render={({ field }) => (
                <SettingsSwitchItem>
                  <FormLabel>{t('Enable popup notice')}</FormLabel>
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
              name='PopupNoticeSync'
              render={({ field }) => (
                <SettingsSwitchItem>
                  <FormLabel>{t('Sync with system notice')}</FormLabel>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </SettingsSwitchItem>
              )}
            />
            {!sync && (
              <FormField
                control={form.control}
                name='PopupNoticeContent'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Popup notice content')}</FormLabel>
                    <FormControl>
                      <Textarea rows={8} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}
          </SettingsControlGroup>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
