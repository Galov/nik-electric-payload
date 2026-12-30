import type { GlobalConfig } from 'payload'

import { adminOnly } from '@/access/adminOnly'
import {
  BoldFeature,
  FixedToolbarFeature,
  InlineToolbarFeature,
  ItalicFeature,
  LinkFeature,
  OrderedListFeature,
  UnorderedListFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'

const bannerSlideFields = () => [
  {
    name: 'image',
    label: 'Изображение',
    type: 'upload' as const,
    relationTo: 'media' as const,
  },
  {
    name: 'url',
    label: 'Линк',
    type: 'text' as const,
    admin: {
      description: 'Незадължително. Ако е попълнен, банерът ще води към този адрес.',
    },
  },
  {
    name: 'openInNewTab',
    label: 'Отвори в нов раздел',
    type: 'checkbox' as const,
    defaultValue: false,
  },
]

const bannerFields = (label: string) => ({
  name: 'bottomBanner',
  label,
  type: 'group' as const,
  fields: [...bannerSlideFields()],
})

export const ShopPage: GlobalConfig = {
  slug: 'shopPage',
  label: 'Каталог',
  access: {
    read: () => true,
    update: adminOnly,
  },
  admin: {
    group: 'Сайт',
  },
  fields: [
    {
      name: 'announcement',
      label: 'Съобщение в каталога',
      type: 'group',
      admin: {
        description: 'Показва се само в каталога, над горния банер.',
      },
      fields: [
        {
          name: 'enabled',
          label: 'Показвай съобщението',
          type: 'checkbox',
          defaultValue: false,
        },
        {
          name: 'title',
          label: 'Заглавие',
          type: 'text',
          admin: { description: 'Незадължително.' },
        },
        {
          name: 'content',
          label: 'Текст на съобщението',
          type: 'richText',
          editor: lexicalEditor({
            features: () => [
              BoldFeature(),
              ItalicFeature(),
              OrderedListFeature(),
              UnorderedListFeature(),
              LinkFeature({ enabledCollections: [] }),
              FixedToolbarFeature(),
              InlineToolbarFeature(),
            ],
          }),
        },
        {
          type: 'row',
          fields: [
            {
              name: 'startsAt',
              label: 'Начална дата и час',
              type: 'date',
              timezone: true,
              admin: {
                date: { pickerAppearance: 'dayAndTime' },
                description: 'Без дата съобщението се показва веднага след включване.',
                width: '50%',
              },
            },
            {
              name: 'endsAt',
              label: 'Крайна дата и час',
              type: 'date',
              timezone: true,
              admin: {
                date: { pickerAppearance: 'dayAndTime' },
                description: 'Скрива се в посочения момент. Без дата остава до изключване.',
                width: '50%',
              },
              validate: (value, { siblingData }) => {
                const start = (siblingData as { startsAt?: string | null })?.startsAt
                if (value && start && new Date(value).getTime() <= new Date(start).getTime()) {
                  return 'Крайната дата трябва да бъде след началната дата.'
                }
                return true
              },
            },
          ],
        },
      ],
    },
    {
      name: 'topBanners',
      label: 'Горен банер (слайдове)',
      type: 'array',
      labels: {
        plural: 'Слайдове',
        singular: 'Слайд',
      },
      admin: {
        description: 'Добави едно или повече изображения за горния слайдър на каталога.',
      },
      fields: bannerSlideFields(),
    },
    bannerFields('Долен банер'),
  ],
}
