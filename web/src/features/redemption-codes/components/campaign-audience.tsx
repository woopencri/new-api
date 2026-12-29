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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import {
  campaignsKey,
  getCampaignAudience,
  updateCampaignAudience,
  pageSize,
  type AudienceChange,
  type Campaign,
} from '../campaign-api'
import { audienceSchema, parseCampaignAudience } from '../lib/campaign-form'
import { CampaignListInput } from './campaign-list-input'

export function CampaignAudience(props: {
  campaign: Campaign
  onBack: () => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [isPublic, setPublic] = useState(props.campaign.all_users)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [reading, setReading] = useState(false)
  const [pending, setPending] = useState<AudienceChange>()
  const form = useForm({
    resolver: zodResolver(audienceSchema(t)),
    defaultValues: { list: '' },
  })
  const members = useQuery({
    queryKey: [...campaignsKey, props.campaign.id, 'audience', page, search],
    queryFn: () => getCampaignAudience(props.campaign.id, page, search),
    enabled: !isPublic,
    gcTime: 0,
  })
  const total = members.data?.total ?? 0
  const change = useMutation({
    mutationFn: (input: AudienceChange) =>
      updateCampaignAudience(props.campaign.id, input),
    gcTime: 0,
    onSuccess: (result, input) => {
      setPending(undefined)
      setPublic(input.action === 'public')
      form.reset()
      setSearch('')
      setQuery('')
      setPage(1)
      void client.invalidateQueries({ queryKey: campaignsKey })
      if (input.action === 'public') {
        toast.success(t('Updated successfully'))
        return
      }
      toast.success(
        t('Changed {{changed}} accounts. Whitelist size: {{total}}.', {
          changed: result.changed,
          total: result.audience_size,
        })
      )
    },
    onError: (error) => {
      setPending(undefined)
      toast.error(error.message || t('Update failed'))
    },
  })
  function prepare(action: AudienceChange['action']) {
    void form.handleSubmit(({ list }) =>
      setPending({ action, audience: parseCampaignAudience(list) })
    )()
  }
  let actionLabel = t('Add to whitelist')
  if (pending?.action === 'remove') actionLabel = t('Remove from whitelist')
  else if (pending?.action === 'public') actionLabel = t('Open to all users')
  else if (isPublic) actionLabel = t('Switch to whitelist')
  return (
    <div className='space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <Button size='sm' variant='outline' onClick={props.onBack}>
          {t('Back')}
        </Button>
        {!isPublic && (
          <Button
            size='sm'
            variant='ghost'
            className='text-destructive'
            disabled={reading || change.isPending}
            onClick={() => setPending({ action: 'public', audience: [] })}
          >
            {t('Open to all users')}
          </Button>
        )}
        {!isPublic && (
          <Button
            size='sm'
            variant='outline'
            disabled={members.isFetching}
            onClick={() => void members.refetch()}
          >
            {t('Refresh')}
          </Button>
        )}
      </div>
      {isPublic && (
        <p className='bg-muted rounded-md p-3'>
          {t(
            'This code is public. Switching to a whitelist limits future claims to the listed accounts.'
          )}
        </p>
      )}
      <CampaignListInput
        field={form.register('list')}
        invalid={!!form.formState.errors.list}
        reading={reading}
        onReading={setReading}
        onImport={(value) =>
          form.setValue('list', value, { shouldValidate: true })
        }
        onFailure={(message) => {
          form.setValue('list', '')
          form.setError('list', { message })
        }}
      />
      {form.formState.errors.list && (
        <p role='alert' className='text-destructive text-sm'>
          {form.formState.errors.list.message}
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        <Button
          size='sm'
          disabled={reading || change.isPending}
          onClick={() => prepare(isPublic ? 'restrict' : 'add')}
        >
          {isPublic ? t('Switch to whitelist') : t('Add to whitelist')}
        </Button>
        {!isPublic && (
          <Button
            size='sm'
            variant='outline'
            disabled={reading || change.isPending}
            onClick={() => prepare('remove')}
          >
            {t('Remove from whitelist')}
          </Button>
        )}
      </div>
      {!isPublic && (
        <>
          <form
            className='flex flex-wrap items-center gap-2 border-t pt-4'
            onSubmit={(e) => {
              e.preventDefault()
              setPage(1)
              setSearch(query.trim())
            }}
          >
            <Input
              className='min-w-36 flex-1'
              type='search'
              maxLength={254}
              aria-label={t('User ID, username or email')}
              placeholder={t('User ID, username or email')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button size='sm' type='submit' variant='secondary'>
              {t('Search')}
            </Button>
            {search && (
              <Button
                size='sm'
                type='button'
                variant='ghost'
                onClick={() => {
                  setSearch('')
                  setQuery('')
                  setPage(1)
                }}
              >
                {t('Reset')}
              </Button>
            )}
          </form>
          {members.isPending && <p role='status'>{t('Loading...')}</p>}
          {members.isError && (
            <p role='alert' className='text-destructive'>
              {members.error.message || t('Operation failed')}
            </p>
          )}
          {members.data && total === 0 && (
            <p role='status' className='text-muted-foreground'>
              {search
                ? t('No results found')
                : t('The whitelist is empty. Nobody can claim this code.')}
            </p>
          )}
          {members.data && total > 0 && (
            <div>
              <p className='text-muted-foreground text-xs'>
                {t('Total')} {total}
              </p>
              <ul className='divide-y'>
                {members.data.items.map((member) => (
                  <li
                    key={member.user_id}
                    className='flex items-center justify-between gap-3 py-2'
                  >
                    <div className='min-w-0 break-all'>
                      <span className='font-medium'>
                        #{member.user_id} {member.username}
                      </span>
                      <p className='text-muted-foreground text-xs'>
                        {member.email}
                      </p>
                    </div>
                    <Button
                      variant='ghost'
                      size='sm'
                      className='text-destructive'
                      aria-label={t('Remove user {{id}}', {
                        id: member.user_id,
                      })}
                      disabled={change.isPending || reading}
                      onClick={() =>
                        setPending({
                          action: 'remove',
                          audience: [String(member.user_id)],
                        })
                      }
                    >
                      {t('Remove')}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(total > pageSize || page > 1) && (
            <div className='flex items-center justify-end gap-3'>
              <Button
                size='sm'
                variant='outline'
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                {t('Previous')}
              </Button>
              <span>
                {page} / {Math.max(1, Math.ceil(total / pageSize))}
              </span>
              <Button
                size='sm'
                variant='outline'
                disabled={page * pageSize >= total}
                onClick={() => setPage(page + 1)}
              >
                {t('Next')}
              </Button>
            </div>
          )}
        </>
      )}
      {pending && (
        <ConfirmDialog
          open
          title={actionLabel}
          confirmText={actionLabel}
          destructive={
            pending.action === 'remove' || pending.action === 'public'
          }
          onOpenChange={(open) => {
            if (!open && !change.isPending) setPending(undefined)
          }}
          isLoading={change.isPending}
          handleConfirm={() => change.mutate(pending)}
          desc={
            <div className='space-y-2 break-all'>
              <strong>{props.campaign.code}</strong>
              {pending.action === 'public' ? (
                <p>
                  {t(
                    'This clears the whitelist. Anyone with the code can claim it, subject to the remaining limit.'
                  )}
                </p>
              ) : (
                <p>
                  {t('Total')} {pending.audience.length} ·{' '}
                  {pending.audience.slice(0, 3).join(', ')}
                  {pending.audience.length > 3 ? ' …' : ''}
                </p>
              )}
              {pending.action === 'restrict' && (
                <p>
                  {t(
                    'This code is public. Switching to a whitelist limits future claims to the listed accounts.'
                  )}
                </p>
              )}
              {pending.action === 'remove' && (
                <p>
                  {t(
                    'Removing users does not reverse credits or reset claims. An empty whitelist blocks everyone.'
                  )}
                </p>
              )}
            </div>
          }
        />
      )}
    </div>
  )
}
