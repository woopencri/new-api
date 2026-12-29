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
import type { TFunction } from 'i18next'
import { z } from 'zod'

export function parseCampaignAudience(text: string): string[] {
  return [
    ...new Set(
      text
        .trim()
        .split(/[\s,;，；]+/)
        .filter(Boolean)
    ),
  ]
}

function validCampaignList(value: string) {
  const entries = parseCampaignAudience(value)
  return (
    entries.length > 0 &&
    entries.length <= 10000 &&
    entries.every((entry) => /^([1-9]\d*|[^@\s]+@[^@\s]+)$/.test(entry))
  )
}

export function audienceSchema(t: TFunction) {
  return z.object({
    list: z
      .string()
      .refine(
        validCampaignList,
        t('Enter up to 10,000 user IDs or email addresses, one per line.')
      ),
  })
}

export function campaignSchema(t: TFunction) {
  return z
    .object({
      name: z.string().trim().min(1, t('Please enter a name')).max(100),
      code: z
        .string()
        .trim()
        .regex(
          /^[A-Za-z0-9_-]{4,31}$/,
          t('Use 4–31 letters (A–Z), numbers, hyphens or underscores.')
        ),
      amount: z.number().positive(t('Quota must be a positive number')),
      maxClaims: z.number().int().min(1).max(1_000_000),
      start: z.string(),
      end: z.string().min(1, t('Required')),
      allUsers: z.boolean(),
      list: z.string(),
    })
    .superRefine((v, ctx) => {
      const start = v.start ? Date.parse(v.start) : 0
      const end = Date.parse(v.end)
      if (
        !Number.isFinite(start) ||
        start < 0 ||
        !Number.isFinite(end) ||
        end <= Math.max(Date.now(), start)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['end'],
          message: t('Choose an end time after the start and in the future.'),
        })
      }
      if (v.allUsers) return
      if (!validCampaignList(v.list)) {
        ctx.addIssue({
          code: 'custom',
          path: ['list'],
          message: t(
            'Enter up to 10,000 user IDs or email addresses, one per line.'
          ),
        })
      }
    })
}

export type CampaignFormValues = z.infer<ReturnType<typeof campaignSchema>>
