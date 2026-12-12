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
import { useRouterState } from '@tanstack/react-router'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { RichContent } from '@/components/rich-content'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { getPopupNotice } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'
import { useNotificationStore } from '@/stores/notification-store'

export function PopupNoticeDialog() {
  const { t } = useTranslation()
  const userId = useAuthStore((s) =>
    s.auth.accessToken ? s.auth.user?.id : undefined
  )
  const area = useRouterState({
    select: (state) => {
      if (state.matches.some((match) => match.routeId === '/_authenticated')) {
        return 'console'
      }
      if (
        state.matches.some(
          (match) =>
            match.routeId === '/(auth)' || match.routeId === '/oauth/$provider'
        )
      ) {
        return 'login'
      }
      return 'public'
    },
  })
  const readVersion = useNotificationStore((s) =>
    userId ? s.readPopupVersions[userId] : undefined
  )
  const markRead = useNotificationStore((s) => s.markPopupRead)
  useEffect(() => {
    const storage = useNotificationStore.persist
    if (!storage) return
    const syncReadState = (event: StorageEvent) => {
      if (event.key === storage.getOptions().name && event.newValue) {
        void storage.rehydrate()
      }
    }
    window.addEventListener('storage', syncReadState)
    return () => window.removeEventListener('storage', syncReadState)
  }, [])

  const { data: notice } = useQuery({
    queryKey: ['popup-notice', userId, area],
    queryFn: getPopupNotice,
    enabled: !!userId && area !== 'login',
    gcTime: 0,
    staleTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
  })

  if (
    !userId ||
    !notice?.content.trim() ||
    (readVersion ?? 0) >= notice.version
  ) {
    return null
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) markRead(userId, notice.version)
      }}
    >
      <DialogContent className='max-h-[85dvh] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg'>
        <DialogHeader className='pr-8'>
          <DialogTitle>{t('System Notice')}</DialogTitle>
        </DialogHeader>
        <div className='overflow-auto overscroll-contain wrap-anywhere'>
          <RichContent breaks content={notice.content} />
        </div>
        <DialogFooter>
          <DialogClose render={<Button />}>{t('Got it')}</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
