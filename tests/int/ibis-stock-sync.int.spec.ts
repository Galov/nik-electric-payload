// @vitest-environment node
import type { Payload } from 'payload'
import { afterEach, expect, it, vi } from 'vitest'
import { syncCommittedOrderStockToIbis } from '@/collections/Products/hooks/syncProductToIbis'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('sends each product separately and preserves results when one request times out', async () => {
  vi.stubEnv('IBIS_SYNC_WEBHOOK_URL', 'https://example.test/sync')
  vi.stubEnv('IBIS_SYNC_WEBHOOK_SECRET', 'test-secret')
  const fetchMock = vi.fn(async (_url, options) => {
    const body = JSON.parse(options.body)
    expect(body.items).toHaveLength(1)
    const { sku } = body.items[0]
    if (sku === 'second') throw new DOMException('Timed out', 'TimeoutError')
    return Response.json({
      event: body.event,
      items: [{ sku, status: 'updated' }],
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  const payload = {
    findByID: async ({ id }: { id: string }) => ({ id, sku: id, priceRetail: 10, stockQty: 5 }),
  } as unknown as Payload
  const results = await syncCommittedOrderStockToIbis(payload, ['first', 'second', 'third'])
  expect(results.map(({ status }) => status)).toEqual(['sent', 'failed', 'sent'])
  expect(fetchMock).toHaveBeenCalledTimes(3)
})
