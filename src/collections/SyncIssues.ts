import type { CollectionConfig } from 'payload'
import { adminOnly } from '@/access/adminOnly'

export const SyncIssues: CollectionConfig = {
  slug: 'sync-issues',
  labels: {
    singular: 'Проблем при синхронизация на продукт от МИ',
    plural: 'Проблеми при синхронизация на продукти от МИ',
  },
  access: { read: adminOnly, create: () => false, update: () => false, delete: () => false },
  admin: {
    group: 'Каталог',
    baseFilter: () => ({ lastAttemptAt: { exists: true } }),
    useAsTitle: 'sku',
    defaultColumns: ['sku', 'miProductId', 'status', 'reason', 'lastAttemptAt'],
    description:
      'Неуспешни входящи обновявания от МИ. Успешна обработка на същия артикул разрешава проблема автоматично.',
  },
  defaultSort: '-lastAttemptAt',
  fields: [
    { name: 'issueKey', type: 'text', required: true, unique: true, admin: { hidden: true } },
    { name: 'sku', label: 'SKU', type: 'text' },
    { name: 'miProductId', label: 'МИ ID', type: 'number', index: true },
    { name: 'product', label: 'Продукт', type: 'relationship', relationTo: 'products' },
    {
      name: 'status',
      label: 'Състояние',
      type: 'select',
      required: true,
      index: true,
      options: [
        { label: 'Изисква внимание', value: 'open' },
        { label: 'Разрешен', value: 'resolved' },
      ],
    },
    { name: 'reason', label: 'Причина', type: 'textarea' },
    { name: 'event', label: 'Събитие от МИ', type: 'text' },
    { name: 'lastAttemptAt', label: 'Последен неуспешен опит', type: 'date' },
    { name: 'lastResultAt', type: 'date', required: true, admin: { hidden: true } },
    { name: 'resolvedAt', label: 'Разрешен на', type: 'date' },
  ],
}
