// @vitest-environment node
import type { PayloadRequest } from 'payload'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/collections/Categories/hooks/syncCategoryProductCount', () => ({
  SKIP_CATEGORY_PRODUCT_COUNT_SYNC: 'skipCategoryProductCountSync',
  syncCategoryProductCount: vi.fn(),
}))

import { microinvestWebhook } from '@/endpoints/microinvest-webhook'

beforeEach(() => {
  vi.stubEnv('MICROINVEST_WEBHOOK_SECRET', 'test-secret')
  vi.useFakeTimers()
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
        { id: 1, sku: 'first', data: { stockQty: 4 } },
        { id: 2, sku: 'second', data: { stockQty: 8 } },
      ],
    }),
    context: {},
    payload: {
      logger: { error: vi.fn(), info: vi.fn() },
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
    if (id === '1') throw { errorLabels: ['TransientTransactionError'] }
    return {}
  })
  const pending = microinvestWebhook(request(update))
  await vi.runAllTimersAsync()
  const response = await pending
  expect(response.status).toBe(207)
  expect(update).toHaveBeenCalledTimes(4)
  expect((await response.json()).results.map(({ status }: { status: number }) => status)).toEqual([503, 200])
})

it('continues after a permanent failure without retrying it', async () => {
  const update = vi.fn(async ({ id }) => {
    if (id === '1') throw new Error('Invalid unique field')
    return {}
  })
  const response = await microinvestWebhook(request(update))
  expect(response.status).toBe(207)
  expect(update).toHaveBeenCalledTimes(2)
  expect((await response.json()).results.map(({ status }: { status: number }) => status)).toEqual([500, 200])
})
