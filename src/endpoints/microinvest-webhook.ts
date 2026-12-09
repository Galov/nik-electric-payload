import { APIError, type PayloadHandler, type PayloadRequest, type Where } from 'payload'
import {
  SKIP_CATEGORY_PRODUCT_COUNT_SYNC,
  syncCategoryProductCount,
} from '@/collections/Categories/hooks/syncCategoryProductCount'
import { parseMicroinvestDescription } from '@/utilities/microinvest'
import { buildProductSlugFromTitleAndSku, normalizeProductTitleFromSku } from '@/utilities/product'

type MicroinvestEvent = 'product.created' | 'product.updated' | 'product.deleted'

type MicroinvestWebhookItem = {
  data?: {
    catalog3?: string
    description?: string
    id?: number
    manufacturerCode?: string
    originalSku?: string
    priceGroup1?: number
    priceRetail?: number
    priceWholesale?: number
    published?: boolean
    state?: string
    stockQty?: number
    title?: string
  }
  id?: number
  sku?: string
  timestamp?: string
}

type MicroinvestWebhookBody = {
  event?: MicroinvestEvent
  items?: MicroinvestWebhookItem[]
}

type MicroinvestWebhookItemResult = {
  event?: MicroinvestEvent
  index: number
  message?: string
  miProductId?: number
  productId?: string
  sku?: string
  status: number
  timestamp?: string
  updatedFields?: string[]
  issueTrackingFailed?: boolean
  skipped?: boolean
}

const SUPPORTED_EVENTS = new Set<MicroinvestEvent>([
  'product.created',
  'product.updated',
  'product.deleted',
])

// The client's MI service item is not a storefront product, regardless of its SKU.
const EXCLUDED_MI_PRODUCT_IDS = new Set([1])

const json = (body: object, init?: ResponseInit) =>
  Response.json(body, {
    headers: {
      'cache-control': 'no-store',
    },
    ...init,
  })

const normalizeStockStatus = (stockQty?: number) => {
  if (typeof stockQty !== 'number') return undefined
  return stockQty > 0 ? 'instock' : 'outofstock'
}

const parsePayload = async (
  req: PayloadRequest,
): Promise<{ event: MicroinvestEvent; items: MicroinvestWebhookItem[] } | null> => {
  try {
    if (typeof req.json !== 'function') {
      return null
    }

    const body = (await req.json()) as MicroinvestWebhookBody

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return null
    }

    if (!body.event || !SUPPORTED_EVENTS.has(body.event)) {
      return null
    }

    if (!Array.isArray(body.items)) {
      return null
    }

    return {
      event: body.event,
      items: body.items,
    }
  } catch {
    return null
  }
}

const findProduct = async ({
  miProductId,
  req,
  sku,
}: {
  miProductId?: number
  req: PayloadRequest
  sku?: string
}) => {
  let product =
    typeof miProductId === 'number'
      ? (
          await req.payload.find({
            collection: 'products',
            // MI identity survives both SKU changes and deletion in the site.
            trash: true,
            req: { ...req },
            depth: 0,
            limit: 1,
            overrideAccess: true,
            pagination: false,
            where: {
              miProductId: {
                equals: miProductId,
              },
            },
          })
        ).docs[0]
      : undefined

  if (!product && sku) {
    product = (
      await req.payload.find({
        collection: 'products',
        req: { ...req },
        depth: 0,
        limit: 1,
        overrideAccess: true,
        pagination: false,
        where: {
          sku: {
            equals: sku,
          },
        },
      })
    ).docs[0]
  }

  return product
}

const buildUpdateData = ({
  data,
  miProductId,
  product,
  sku,
}: {
  data?: MicroinvestWebhookItem['data']
  miProductId?: number
  product?: Record<string, unknown>
  sku?: string
}) => {
  const nextData: Record<string, unknown> = {}

  if (
    typeof miProductId === 'number' &&
    (!product || typeof product.miProductId !== 'number' || product.miProductId !== miProductId)
  ) {
    nextData.miProductId = miProductId
  }

  if (
    typeof miProductId === 'number' &&
    sku &&
    (typeof product?.sku !== 'string' || product.sku !== sku)
  ) {
    nextData.sku = sku
  }

  if (typeof data?.description === 'string') {
    const parsedDescription = parseMicroinvestDescription(data.description)

    if (parsedDescription) {
      nextData.originalSku = parsedDescription.originalSku
    }
  } else if (typeof data?.originalSku === 'string' && data.originalSku.trim()) {
    nextData.originalSku = data.originalSku.trim()
  }

  if (typeof data?.manufacturerCode === 'string') {
    nextData.manufacturerCode = data.manufacturerCode
  }

  if (typeof data?.catalog3 === 'string') {
    nextData.manufacturerCode = data.catalog3
  }

  if (typeof data?.title === 'string' && data.title.trim()) {
    nextData.title = normalizeProductTitleFromSku({
      sku,
      title: data.title,
    })
  }

  if (typeof data?.priceRetail === 'number' && Number.isFinite(data.priceRetail)) {
    nextData.priceRetail = data.priceRetail
  }

  if (typeof data?.priceWholesale === 'number' && Number.isFinite(data.priceWholesale)) {
    nextData.priceWholesale = data.priceWholesale
  }

  if (typeof data?.priceGroup1 === 'number' && Number.isFinite(data.priceGroup1)) {
    nextData.priceGroup1 = data.priceGroup1
  }

  if (typeof data?.stockQty === 'number' && Number.isFinite(data.stockQty)) {
    nextData.stockQty = data.stockQty
    nextData.stockStatus = normalizeStockStatus(data.stockQty)
  }

  if (typeof data?.state === 'string') {
    if (data.state === 'Стоката не се използва') {
      nextData.published = false
    }

    if (data.state === 'Стоката се използва' || data.state === 'Стоката се използва често') {
      nextData.published = true
    }
  }

  if (typeof data?.published === 'boolean') {
    nextData.published = data.published
  }

  return nextData
}

const processWebhookItem = async ({
  event,
  item,
  index,
  req,
}: {
  event: MicroinvestEvent
  item: MicroinvestWebhookItem
  index: number
  req: PayloadRequest
}): Promise<MicroinvestWebhookItemResult> => {
  const { data, sku, timestamp } = item
  const normalizedSku = sku?.trim()
  const miProductId =
    typeof item.id === 'number' && Number.isFinite(item.id)
      ? item.id
      : typeof data?.id === 'number' && Number.isFinite(data.id)
        ? data.id
        : undefined

  if (!normalizedSku && typeof miProductId !== 'number') {
    return {
      event,
      index,
      message: 'Missing product identifier.',
      miProductId,
      sku: normalizedSku,
      status: 400,
      timestamp,
    }
  }

  if (typeof miProductId === 'number' && EXCLUDED_MI_PRODUCT_IDS.has(miProductId)) {
    return {
      event,
      index,
      message: 'Пропуснат — служебната стока е изключена от синхронизация.',
      miProductId,
      sku: normalizedSku,
      status: 200,
      skipped: true,
      timestamp,
    }
  }

  const product = await findProduct({
    miProductId,
    req,
    sku: normalizedSku,
  })

  if (typeof miProductId === 'number' && product?.deletedAt) {
    return {
      event,
      index,
      message: 'Пропуснат — продуктът е изтрит в сайта.',
      miProductId,
      productId: product.id,
      sku: normalizedSku,
      status: 200,
      skipped: true,
      timestamp,
    }
  }

  if (event === 'product.created') {
    if (product) {
      return {
        event,
        index,
        message: 'Product already exists.',
        miProductId,
        productId: product.id,
        sku: normalizedSku,
        status: 409,
        timestamp,
      }
    }

    const title =
      (typeof data?.title === 'string' && data.title.trim()) ||
      (normalizedSku ? normalizedSku : null)

    if (!normalizedSku || !title) {
      return {
        event,
        index,
        message: 'Missing required fields for product creation.',
        miProductId,
        sku: normalizedSku,
        status: 400,
        timestamp,
      }
    }

    const nextData = buildUpdateData({
      data,
      miProductId,
      sku: normalizedSku,
    })

    if (!('priceRetail' in nextData)) nextData.priceRetail = 0
    if (!('priceWholesale' in nextData)) nextData.priceWholesale = 0
    if (!('priceGroup1' in nextData)) nextData.priceGroup1 = 0
    if (!('stockQty' in nextData)) nextData.stockQty = 0
    if (!('stockStatus' in nextData)) nextData.stockStatus = 'outofstock'
    if (!('published' in nextData)) nextData.published = true

    nextData.sku = normalizedSku
    nextData.title = title
    nextData.slug = buildProductSlugFromTitleAndSku({
      sku: normalizedSku,
      title,
    })

    const createdProduct = await req.payload.create({
      collection: 'products',
      req: { ...req },
      data: nextData as any,
      depth: 0,
      draft: false,
      overrideAccess: true,
    })

    req.payload.logger.info(
      `Microinvest webhook created product miProductId=${miProductId ?? 'n/a'}, sku=${normalizedSku ?? 'n/a'}`,
    )

    return {
      event,
      index,
      message: 'Product created successfully.',
      productId: createdProduct.id,
      miProductId,
      sku: normalizedSku,
      status: 201,
      timestamp,
      updatedFields: Object.keys(nextData),
    }
  }

  if (!product) {
    if (event === 'product.deleted') {
      return {
        event,
        index,
        message: 'Пропуснат — продуктът вече липсва в сайта.',
        miProductId,
        sku: normalizedSku,
        status: 200,
        skipped: true,
        timestamp,
      }
    }

    req.payload.logger.warn(
      `Microinvest webhook received unknown product: miProductId=${miProductId ?? 'n/a'}, sku=${normalizedSku ?? 'n/a'}`,
    )

    return {
      event,
      index,
      message: 'Product not found.',
      miProductId,
      sku: normalizedSku,
      status: 404,
      timestamp,
    }
  }

  if (event === 'product.deleted') {
    await req.payload.delete({
      id: product.id,
      collection: 'products',
      req: { ...req },
      depth: 0,
      overrideAccess: true,
    })

    req.payload.logger.info(
      `Microinvest webhook deleted product miProductId=${miProductId ?? 'n/a'}, sku=${normalizedSku ?? 'n/a'}`,
    )

    return {
      event,
      index,
      message: 'Product deleted successfully.',
      productId: product.id,
      miProductId,
      sku: normalizedSku,
      status: 200,
      timestamp,
    }
  }

  const nextData = buildUpdateData({
    data,
    miProductId,
    product: product as unknown as Record<string, unknown>,
    sku: normalizedSku,
  })

  if (Object.keys(nextData).length === 0) {
    return {
      event,
      index,
      message: 'No changes detected in payload.',
      productId: product.id,
      miProductId,
      sku: normalizedSku,
      status: 200,
      timestamp,
    }
  }

  await req.payload.update({
    id: product.id,
    collection: 'products',
    req: { ...req },
    data: nextData,
    depth: 0,
    overrideAccess: true,
  })

  req.payload.logger.info(
    `Microinvest webhook applied ${event} for product miProductId=${miProductId ?? 'n/a'}, sku=${normalizedSku ?? 'n/a'}`,
  )

  return {
    event,
    index,
    message: 'Webhook processed successfully.',
    productId: product.id,
    miProductId,
    sku: normalizedSku,
    status: 200,
    timestamp,
    updatedFields: Object.keys(nextData),
  }
}

const isTransientWriteConflict = (error: unknown): boolean => {
  const mongoError = error as {
    code?: number
    errorLabels?: string[]
    hasErrorLabel?: (label: string) => boolean
  } | null

  return Boolean(
    mongoError &&
    (mongoError.code === 112 ||
      mongoError.errorLabels?.includes('TransientTransactionError') ||
      mongoError.hasErrorLabel?.('TransientTransactionError')),
  )
}

const processWebhookItemWithRetry = async (
  args: Parameters<typeof processWebhookItem>[0],
): Promise<MicroinvestWebhookItemResult> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await processWebhookItem(args)
    } catch (error) {
      const transient = isTransientWriteConflict(error)
      if (transient && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 100 * attempt))
        continue
      }

      args.req.payload.logger.error(
        { err: error, event: args.event, index: args.index, sku: args.item?.sku, attempt },
        'Microinvest webhook product failed.',
      )

      return {
        event: args.event,
        index: args.index,
        miProductId: args.item?.id ?? args.item?.data?.id,
        sku: args.item?.sku,
        timestamp: args.item?.timestamp,
        status: transient ? 503 : error instanceof APIError ? error.status : 500,
        message: transient
          ? 'Temporary write conflict. Resend this item.'
          : error instanceof APIError && error.isPublic
            ? error.message
            : 'Product processing failed. Review this item before resending.',
      }
    }
  }
}

const recordSyncIssue = async ({
  result,
  observedAt,
  req,
}: {
  result: MicroinvestWebhookItemResult
  observedAt: string
  req: PayloadRequest
}) => {
  const miProductId = result.miProductId
  const sku = result.sku?.trim()
  if (!miProductId && !sku) return

  const issueKey = miProductId ? `mi:${miProductId}` : `sku:${sku}`
  const where: Where = {
    and: [{ issueKey: { equals: issueKey } }, { lastResultAt: { less_than_equal: observedAt } }],
  }

  // An existing product is an expected result of a repeated create notification.
  const resolved = result.status < 400 || (result.status === 409 && Boolean(result.productId))

  const reasons: Record<number, string> = {
    400: 'Невалидни данни за продукта.',
    404: 'Продуктът липсва в NIK. Необходима е заявка за създаване от МИ.',
    409: 'Конфликт с данните на съществуващ продукт.',
    500: 'Записът на продукта е неуспешен. Проверете сървърния лог за подробности.',
    503: 'Временният конфликт при запис остана след три опита. Необходимо е повторно изпращане.',
  }
  const data = {
    issueKey,
    sku,
    miProductId,
    ...(result.productId ? { product: result.productId } : {}),
    event: result.event,
    lastResultAt: observedAt,
    ...(resolved
      ? {
          status: 'resolved',
          resolvedAt: observedAt,
          ...(result.skipped ? { reason: result.message } : {}),
        }
      : {
          status: 'open',
          reason:
            result.status === 400 && result.message
              ? result.message
              : reasons[result.status] || result.message || 'Неуспешна обработка на продукта.',
          lastAttemptAt: observedAt,
          resolvedAt: null,
        }),
  }
  // Successful outcomes also keep a hidden marker so that a late, older failure
  // cannot reopen a resolved problem. Only records with a failure appear in admin.

  try {
    await req.payload.db.upsert({ collection: 'sync-issues', where, data })
  } catch (error) {
    if ((error as { code?: number })?.code !== 11000) throw error
    // A concurrent request inserted this key, or a newer failure already exists.
    await req.payload.db.updateOne({ collection: 'sync-issues', where, data })
  }
}

export const microinvestWebhook: PayloadHandler = async (req) => {
  const secret = process.env.MICROINVEST_WEBHOOK_SECRET
  const providedSecret = req.headers.get('x-microinvest-secret')

  if (!secret) {
    req.payload.logger.error('MICROINVEST_WEBHOOK_SECRET is not configured.')

    return json(
      {
        error: 'Webhook secret is not configured.',
      },
      { status: 500 },
    )
  }

  if (!providedSecret || providedSecret !== secret) {
    return json(
      {
        error: 'Unauthorized.',
      },
      { status: 401 },
    )
  }

  const payload = await parsePayload(req)

  if (!payload) {
    return json(
      {
        error: 'Request body must be a JSON object with event and items[].',
      },
      { status: 400 },
    )
  }

  if (payload.items.length === 0) {
    return json(
      {
        error: 'Request body must contain at least one item.',
      },
      { status: 400 },
    )
  }

  req.payload.logger.info(
    {
      event: payload.event,
      itemCount: payload.items.length,
      items: payload.items,
    },
    'Microinvest webhook raw payload received.',
  )

  const observedAt = new Date().toISOString()
  const results: MicroinvestWebhookItemResult[] = []
  req.context = {
    ...(req.context || {}),
    [SKIP_CATEGORY_PRODUCT_COUNT_SYNC]: true,
  }

  for (const [index, item] of payload.items.entries()) {
    const result = await processWebhookItemWithRetry({ event: payload.event, index, item, req })
    results.push(result)
    try {
      await recordSyncIssue({ result, observedAt, req })
    } catch (error) {
      result.issueTrackingFailed = true
      req.payload.logger.error(
        { err: error, sku: result.sku, miProductId: result.miProductId },
        'Microinvest sync issue could not be recorded.',
      )
    }
  }

  if (results.some((result) => result.status < 400 && !result.skipped)) {
    await syncCategoryProductCount(req.payload)
  }

  const hasErrors = results.some((result) => result.status >= 400 || result.issueTrackingFailed)
  const hasSuccess = results.some((result) => result.status < 400)
  const firstErrorStatus = results.find((result) => result.status >= 400)?.status ?? 503

  return json(
    {
      message: hasErrors
        ? 'Webhook processed with item-level errors.'
        : 'Webhook processed successfully.',
      processed: results.length,
      results,
    },
    { status: hasErrors && hasSuccess ? 207 : hasErrors ? firstErrorStatus : 200 },
  )
}
