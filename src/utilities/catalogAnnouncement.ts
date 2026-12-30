export type AnnouncementSchedule = {
  enabled?: boolean | null
  startsAt?: string | null
  endsAt?: string | null
}

export function isCatalogAnnouncementVisible(
  announcement: AnnouncementSchedule,
  now: number = Date.now(),
): boolean {
  if (!announcement.enabled) return false

  const start = announcement.startsAt ? Date.parse(announcement.startsAt) : -Infinity
  const end = announcement.endsAt ? Date.parse(announcement.endsAt) : Infinity

  return now >= start && now < end
}

export function hasAnnouncementText(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false
  if ('text' in node && typeof node.text === 'string' && node.text.trim()) return true
  return (
    'children' in node && Array.isArray(node.children) && node.children.some(hasAnnouncementText)
  )
}
