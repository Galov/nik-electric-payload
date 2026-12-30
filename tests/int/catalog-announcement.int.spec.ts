import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScheduledAnnouncement } from '@/components/shop/ScheduledAnnouncement.client'
import { hasAnnouncementText, isCatalogAnnouncementVisible } from '@/utilities/catalogAnnouncement'

let root: Root | undefined
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('catalog announcement scheduling', () => {
  const startsAt = '2026-12-31T00:00:00+02:00'
  const endsAt = '2027-01-04T00:00:00+02:00'

  it('respects the switch, optional dates, and exact Bulgarian time boundaries', () => {
    expect(isCatalogAnnouncementVisible({ enabled: false })).toBe(false)
    expect(isCatalogAnnouncementVisible({ enabled: true })).toBe(true)
    const announcement = { enabled: true, startsAt, endsAt }
    expect(isCatalogAnnouncementVisible(announcement, Date.parse(startsAt) - 1)).toBe(false)
    expect(isCatalogAnnouncementVisible(announcement, Date.parse(startsAt))).toBe(true)
    expect(isCatalogAnnouncementVisible(announcement, Date.parse(endsAt) - 1)).toBe(true)
    expect(isCatalogAnnouncementVisible(announcement, Date.parse(endsAt))).toBe(false)
    expect(isCatalogAnnouncementVisible({ enabled: true, startsAt: 'invalid' })).toBe(false)
  })

  it('shows and hides the message on an already open page without a reload', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(Date.parse(startsAt) - 1000))
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() =>
      root?.render(
        createElement(ScheduledAnnouncement, {
          enabled: true,
          startsAt,
          endsAt,
          initialNow: Date.now(),
          children: 'Работно време по празниците',
        }),
      ),
    )

    expect(container.textContent).toBe('')
    act(() => vi.advanceTimersByTime(1000))
    expect(container.textContent).toBe('Работно време по празниците')
    act(() => vi.advanceTimersByTime(Date.parse(endsAt) - Date.parse(startsAt)))
    expect(container.textContent).toBe('')
  })

  it('ignores empty editor paragraphs and finds text inside formatted nodes', () => {
    expect(hasAnnouncementText({ children: [{ children: [{ text: '  ' }] }] })).toBe(false)
    expect(
      hasAnnouncementText({ children: [{ children: [{ text: 'Весели празници!', format: 1 }] }] }),
    ).toBe(true)
  })
})
