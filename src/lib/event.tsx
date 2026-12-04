import { createContext, useContext, type ReactNode } from 'react'
import { useAuth } from './auth'
import { useDocLive } from './live'
import type { EventSettings } from './types'

interface EventCtx { event: EventSettings | null; loaded: boolean; reload(): Promise<void> }
const Ctx = createContext<EventCtx>({ event: null, loaded: false, reload: async () => {} })
export const useEvent = () => useContext(Ctx)

/** Data acara dibaca langsung (realtime) dari event/main, jadi perubahan di Pengaturan Acara langsung tampil tanpa muat ulang. */
export function EventProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth(), d = useDocLive<EventSettings>('event', 'main', !!profile)
  return <Ctx.Provider value={{ event: profile ? d.data : null, loaded: !!profile && !d.loading, reload: async () => {} }}>{children}</Ctx.Provider>
}
