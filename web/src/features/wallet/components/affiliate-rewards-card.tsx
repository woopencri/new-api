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
import { Share2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { IconBadge } from '@/components/ui/icon-badge'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota } from '@/lib/format'

import type { UserWalletData } from '../types'

interface AffiliateRewardsCardProps {
  user: UserWalletData | null
  affiliateLink: string
  onTransfer: () => void
  firstPercent?: number
  repeatPercent?: number
  complianceConfirmed?: boolean
  loading?: boolean
}

export function AffiliateRewardsCard({
  user,
  affiliateLink,
  onTransfer,
  firstPercent,
  repeatPercent,
  complianceConfirmed = true,
  loading,
}: AffiliateRewardsCardProps) {
  const { t } = useTranslation()
  if (loading) {
    return (
      <Card data-card-hover='false' className='bg-muted/20'>
        <CardHeader>
          <Skeleton className='h-5 w-32' />
          <Skeleton className='h-4 w-56 max-w-full' />
          <CardAction>
            <Skeleton className='size-9 rounded-lg' />
          </CardAction>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <Skeleton className='h-16 rounded-lg' />
          <Skeleton className='h-9 rounded-lg' />
        </CardContent>
      </Card>
    )
  }

  const hasRewards = (user?.aff_quota ?? 0) > 0

  return (
    <Card data-card-hover='false' className='bg-muted/20'>
      <CardHeader>
        <CardTitle>{t('Referral Program')}</CardTitle>
        {firstPercent != null && repeatPercent != null && (
          <CardDescription className='leading-relaxed'>
            {t(
              'Earn {{first}}% of the quota credited on each referral’s first top-up and {{repeat}}% on every later top-up for life. Redemption codes do not count. You can transfer rewards to your balance.',
              { first: firstPercent, repeat: repeatPercent }
            )}
          </CardDescription>
        )}
        <CardAction>
          <IconBadge tone='chart-3'>
            <Share2 />
          </IconBadge>
        </CardAction>
      </CardHeader>

      <CardContent className='flex flex-col gap-4'>
        <div className='grid grid-cols-3 divide-x rounded-lg border py-3 text-center'>
          {[
            [t('Pending'), formatQuota(user?.aff_quota ?? 0)],
            [t('Total Earned'), formatQuota(user?.aff_history_quota ?? 0)],
            [t('Invites'), String(user?.aff_count ?? 0)],
          ].map(([label, value]) => (
            <div key={label} className='min-w-0 px-2'>
              <div className='text-muted-foreground truncate text-[10px] font-medium uppercase'>
                {label}
              </div>
              <div className='mt-0.5 truncate text-sm font-semibold tabular-nums'>
                {value}
              </div>
            </div>
          ))}
        </div>

        <div className='flex min-w-0 items-center gap-2'>
          <Input
            value={affiliateLink}
            readOnly
            className='border-muted bg-background/70 h-9 min-w-0 flex-1 font-mono text-xs'
          />
          <CopyButton
            value={affiliateLink}
            variant='outline'
            className='bg-background size-9 shrink-0'
            iconClassName='size-4'
            tooltip={t('Copy referral link')}
            aria-label={t('Copy referral link')}
          />
        </div>
        {hasRewards && (
          <Button
            onClick={onTransfer}
            disabled={!complianceConfirmed}
            className='w-full'
            size='sm'
          >
            {t('Transfer to Balance')}
          </Button>
        )}
        {!complianceConfirmed ? (
          <p className='text-muted-foreground text-xs'>
            {t(
              'Referral reward transfer is disabled until the administrator confirms compliance terms.'
            )}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
