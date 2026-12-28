import { createFileRoute } from '@tanstack/react-router'

import { VPN } from '@/features/vpn'

export const Route = createFileRoute('/_authenticated/vpn/')({
  component: VPN,
})
