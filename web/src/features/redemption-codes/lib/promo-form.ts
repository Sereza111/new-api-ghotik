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

import { parseQuotaFromDollars } from '@/lib/format'
import { promoCodePattern } from '@/lib/promo-link'

import type { PromoCodeInput } from '../types'

export function getPromoFormSchema(t: TFunction) {
  const claimMessage = t('Count must be between {{min}} and {{max}}', {
    min: 1,
    max: 1000000,
  })
  const ageMessage = t('Account age must be between 1 and 365 days.')
  const amountMessage = t('Quota must be a positive number')
  return z
    .object({
      code: z
        .string()
        .trim()
        .regex(
          promoCodePattern,
          t(
            'Use 3–24 Latin letters, digits, underscores or hyphens. Start with a letter or digit.'
          )
        ),
      amount: z
        .number()
        .positive(amountMessage)
        .refine((value) => parseQuotaFromDollars(value) > 0, amountMessage),
      max_claims: z
        .number()
        .int(claimMessage)
        .min(1, claimMessage)
        .max(1000000, claimMessage),
      max_account_age_days: z
        .number()
        .int(ageMessage)
        .min(1, ageMessage)
        .max(365, ageMessage),
      expiry: z
        .date()
        .nullable()
        .refine(
          (date) =>
            date !== null &&
            Math.floor(date.getTime() / 1000) > Math.floor(Date.now() / 1000),
          t('Choose a future expiration time.')
        ),
    })
    .refine(
      (data) =>
        Number.isSafeInteger(
          parseQuotaFromDollars(data.amount) * data.max_claims
        ),
      {
        message: t(
          'Check the bonus amount, claim limit, account age and expiration date.'
        ),
        path: ['amount'],
      }
    )
}

export type PromoFormValues = z.input<ReturnType<typeof getPromoFormSchema>>

export function toPromoInput(data: PromoFormValues): PromoCodeInput {
  return {
    code: data.code.trim().toLowerCase(),
    quota: parseQuotaFromDollars(data.amount),
    max_claims: data.max_claims,
    max_account_age_days: data.max_account_age_days,
    expired_time: data.expiry ? Math.floor(data.expiry.getTime() / 1000) : 0,
  }
}
