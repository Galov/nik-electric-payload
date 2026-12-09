// @vitest-environment node
import type { PayloadRequest } from 'payload'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/collections/Categories/hooks/syncCategoryProductCount', () => ({
  SKIP_CATEGORY_PRODUCT_COUNT_SYNC: 'skipCategoryProductCountSync',
  syncCategoryProductCount: vi.fn(),
}))

import { microinvestWebhook } from '@/endpoints/microinvest-webhook'
import { syncCategoryProductCount } from '@/collections/Categories/hooks/syncCategoryProductCount'

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('MICROINVEST_WEBHOOK_SECRET', 'test-secret')
  vi.useFakeTimers()
})

it.each(['product.created', 'product.updated', 'product.deleted'])(
  'acknowledges %s for a trashed MI ID without changing or restoring any product',
  async (event) => {
    const req = request(vi.fn())
    req.json = async () => ({
      event,
      items: [{ id: 4229, sku: '171AC00OR', data: { stockQty: 5, published: true } }],
    })
    const deleted = {
      id: 'deleted-product',
      miProductId: 4229,
      sku: '171AC00',
      deletedAt: '2026-09-10T10:27:58.251Z',
    }
    vi.mocked(req.payload.find).mockResolvedValue({ docs: [deleted] } as never)
    req.payload.create = vi.fn()
    req.payload.delete = vi.fn()

    const response = await microinvestWebhook(req)

    expect(response.status).toBe(200)
    expect((await response.json()).results).toEqual([
      expect.objectContaining({ status: 200, skipped: true, productId: deleted.id }),
    ])
    expect(req.payload.find).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ trash: true, where: { miProductId: { equals: 4229 } } }),
    )
    expect(req.payload.create).not.toHaveBeenCalled()
    expect(req.payload.update).not.toHaveBeenCalled()
    expect(req.payload.delete).not.toHaveBeenCalled()
    expect(syncCategoryProductCount).not.toHaveBeenCalled()
    expect(req.payload.db.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          issueKey: 'mi:4229',
          status: 'resolved',
          reason: 'Пропуснат — продуктът е изтрит в сайта.',
        }),
      }),
    )
  },
)

it('keeps processing active products after skipping a trashed product', async () => {
  const update = vi.fn().mockResolvedValue({})
  const req = request(update)
  vi.mocked(req.payload.find).mockResolvedValueOnce({
    docs: [{ id: 'deleted', miProductId: 101, deletedAt: '2026-09-10T10:27:58.251Z' }],
  } as never)
  const response = await microinvestWebhook(req)
  expect(response.status).toBe(200)
  expect(update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '2' }))
  expect((await response.json()).results.map((r: { skipped?: boolean }) => !!r.skipped)).toEqual([
    true,
    false,
  ])
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

function request(update: ReturnType<typeof vi.fn>) {
  return {
    headers: new Headers({ 'x-microinvest-secret': 'test-secret' }),
    json: async () => ({
      event: 'product.updated',
      items: [
        { id: 101, sku: 'first', data: { stockQty: 4 } },
        { id: 2, sku: 'second', data: { stockQty: 8 } },
      ],
    }),
    context: {},
    payload: {
      logger: { error: vi.fn(), info: vi.fn() },
      db: { upsert: vi.fn(async () => ({})), updateOne: vi.fn(async () => ({})) },
      find: vi.fn(async ({ where }) => ({
        docs: [{ id: String(where.miProductId.equals), miProductId: where.miProductId.equals }],
      })),
      update,
    },
  } as unknown as PayloadRequest
}

it('retries a transient conflict with a fresh read and then processes the next product', async () => {
  const update = vi.fn().mockRejectedValueOnce({ code: 112 }).mockResolvedValue({})
  const req = request(update)
  const pending = microinvestWebhook(req)
  await vi.runAllTimersAsync()
  const response = await pending
  expect(response.status).toBe(200)
  expect(update).toHaveBeenCalledTimes(3)
  expect(req.payload.find).toHaveBeenCalledTimes(3)
  expect(update.mock.calls[0][0].req.context.skipCategoryProductCountSync).toBe(true)
})

it('stops retrying after three attempts and returns a partial result for the whole batch', async () => {
  const update = vi.fn(async ({ id }) => {
    if (id === '101') throw { errorLabels: ['TransientTransactionError'] }
    return {}
  })
  const pending = microinvestWebhook(request(update))
  await vi.runAllTimersAsync()
  const response = await pending
  expect(response.status).toBe(207)
  expect(update).toHaveBeenCalledTimes(4)
  expect((await response.json()).results.map(({ status }: { status: number }) => status)).toEqual([
    503, 200,
  ])
})

it('continues after a permanent failure without retrying it', async () => {
  const update = vi.fn(async ({ id }) => {
    if (id === '101') throw new Error('Invalid unique field')
    return {}
  })
  const response = await microinvestWebhook(request(update))
  expect(response.status).toBe(207)
  expect(update).toHaveBeenCalledTimes(2)
  expect((await response.json()).results.map(({ status }: { status: number }) => status)).toEqual([
    500, 200,
  ])
})

it('records missing products and resolves successful products by their stable MI ID', async () => {
  const req = request(vi.fn().mockResolvedValue({}))
  vi.mocked(req.payload.find)
    .mockResolvedValueOnce({ docs: [] } as never)
    .mockResolvedValueOnce({ docs: [] } as never)
  const response = await microinvestWebhook(req)
  expect(response.status).toBe(207)
  const writes = vi.mocked(req.payload.db.upsert).mock.calls
  expect(writes[0][0].data).toMatchObject({
    issueKey: 'mi:101',
    status: 'open',
    sku: 'first',
  })
  expect(writes[1][0].data).toMatchObject({
    issueKey: 'mi:2',
    status: 'resolved',
  })
  expect(writes[0][0].where.and).toContainEqual({
    lastResultAt: { less_than_equal: expect.any(String) },
  })
})

it('handles concurrent issue insertion without inserting another issue', async () => {
  const req = request(vi.fn().mockResolvedValue({}))
  vi.mocked(req.payload.db.upsert).mockRejectedValueOnce({ code: 11000 })
  const response = await microinvestWebhook(req)
  expect(response.status).toBe(200)
  expect(req.payload.db.updateOne).toHaveBeenCalledOnce()
  expect(vi.mocked(req.payload.db.updateOne).mock.calls[0][0].where).toEqual(
    vi.mocked(req.payload.db.upsert).mock.calls[0][0].where,
  )
})

it('continues processing if the issue register is unavailable and exposes the reporting failure', async () => {
  const update = vi.fn().mockResolvedValue({})
  const req = request(update)
  vi.mocked(req.payload.db.upsert).mockRejectedValueOnce(new Error('Unavailable'))
  const response = await microinvestWebhook(req)
  expect(response.status).toBe(207)
  expect(update).toHaveBeenCalledTimes(2)
  expect((await response.json()).results[0].issueTrackingFailed).toBe(true)
})

it.each(['product.created', 'product.updated', 'product.deleted'])(
  'excludes only MI service item 1 for %s before looking up products',
  async (event) => {
    const req = request(vi.fn())
    req.json = async () => ({
      event,
      items: [{ id: 1, sku: 'CHANGED-SKU', data: { published: true } }],
    })
    const response = await microinvestWebhook(req)
    expect(response.status).toBe(200)
    expect((await response.json()).results[0]).toMatchObject({
      miProductId: 1,
      skipped: true,
      status: 200,
    })
    expect(req.payload.find).not.toHaveBeenCalled()
    expect(req.payload.update).not.toHaveBeenCalled()
    expect(syncCategoryProductCount).not.toHaveBeenCalled()
    expect(req.payload.db.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          issueKey: 'mi:1',
          status: 'resolved',
          reason: expect.stringContaining('служебната стока'),
        }),
      }),
    )
  },
)

it('also excludes the service ID supplied as data.id with a blank SKU', async () => {
  const req = request(vi.fn())
  req.json = async () => ({ event: 'product.created', items: [{ sku: ' ', data: { id: 1 } }] })
  const response = await microinvestWebhook(req)
  expect(response.status).toBe(200)
  expect((await response.json()).results[0].skipped).toBe(true)
  expect(req.payload.find).not.toHaveBeenCalled()
})

it('acknowledges deletion of a missing product and resolves its issue', async () => {
  const req = request(vi.fn())
  req.json = async () => ({ event: 'product.deleted', items: [{ id: 11021220 }] })
  vi.mocked(req.payload.find).mockResolvedValue({ docs: [] } as never)
  req.payload.delete = vi.fn()
  const response = await microinvestWebhook(req)
  expect(response.status).toBe(200)
  expect((await response.json()).results[0]).toMatchObject({ status: 200, skipped: true })
  expect(req.payload.delete).not.toHaveBeenCalled()
  expect(req.payload.update).not.toHaveBeenCalled()
  expect(syncCategoryProductCount).not.toHaveBeenCalled()
  expect(req.payload.db.upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        issueKey: 'mi:11021220',
        status: 'resolved',
        reason: expect.stringContaining('вече липсва'),
      }),
    }),
  )
})

it('still rejects creation of other products with blank SKUs', async () => {
  const req = request(vi.fn())
  req.json = async () => ({
    event: 'product.created',
    items: [{ id: 987, sku: ' ', data: { title: 'Служебна стока' } }],
  })
  vi.mocked(req.payload.find).mockResolvedValue({ docs: [] } as never)
  const response = await microinvestWebhook(req)
  expect(response.status).toBe(400)
  expect((await response.json()).results[0]).toMatchObject({ status: 400 })
})
