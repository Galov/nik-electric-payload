// @vitest-environment node
import { expect, it } from 'vitest'
import { buildCategoryPath, getDeepestProductCategory } from '@/utilities/category'
import { buildProductBreadcrumbItems } from '@/utilities/schema'

const parent = { title: 'Готварски печки', slug: 'готварски-печки', parent: null }
const child = { title: 'Скари', slug: 'скари', parent }

it('uses the child even when the inherited parent is listed first', () => {
  const selected = getDeepestProductCategory([parent, child])
  expect(selected).toBe(child)
  const items = buildProductBreadcrumbItems({
    category: selected,
    productName: 'Телескопи',
    productSlug: '300gr03or',
  })
  expect(items.map((item) => item.name)).toEqual([
    'Начало',
    'Каталог',
    'Готварски печки',
    'Скари',
    'Телескопи',
  ])
  expect(items[3].path).toBe(buildCategoryPath(child))
  expect(items[3].path).toBe(
    `/cat/${encodeURIComponent('готварски-печки')}/${encodeURIComponent('готварски-печки-скари')}`,
  )
})

it('selects the same deepest category regardless of ancestor ordering', () => {
  const leaf = { title: 'Трето ниво', slug: 'трето', parent: child }
  expect(getDeepestProductCategory([parent, leaf, child])).toBe(leaf)
  expect(getDeepestProductCategory([child, parent, leaf])).toBe(leaf)
})

it('preserves the first branch when equally deep categories are assigned', () => {
  const sibling = { title: 'Нагреватели', slug: 'нагреватели', parent }
  expect(getDeepestProductCategory([child, sibling])).toBe(child)
})

it('does not invent categories for uncategorized products or unresolved relationships', () => {
  expect(getDeepestProductCategory(undefined)).toBeNull()
  expect(getDeepestProductCategory([])).toBeNull()
  expect(getDeepestProductCategory(['category-id'])).toBeNull()
})
