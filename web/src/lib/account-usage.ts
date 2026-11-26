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
import { getSelf } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

let latestRead = 0
let settlementTimer: ReturnType<typeof setTimeout> | undefined

// The gateway can commit quota and request counters in five-second batches.
const SETTLEMENT_DELAY_MS = 6000

export async function refreshAccountUsage(): Promise<void> {
  const auth = useAuthStore.getState().auth
  const userId = auth.user?.id
  const sid = auth.session?.sid
  if (!userId || !sid) return

  const read = ++latestRead
  const response = await getSelf({ disableDuplicate: true })
  const current = useAuthStore.getState().auth
  const data = response?.data
  if (
    read !== latestRead ||
    current.session?.sid !== sid ||
    current.user?.id !== userId ||
    !response?.success ||
    data?.id !== userId ||
    !Number.isInteger(data.quota) ||
    !Number.isInteger(data.used_quota) ||
    !Number.isInteger(data.request_count)
  ) {
    return
  }

  const { quota, used_quota, request_count } = data
  const quota_exact =
    typeof data.quota_exact === 'string' ? data.quota_exact : undefined
  if (
    current.user.quota !== quota ||
    current.user.quota_exact !== quota_exact ||
    current.user.used_quota !== used_quota ||
    current.user.request_count !== request_count
  ) {
    current.setUser({
      ...current.user,
      quota,
      quota_exact,
      used_quota,
      request_count,
    })
  }
}

/** Capture the billing request's account before dispatch. */
export function onPlaygroundRequestSettled(): () => void {
  const auth = useAuthStore.getState().auth
  const sid = auth.session?.sid
  const userId = auth.user?.id
  const isCurrent = () => {
    const current = useAuthStore.getState().auth
    return (
      !!sid &&
      !!userId &&
      current.session?.sid === sid &&
      current.user?.id === userId
    )
  }

  const refresh = () => {
    // A background read must not turn a successful generation into an error.
    if (isCurrent()) void refreshAccountUsage().catch(() => {})
  }

  return () => {
    if (!isCurrent()) return
    refresh()
    clearTimeout(settlementTimer)
    settlementTimer = setTimeout(refresh, SETTLEMENT_DELAY_MS)
  }
}
