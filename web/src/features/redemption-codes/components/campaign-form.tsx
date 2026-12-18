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
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import {
  formatQuota,
  formatTimestampForInput,
  parseQuotaFromDollars,
} from '@/lib/format'

import {
  campaignsKey,
  createCampaign,
  type CampaignInput,
} from '../campaign-api'
import {
  campaignSchema,
  parseCampaignAudience,
  type CampaignFormValues,
} from '../lib/campaign-form'

export function CampaignForm(props: {
  onCreated: () => void
  onBack: () => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [pending, setPending] = useState<CampaignInput>()
  const [reading, setReading] = useState(false)
  const form = useForm<CampaignFormValues>({
    resolver: zodResolver(campaignSchema(t)),
    defaultValues: {
      name: '',
      code: '',
      amount: 1,
      maxClaims: 100,
      start: '',
      end: formatTimestampForInput(Math.floor(Date.now() / 1000) + 7 * 86400),
      allUsers: false,
      list: '',
    },
  })
  const allUsers = form.watch('allUsers')
  const { errors } = form.formState
  const create = useMutation({
    mutationFn: createCampaign,
    gcTime: 0,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: campaignsKey })
      props.onCreated()
    },
    onError: (error) => {
      setPending(undefined)
      toast.error(error.message || t('Operation failed'))
    },
  })
  const submit = form.handleSubmit((values) => {
    const quota = parseQuotaFromDollars(values.amount)
    if (!Number.isSafeInteger(quota) || quota < 1 || quota > 2147483647) {
      form.setError('amount', { message: t('Quota must be a positive number') })
      return
    }
    setPending({
      name: values.name,
      code: values.code,
      quota,
      max_claims: values.maxClaims,
      starts_at: values.start ? Math.floor(Date.parse(values.start) / 1000) : 0,
      expires_at: Math.floor(Date.parse(values.end) / 1000),
      all_users: values.allUsers,
      audience: values.allUsers ? [] : parseCampaignAudience(values.list),
    })
  })
  async function importList(file: File) {
    setReading(true)
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error()
      form.setValue('list', await file.text(), { shouldValidate: true })
    } catch {
      form.setValue('list', '')
      form.setError('list', {
        message: t('Could not read the list. Use a TXT file up to 3 MB.'),
      })
    } finally {
      setReading(false)
    }
  }
  return (
    <>
      <form className='space-y-4' onSubmit={submit}>
        <div className='grid gap-4 sm:grid-cols-2'>
          <div className='space-y-2'>
            <Label htmlFor='campaign-name'>{t('Name')}</Label>
            <Input
              id='campaign-name'
              required
              maxLength={100}
              {...form.register('name')}
              aria-invalid={!!errors.name}
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor='campaign-code'>{t('Redemption Code')}</Label>
            <Input
              id='campaign-code'
              required
              maxLength={31}
              placeholder='COMEBACK2026'
              {...form.register('code')}
              aria-invalid={!!errors.code}
            />
            <p className='text-muted-foreground text-xs'>
              {t('Use 4–31 letters (A–Z), numbers, hyphens or underscores.')}
            </p>
          </div>
          <div className='space-y-2'>
            <Label htmlFor='campaign-amount'>
              {t('Quota ({{currency}})', { currency: getCurrencyLabel() })}
            </Label>
            <Input
              id='campaign-amount'
              type='number'
              min={0}
              required
              step={getCurrencyDisplay().meta.kind === 'tokens' ? 1 : 0.01}
              {...form.register('amount', { valueAsNumber: true })}
              aria-invalid={!!errors.amount}
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor='campaign-limit'>{t('Maximum claims')}</Label>
            <Input
              id='campaign-limit'
              type='number'
              required
              min={1}
              max={1000000}
              {...form.register('maxClaims', { valueAsNumber: true })}
              aria-invalid={!!errors.maxClaims}
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor='campaign-start'>{t('Start Time')}</Label>
            <Input
              id='campaign-start'
              type='datetime-local'
              {...form.register('start')}
            />
            <p className='text-muted-foreground text-xs'>
              {t('Leave blank to start immediately.')}
            </p>
          </div>
          <div className='space-y-2'>
            <Label htmlFor='campaign-end'>{t('End Time')}</Label>
            <Input
              id='campaign-end'
              type='datetime-local'
              required
              {...form.register('end')}
              aria-invalid={!!errors.end}
            />
          </div>
        </div>
        <div className='flex items-center gap-2'>
          <Checkbox
            id='campaign-global'
            checked={allUsers}
            onCheckedChange={(value) => {
              form.setValue('allUsers', value)
              form.clearErrors('list')
            }}
          />
          <Label htmlFor='campaign-global'>{t('All users')}</Label>
        </div>
        {!allUsers && (
          <div className='space-y-2'>
            <Label htmlFor='campaign-list'>{t('Whitelist')}</Label>
            <p className='text-muted-foreground text-xs'>
              {t(
                'Enter up to 10,000 user IDs or email addresses, one per line.'
              )}
            </p>
            <Input
              type='file'
              aria-label={t('Whitelist')}
              accept='.txt,text/plain'
              disabled={reading}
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
              readOnly={reading}
              {...form.register('list')}
              aria-invalid={!!errors.list}
            />
          </div>
        )}
        {Object.entries(errors).map(([key, error]) => (
          <p role='alert' className='text-destructive text-sm' key={key}>
            {error.message}
          </p>
        ))}
        <div className='flex justify-end gap-2'>
          <Button type='button' variant='outline' onClick={props.onBack}>
            {t('Back')}
          </Button>
          <Button type='submit' disabled={reading || create.isPending}>
            {t('Create')}
          </Button>
        </div>
      </form>
      {pending && (
        <ConfirmDialog
          open
          title={t('Create campaign')}
          onOpenChange={(open) => {
            if (!open && !create.isPending) setPending(undefined)
          }}
          isLoading={create.isPending}
          handleConfirm={() => create.mutate(pending)}
          confirmText={t('Create')}
          desc={
            <div className='space-y-2 break-words'>
              <strong>{pending.code}</strong>
              <p>
                {pending.all_users
                  ? t('All users')
                  : `${t('Whitelist')} (${pending.audience.length})`}{' '}
                · {t('Maximum claims')} {pending.max_claims}
              </p>
              <p>
                {formatQuota(pending.quota)} × {pending.max_claims} ={' '}
                {formatQuota(pending.quota * pending.max_claims)}
              </p>
              <p>
                {t(
                  'One claim per account. Only the code expires, not the credited balance.'
                )}
              </p>
            </div>
          }
        />
      )}
    </>
  )
}
