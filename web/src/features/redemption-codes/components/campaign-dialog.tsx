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
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { copyToClipboard } from '@/lib/copy-to-clipboard'
import { formatQuota, formatTimestamp } from '@/lib/format'

import {
  campaignsKey,
  getCampaignPage,
  deleteCampaign,
  toggleCampaign,
  pageSize,
  type Campaign,
  type Claim,
} from '../campaign-api'
import { CampaignAudience } from './campaign-audience'
import { CampaignForm } from './campaign-form'

export default function CampaignDialog(props: { onClose: () => void }) {
  const { t } = useTranslation()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<Campaign>()
  const [deleting, setDeleting] = useState<Campaign>()
  const [selected, setSelected] = useState<Campaign>()
  const [page, setPage] = useState(1)
  const [claimsPage, setClaimsPage] = useState(1)
  const [target, setTarget] = useState<Campaign>()
  const client = useQueryClient()
  const campaigns = useQuery({
    queryKey: [...campaignsKey, page],
    queryFn: () => getCampaignPage<Campaign>(page),
    enabled: !creating && !selected && !editing,
  })
  const claims = useQuery({
    queryKey: [...campaignsKey, selected?.id, 'claims', claimsPage],
    queryFn: () => getCampaignPage<Claim>(claimsPage, selected?.id),
    enabled: !!selected,
  })
  const toggle = useMutation({
    mutationFn: toggleCampaign,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: campaignsKey })
      setTarget(undefined)
    },
    onError: (error) => toast.error(error.message || t('Update failed')),
  })
  const remove = useMutation({
    mutationFn: deleteCampaign,
    onSuccess: () => {
      setDeleting(undefined)
      if (page > 1 && campaigns.data?.items.length === 1) setPage(page - 1)
      void client.invalidateQueries({ queryKey: campaignsKey })
      toast.success(t('Deleted successfully'))
    },
    onError: (error) => toast.error(error.message || t('Delete failed')),
  })
  const current = selected ? claims : campaigns
  const activePage = selected ? claimsPage : page
  const paginate = selected ? setClaimsPage : setPage
  const total = current.data?.total ?? 0
  let title = t('Campaign codes')
  if (editing) title = `${t('Whitelist')} · ${editing.code}`
  if (creating) title = t('Create campaign')
  if (selected) title = `${t('Claim history')} · ${selected.code}`
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent className='max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-3xl'>
        <DialogHeader className='min-w-0 pe-7'>
          <DialogTitle className='break-all'>{title}</DialogTitle>
          <DialogDescription>
            {t(
              'One claim per account. Only the code expires, not the credited balance.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className='min-w-0 space-y-4 overflow-y-auto p-1'>
          {editing && (
            <CampaignAudience
              campaign={editing}
              onBack={() => setEditing(undefined)}
            />
          )}
          {creating && (
            <CampaignForm
              onBack={() => setCreating(false)}
              onCreated={() => {
                setPage(1)
                setCreating(false)
              }}
            />
          )}
          {!creating && !editing && (
            <>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                {selected ? (
                  <Button
                    size='sm'
                    variant='outline'
                    onClick={() => setSelected(undefined)}
                  >
                    {t('Back')}
                  </Button>
                ) : (
                  <Button size='sm' onClick={() => setCreating(true)}>
                    {t('Create campaign')}
                  </Button>
                )}
                <Button
                  variant='outline'
                  size='sm'
                  disabled={current.isFetching}
                  onClick={() => void current.refetch()}
                >
                  {t('Refresh')}
                </Button>
              </div>
              {current.isPending && <p role='status'>{t('Loading...')}</p>}
              {current.isError && (
                <p role='alert' className='text-destructive'>
                  {current.error.message || t('Operation failed')}
                </p>
              )}
              {current.data?.items.length === 0 && (
                <p className='text-muted-foreground py-8 text-center'>
                  {t('No data')}
                </p>
              )}
              {selected && claims.data && claims.data.items.length > 0 && (
                <>
                  <p>
                    {t('Redeemed')} {total} · {t('Total')}{' '}
                    {formatQuota(total * selected.quota)}
                  </p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('User ID')}</TableHead>
                        <TableHead>{t('Time')}</TableHead>
                        <TableHead>{t('Quota')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {claims.data.items.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell>{row.user_id}</TableCell>
                          <TableCell>
                            {formatTimestamp(row.created_at)}
                          </TableCell>
                          <TableCell>{formatQuota(row.quota)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
              {!selected &&
                campaigns.data?.items.map((campaign) => (
                  <CampaignCard
                    key={campaign.id}
                    campaign={campaign}
                    onToggle={() => setTarget(campaign)}
                    onManage={() => setEditing(campaign)}
                    onDelete={() => setDeleting(campaign)}
                    onView={() => {
                      setClaimsPage(1)
                      setSelected(campaign)
                    }}
                  />
                ))}
              {(total > pageSize || activePage > 1) && (
                <div className='flex items-center justify-end gap-3'>
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={activePage === 1}
                    onClick={() => paginate(activePage - 1)}
                  >
                    {t('Previous')}
                  </Button>
                  <span>
                    {activePage} / {Math.ceil(total / pageSize)}
                  </span>
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={activePage * pageSize >= total}
                    onClick={() => paginate(activePage + 1)}
                  >
                    {t('Next')}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
      {deleting && (
        <ConfirmDialog
          open
          destructive
          title={t('Delete campaign code?')}
          desc={
            <div className='space-y-2'>
              <strong className='break-all'>{deleting.code}</strong>
              <p>
                {t(
                  'This code will stop working and cannot be reused. Credited balances and claim history will be kept.'
                )}
              </p>
            </div>
          }
          onOpenChange={(open) => {
            if (!open && !remove.isPending) setDeleting(undefined)
          }}
          isLoading={remove.isPending}
          confirmText={t('Delete')}
          handleConfirm={() => remove.mutate(deleting.id)}
        />
      )}
      {target && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setTarget(undefined)
          }}
          title={target.enabled ? t('Disable') : t('Enable')}
          desc={target.code}
          isLoading={toggle.isPending}
          handleConfirm={() => toggle.mutate(target)}
        />
      )}
    </Dialog>
  )
}

function CampaignCard(props: {
  campaign: Campaign
  onView: () => void
  onToggle: () => void
  onDelete: () => void
  onManage: () => void
}) {
  const { t } = useTranslation()
  const c = props.campaign
  const now = Date.now() / 1000
  const ended = c.expires_at <= now || c.claimed >= c.max_claims
  let status = t('Active')
  if (!c.enabled) status = t('Disabled')
  else if (c.expires_at <= now) status = t('Expired')
  else if (c.claimed >= c.max_claims) status = t('Exhausted')
  else if (c.starts_at > now) status = t('Not Started')
  return (
    <article className='space-y-3 rounded-lg border p-3'>
      <div className='flex flex-wrap items-center gap-2'>
        <h3 className='font-medium break-all'>{c.name}</h3>
        <Badge variant='secondary'>{status}</Badge>
        <Button
          size='sm'
          variant='outline'
          className='max-w-full font-mono'
          title={t('Copy code')}
          onClick={async () => {
            if (await copyToClipboard(c.code)) toast.success(t('Copied'))
            else toast.error(t('Failed to copy'))
          }}
        >
          <span className='truncate'>{c.code}</span>
        </Button>
      </div>
      <div className='flex flex-wrap gap-x-5 gap-y-1 text-sm'>
        <span>
          {t('Quota')} {formatQuota(c.quota)}
        </span>
        <span>
          {t('Redeemed')} {c.claimed} / {c.max_claims}
        </span>
        <span>
          {t('Total')} {formatQuota(c.claimed * c.quota)}
        </span>
        <span>
          {!c.all_users
            ? `${t('Whitelist')} · ${c.audience_size}`
            : t('All users')}
        </span>
      </div>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <span className='text-muted-foreground text-xs'>
          {formatTimestamp(c.starts_at || c.created_at)} –{' '}
          {formatTimestamp(c.expires_at)}
        </span>
        <div className='flex flex-wrap gap-2'>
          <Button size='sm' variant='outline' onClick={props.onManage}>
            {t('Whitelist')}
          </Button>
          <Button size='sm' variant='outline' onClick={props.onView}>
            {t('Claim history')}
          </Button>
          <Button
            size='sm'
            variant='outline'
            disabled={ended}
            onClick={props.onToggle}
          >
            {c.enabled ? t('Disable') : t('Enable')}
          </Button>
          <Button size='sm' variant='destructive' onClick={props.onDelete}>
            {t('Delete')}
          </Button>
        </div>
      </div>
    </article>
  )
}
