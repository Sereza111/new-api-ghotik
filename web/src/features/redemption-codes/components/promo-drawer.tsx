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
import { useForm, useWatch } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DateTimePicker } from '@/components/datetime-picker'
import {
  SideDrawerSection,
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { Button } from '@/components/ui/button'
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
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatQuotaWithCurrency, getCurrencyLabel } from '@/lib/currency'
import { getEditableQuotaStep, parseQuotaFromDollars } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'

import { createPromoCode } from '../api'
import {
  getPromoFormSchema,
  type PromoFormValues,
  toPromoInput,
} from '../lib/promo-form'

interface PromoDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}

export function PromoDrawer({
  open,
  onOpenChange,
  onCreated,
}: PromoDrawerProps) {
  const { t } = useTranslation()
  const form = useForm<PromoFormValues>({
    resolver: zodResolver(getPromoFormSchema(t)),
    defaultValues: {
      code: '',
      amount: 0,
      max_claims: 1000,
      max_account_age_days: 7,
      expiry: null,
    },
  })
  const { isSubmitting } = form.formState
  const [amount, limit] = useWatch({
    control: form.control,
    name: ['amount', 'max_claims'],
  })
  const budget = parseQuotaFromDollars(amount) * limit
  const submit = form.handleSubmit(async (values) => {
    try {
      await createPromoCode(toPromoInput(values))
      toast.success(t('Promo code created'))
      form.reset()
      onCreated()
    } catch (error) {
      handleServerError(
        error,
        t('Failed to create redemption code, please try again later')
      )
    }
  })

  const numbers = [
    {
      name: 'amount',
      label: t('Bonus per account ({{currency}})', {
        currency: getCurrencyLabel(),
      }),
      step: getEditableQuotaStep(),
    },
    { name: 'max_claims', label: t('Activation limit'), step: 1, max: 1000000 },
    {
      name: 'max_account_age_days',
      label: t('Maximum account age in days'),
      step: 1,
      max: 365,
    },
  ] as const

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (isSubmitting) return
        if (!next) form.reset()
        onOpenChange(next)
      }}
    >
      <SheetContent className={sideDrawerContentClassName('sm:max-w-[540px]')}>
        <SheetHeader className={sideDrawerHeaderClassName()}>
          <SheetTitle>{t('Create promo code')}</SheetTitle>
          <SheetDescription>
            {t('One code for many users. Each account can claim it once.')}
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form
            id='promo-form'
            className={sideDrawerFormClassName()}
            onSubmit={submit}
            noValidate
          >
            <fieldset className='contents' disabled={isSubmitting}>
              <SideDrawerSection>
                <FormField
                  control={form.control}
                  name='code'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Promo code')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          className='font-mono'
                          autoComplete='off'
                          spellCheck={false}
                          maxLength={24}
                          placeholder='kursk'
                        />
                      </FormControl>
                      <FormDescription>
                        {t(
                          'Use 3–24 Latin letters, digits, underscores or hyphens. Start with a letter or digit.'
                        )}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {numbers.map((entry) => (
                  <FormField
                    key={entry.name}
                    control={form.control}
                    name={entry.name}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{entry.label}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            value={field.value || ''}
                            type='number'
                            min={entry.step}
                            step={entry.step}
                            max={'max' in entry ? entry.max : undefined}
                            onChange={(event) =>
                              field.onChange(Number(event.target.value))
                            }
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ))}
                <FormField
                  control={form.control}
                  name='expiry'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Expires at')}</FormLabel>
                      <FormControl>
                        <DateTimePicker
                          className='flex-wrap max-sm:[&>button:first-child]:basis-full'
                          value={field.value ?? undefined}
                          onChange={(date) => {
                            if (date && !field.value) {
                              const endOfDay = new Date(date)
                              endOfDay.setHours(23, 59, 59, 0)
                              field.onChange(endOfDay)
                              return
                            }
                            field.onChange(date ?? null)
                          }}
                          placeholder={t('Select date and time')}
                        />
                      </FormControl>
                      <FormDescription>
                        {Intl.DateTimeFormat().resolvedOptions().timeZone}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className='bg-muted/40 space-y-2 rounded-xl border p-4'>
                  <div className='flex flex-wrap justify-between gap-2'>
                    <span className='text-sm font-medium'>
                      {t('Maximum total bonus')}
                    </span>
                    <output className='font-semibold tabular-nums'>
                      {Number.isSafeInteger(budget) && budget > 0
                        ? formatQuotaWithCurrency(budget, { abbreviate: false })
                        : '—'}
                    </output>
                  </div>
                  <p className='text-muted-foreground text-xs leading-relaxed'>
                    {t(
                      'Once created, the terms cannot be edited. You can pause the code at any time.'
                    )}
                  </p>
                </div>
              </SideDrawerSection>
            </fieldset>
          </form>
        </Form>
        <SheetFooter className={sideDrawerFooterClassName()}>
          <SheetClose
            render={<Button disabled={isSubmitting} variant='outline' />}
          >
            {t('Cancel')}
          </SheetClose>
          <Button form='promo-form' type='submit' disabled={isSubmitting}>
            {isSubmitting ? t('Saving...') : t('Create promo code')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
