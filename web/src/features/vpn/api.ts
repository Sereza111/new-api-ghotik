import { api } from '@/lib/api'

export interface VPNStatus {
  eligible: boolean
  active: boolean
  configured: boolean
  spend_usd: number
  threshold_usd: number
  window_days: number
  expires_at?: number
  subscription?: string
  vless?: string
}

export async function getVPNStatus() {
  const response = await api.get<{ success: boolean; data: VPNStatus }>(
    '/api/user/vpn/status'
  )
  return response.data
}

export async function getVPNConfig() {
  const response = await api.get<{
    success: boolean
    data: { vless: string; expires_at?: number }
  }>('/api/user/vpn/config')
  return response.data
}

export async function activateVPN() {
  const response = await api.post<{
    success: boolean
    data: { status: VPNStatus }
  }>('/api/user/vpn/activate')
  return response.data
}

export async function deactivateVPN() {
  const response = await api.post<{
    success: boolean
    data: { active: boolean }
  }>('/api/user/vpn/deactivate')
  return response.data
}
