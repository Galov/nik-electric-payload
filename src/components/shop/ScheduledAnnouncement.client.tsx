'use client'

import { useEffect, useState, type ReactNode } from 'react'
import {
  isCatalogAnnouncementVisible,
  type AnnouncementSchedule,
} from '@/utilities/catalogAnnouncement'

type Props = AnnouncementSchedule & {
  children: ReactNode
  initialNow: number
}

export function ScheduledAnnouncement({ children, enabled, startsAt, endsAt, initialNow }: Props) {
  const [now, setNow] = useState(initialNow)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      clearTimeout(timer)
      const current = Date.now()
      setNow(current)
      const next = [startsAt, endsAt]
        .filter((date): date is string => Boolean(date))
        .map(Date.parse)
        .filter((date) => date > current)
        .sort((a, b) => a - b)[0]

      if (next !== undefined) {
        timer = setTimeout(refresh, Math.min(next - current, 2_147_483_647))
      }
    }

    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [startsAt, endsAt])

  return isCatalogAnnouncementVisible({ enabled, startsAt, endsAt }, now) ? children : null
}
