/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { afterEach, expect, it } from 'vitest'

import { formatWalletBalance } from '@/lib/format'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

afterEach(() => {
  useSystemConfigStore
    .getState()
    .setConfig({ currency: DEFAULT_CURRENCY_CONFIG })
})

it('distinguishes adjacent USD balances even when the numeric field is identical', () => {
  const numericQuota = 9007199254740992
  expect(formatWalletBalance(numericQuota, '9007199254740992', 'en-US')).toBe(
    '$18,014,398,509.481984'
  )
  expect(formatWalletBalance(numericQuota, '9007199254740993', 'en-US')).toBe(
    '$18,014,398,509.481986'
  )
  expect(formatWalletBalance(5e18, '5000000000000000000', 'en-US')).toBe(
    '$10,000,000,000,000'
  )
  expect(formatWalletBalance(5e18, '5000000000000000001', 'en-US')).toBe(
    '$10,000,000,000,000.000002'
  )
})

it('displays numeric balances from older servers and missing balances', () => {
  expect(formatWalletBalance(500001, undefined, 'en-US')).toBe('$1.000002')
  expect(formatWalletBalance(-1, 'bad', 'en-US')).toBe('-$0.000002')
  expect(formatWalletBalance(undefined)).toBe('-')
})

it('shows the exact signed quota in tokens mode', () => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'TOKENS' },
  })
  expect(formatWalletBalance(-5e18, '-5000000000000000001')).toBe(
    '-5000000000000000001'
  )
})

it('preserves a terminating USD fraction longer than six places', () => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaPerUnit: 1024 },
  })
  expect(formatWalletBalance(1, '1', 'en-US')).toBe('$0.0009765625')
})

it('rounds a recurring USD conversion after distinguishing one quota', () => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaPerUnit: 30000000 },
  })
  expect(formatWalletBalance(1, '1', 'en-US')).toBe('$0.00000003')
  expect(formatWalletBalance(2, '2', 'en-US')).toBe('$0.00000007')
})

it('converts an exact balance using the configured fractional CNY rate', () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7.25,
    },
  })
  expect(formatWalletBalance(5e18, '5000000000000000001', 'en-US')).toBe(
    '¥72,500,000,000,000.0000145'
  )
})

it('keeps one quota visible with a small custom rate and fractional quota per unit', () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'CUSTOM',
      customCurrencySymbol: '€',
      customCurrencyExchangeRate: 1e-8,
      quotaPerUnit: 2.5,
    },
  })
  expect(formatWalletBalance(5e18, '5000000000000000001', 'de-DE')).toBe(
    '€ 20.000.000.000,000000004'
  )
})
