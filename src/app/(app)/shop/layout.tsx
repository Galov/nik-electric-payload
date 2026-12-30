import { Categories } from '@/components/layout/search/Categories'
import { ShopBannerCarousel } from '@/components/shop/ShopBannerCarousel.client'
import { CatalogAnnouncement } from '@/components/shop/CatalogAnnouncement'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import React, { Suspense } from 'react'

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const payload = await getPayload({ config: configPromise })
  const shopPage = await payload.findGlobal({
    slug: 'shopPage',
    depth: 1,
  })
  const topBannerSlides = Array.isArray(shopPage?.topBanners) ? shopPage.topBanners : []

  return (
    <Suspense fallback={null}>
      <div className="container flex flex-col gap-8 my-16 pb-4 ">
        <CatalogAnnouncement announcement={shopPage.announcement} />
        <ShopBannerCarousel slides={topBannerSlides} />

        <div className="flex flex-col items-start justify-between gap-10 lg:flex-row lg:gap-4">
          <div className="hidden w-full flex-none basis-1/5 flex-col gap-4 lg:flex">
            <Categories />
          </div>
          <div className="min-h-screen w-full">{children}</div>
        </div>
      </div>
    </Suspense>
  )
}
