export type GoogleCapability = 'calendar.read' | 'meet.read' | 'calendar.write'

export interface GoogleConnectionApp {
  app_id: string
  name: string
  capabilities: GoogleCapability[]
  authorization_version: number
  consented_at: number | null
  legacy: boolean
}

export interface GoogleConnections {
  configured: boolean
  account: { email: string | null; version: number } | null
  apps: GoogleConnectionApp[]
  warning?: string | null
}

/** Disconnect response. `provider_revoked` is optional: absent on older API deploys. */
export interface GoogleDisconnectResult {
  disconnected: boolean
  provider_revoked?: boolean
}
