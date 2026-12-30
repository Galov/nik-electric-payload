import { Info } from 'lucide-react'
import { RichText } from '@/components/RichText'
import type { ShopPage } from '@/payload-types'
import { hasAnnouncementText } from '@/utilities/catalogAnnouncement'
import { ScheduledAnnouncement } from './ScheduledAnnouncement.client'

export function CatalogAnnouncement({ announcement }: { announcement: ShopPage['announcement'] }) {
  const title = announcement?.title?.trim()
  const hasContent = hasAnnouncementText(announcement?.content?.root)

  if (!announcement?.enabled || (!title && !hasContent)) return null

  return (
    <ScheduledAnnouncement
      enabled={announcement.enabled}
      startsAt={announcement.startsAt}
      endsAt={announcement.endsAt}
      initialNow={Date.now()}
    >
      <aside
        aria-label={title || 'Съобщение в каталога'}
        className="flex items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-5 text-slate-800 sm:gap-4 sm:px-6"
      >
        <Info aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[rgb(0,126,229)]" />
        <div className="min-w-0 flex-1 break-words">
          {title ? <h2 className="text-base font-semibold leading-6 sm:text-lg">{title}</h2> : null}
          {hasContent && announcement.content ? (
            <RichText
              className="mt-2 text-sm leading-6 text-slate-700 sm:text-base [&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_a]:break-words [&_a]:text-[rgb(0,126,229)] [&_a]:underline [&_strong]:text-slate-800"
              data={announcement.content}
              enableGutter={false}
            />
          ) : null}
        </div>
      </aside>
    </ScheduledAnnouncement>
  )
}
