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
import { api } from '@/lib/api'

import type { ApiResponse } from './types'

export type CampaignInput = {
  name: string
  code: string
  quota: number
  max_claims: number
  starts_at: number
  expires_at: number
  all_users: boolean
  audience: string[]
}
export type Campaign = Omit<CampaignInput, 'audience'> & {
  id: number
  enabled: boolean
  claimed: number
  audience_size: number
  created_at: number
}
export type Claim = {
  id: number
  user_id: number
  quota: number
  created_at: number
}
type Page<T> = { items: T[]; total: number }
const url = '/api/redemption/campaigns'
export const campaignsKey = ['redemption', 'campaigns'] as const
export const pageSize = 10

export async function getCampaignPage<T>(
  page: number,
  id?: number
): Promise<Page<T>> {
  const path = id ? `${url}/${id}/claims` : url
  const { data } = await api.get<ApiResponse<Page<T>>>(path, {
    params: { p: page, page_size: pageSize },
    skipBusinessError: true,
  })
  if (!data.success || !data.data) throw new Error(data.message)
  return data.data
}
export async function createCampaign(input: CampaignInput): Promise<Campaign> {
  const { data } = await api.post<ApiResponse<Campaign>>(url, input, {
    skipBusinessError: true,
  })
  if (!data.success || !data.data) throw new Error(data.message)
  return data.data
}
export async function toggleCampaign(campaign: Campaign): Promise<void> {
  const { data } = await api.put<ApiResponse>(
    `${url}/${campaign.id}`,
    {
      enabled: !campaign.enabled,
    },
    { skipBusinessError: true }
  )
  if (!data.success) throw new Error(data.message)
}

export type CampaignMember = {
  user_id: number
  username: string
  email: string
}
export type AudienceChange = {
  action: 'add' | 'remove' | 'restrict' | 'public'
  audience: string[]
}
type AudienceResult = { changed: number; audience_size: number }
export async function getCampaignAudience(
  id: number,
  page: number,
  search: string
): Promise<Page<CampaignMember>> {
  const { data } = await api.get<ApiResponse<Page<CampaignMember>>>(
    `${url}/${id}/audience`,
    {
      params: { p: page, page_size: pageSize, search },
      skipBusinessError: true,
    }
  )
  if (!data.success || !data.data) throw new Error(data.message)
  return data.data
}
export async function updateCampaignAudience(
  id: number,
  change: AudienceChange
): Promise<AudienceResult> {
  const { data } = await api.post<ApiResponse<AudienceResult>>(
    `${url}/${id}/audience`,
    change,
    { skipBusinessError: true }
  )
  if (!data.success || !data.data) throw new Error(data.message)
  return data.data
}
export async function deleteCampaign(id: number): Promise<void> {
  const { data } = await api.delete<ApiResponse>(`${url}/${id}`, {
    skipBusinessError: true,
  })
  if (!data.success) throw new Error(data.message)
}
