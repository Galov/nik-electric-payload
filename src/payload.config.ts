import { mongooseAdapter } from '@payloadcms/db-mongodb'
import { resendAdapter } from '@payloadcms/email-resend'
import { bg as payloadBg } from '@payloadcms/translations/languages/bg'
import { bg as ecommerceBg } from '@payloadcms/plugin-ecommerce/translations/languages/bg'

import {
  BoldFeature,
  EXPERIMENTAL_TableFeature,
  IndentFeature,
  ItalicFeature,
  LinkFeature,
  OrderedListFeature,
  UnderlineFeature,
  UnorderedListFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'

import { SyncIssues } from '@/collections/SyncIssues'
import { Brands } from '@/collections/Brands'
import { Categories } from '@/collections/Categories'
import { ContactInquiries } from '@/collections/ContactInquiries'
import { Media } from '@/collections/Media'
import { Partners } from '@/collections/Partners'
import { Users } from '@/collections/Users'
import { OrderDeliveryActions } from '@/collections/OrderDeliveryActions'
import { IbisOrderKeys } from '@/collections/IbisOrderKeys'
import { ibisOrders } from '@/endpoints/ibis-orders'
import { legacyLogin } from '@/endpoints/legacy-login'
import { microinvestWebhook } from '@/endpoints/microinvest-webhook'
import { ContactPage } from '@/globals/ContactPage'
import { Footer } from '@/globals/Footer'
import { Header } from '@/globals/Header'
import { PrivacyPage } from '@/globals/PrivacyPage'
import { ShopPage } from '@/globals/ShopPage'
import { TermsPage } from '@/globals/TermsPage'
import { plugins } from './plugins'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const emailEnabled = process.env.EMAIL_ENABLED === 'true'
const emailFromAddress = process.env.EMAIL_FROM_ADDRESS || process.env.EMAIL_FROM
const emailAdapter =
  emailEnabled && process.env.RESEND_API_KEY
    ? resendAdapter({
        apiKey: process.env.RESEND_API_KEY,
        defaultFromAddress: emailFromAddress || 'no-reply@nikelectric.com',
        defaultFromName: process.env.EMAIL_FROM_NAME || 'Ник Електрик',
      })
    : undefined

export default buildConfig({
  admin: {
    components: {
      beforeDashboard: [
        {
          exportName: 'BeforeDashboard',
          path: '@/components/BeforeDashboard',
        },
      ],
      graphics: {
        Icon: {
          exportName: 'AdminIcon',
          path: '@/components/Logo/AdminIcon',
        },
        Logo: {
          exportName: 'AdminLogo',
          path: '@/components/Logo/AdminLogo',
        },
      },
    },
    dateFormat: 'dd.MM.yyyy, HH:mm',
    timezones: {
      defaultTimezone: 'Europe/Sofia',
      supportedTimezones: [
        {
          label: 'Europe/Sofia',
          value: 'Europe/Sofia',
        },
      ],
    },
    user: Users.slug,
  },
  collections: [Users, Brands, Categories, Partners, ContactInquiries, Media, IbisOrderKeys, OrderDeliveryActions, SyncIssues],
  db: mongooseAdapter({
    url: process.env.DATABASE_URL || '',
  }),
  editor: lexicalEditor({
    features: () => {
      return [
        UnderlineFeature(),
        BoldFeature(),
        ItalicFeature(),
        OrderedListFeature(),
        UnorderedListFeature(),
        LinkFeature({
          enabledCollections: ['products', 'categories', 'brands'],
          fields: ({ defaultFields }) => {
            const defaultFieldsWithoutUrl = defaultFields.filter((field) => {
              if ('name' in field && field.name === 'url') return false
              return true
            })

            return [
              ...defaultFieldsWithoutUrl,
              {
                name: 'url',
                type: 'text',
                admin: {
                  condition: ({ linkType }) => linkType !== 'internal',
                },
                label: ({ t }) => t('fields:enterURL'),
                required: true,
              },
            ]
          },
        }),
        IndentFeature(),
        EXPERIMENTAL_TableFeature(),
      ]
    },
  }),
  i18n: {
    fallbackLanguage: 'bg',
    supportedLanguages: {
      bg: {
        ...payloadBg,
        translations: {
          ...payloadBg.translations,
          ...ecommerceBg.translations,
          general: {
            ...payloadBg.translations.general,
            noResults:
              'Няма намерени {{label}}. {{label}} не съществуват или не отговарят на зададените филтри.',
          },
        },
      },
    },
  },
  ...(emailAdapter ? { email: emailAdapter } : {}),
  endpoints: [
    { path: '/integrations/ibis/orders', method: 'post', handler: ibisOrders },
    {
      handler: legacyLogin,
      method: 'post',
      path: '/integrations/legacy-auth/login',
    },
    {
      handler: microinvestWebhook,
      method: 'post',
      path: '/integrations/microinvest/webhook',
    },
  ],
  globals: [Header, Footer, TermsPage, PrivacyPage, ContactPage, ShopPage],
  plugins,
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  // Sharp is now an optional dependency -
  // if you want to resize images, crop, set focal point, etc.
  // make sure to install it and pass it to the config.
  // sharp,
})
