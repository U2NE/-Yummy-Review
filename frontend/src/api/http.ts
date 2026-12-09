import type { FoodCategory, LocationCategory, MenuDetail, MenuListItem } from '../types'
import type { HanipApi, MenuSort } from './types'

interface Page<T> {
  data: T[]
  meta: { page: number; page_size: number; total: number }
}

const order: Record<MenuSort, string> = { latest: 'latest', price: 'price_asc', rating: 'rating_desc', reviews: 'reviews_desc' }
const unsupported = async (): Promise<never> => { throw new Error('현재 사용할 수 없는 기능이에요.') }
const cover = <T extends MenuListItem>(item: T): T =>
  item.menu.image ? item : { ...item, menu: { ...item.menu, image: '/favicon.svg' } }

export function createHttpApi(base: string): HanipApi {
  async function get<T>(path: string): Promise<T> {
    const response = await fetch(`${base.replace(/\/$/, '')}${path}`)
    const payload = await response.json().catch(() => null)
    if (!response.ok || !payload) throw new Error(payload?.error?.message ?? '한입 API에 연결하지 못했어요.')
    return payload as T
  }

  const data = async <T>(path: string) => (await get<{ data: T }>(path)).data
  let categoryRequest: Promise<{ locations: LocationCategory[]; foods: FoodCategory[] }> | undefined
  function categories() {
    categoryRequest ??= data<{ locations: LocationCategory[]; foods: FoodCategory[] }>('/categories')
      .finally(() => { categoryRequest = undefined })
    return categoryRequest
  }

  async function menus(path: string, query: URLSearchParams) {
    const items: MenuListItem[] = []
    const seen = new Set<number>()
    query.set('page_size', '100')
    for (let page = 1; ; page++) {
      query.set('page', String(page))
      const result = await get<Page<MenuListItem>>(`${path}?${query}`)
      for (const item of result.data) {
        if (seen.has(item.menu.id)) continue
        seen.add(item.menu.id)
        items.push(cover(item))
      }
      if (!result.data.length || result.meta.page * result.meta.page_size >= result.meta.total) return items
    }
  }

  return {
    getSession: async () => null, login: unsupported, logout: unsupported,
    listLocations: async () => (await categories()).locations,
    listFoodCategories: async () => (await categories()).foods,
    getHomeStats: () => data('/home-stats'),
    listMenus: ({ q, categoryId, locationId, sort = 'latest' }) => {
      const query = new URLSearchParams({ sort: order[sort] })
      if (q) query.set('q', q)
      if (categoryId !== undefined) query.set('food_category_id', String(categoryId))
      if (locationId !== undefined) query.set('location_id', String(locationId))
      return menus('/menus', query)
    },
    getMenu: async (id) => cover(await data<MenuDetail>(`/menus/${id}`)),
    getRestaurant: (id) => data(`/restaurants/${id}`),
    listRestaurantMenus: (id) => menus(`/restaurants/${id}/menus`, new URLSearchParams()),
    listMenuReviews: async () => [], listRestaurantReviews: async () => [],
    listSameTypeMenus: unsupported, getMenuType: unsupported,
    createMenuReview: unsupported, getMenuReview: unsupported, checkReviewPassword: unsupported,
    updateMenuReview: unsupported, deleteReview: unsupported, submitCorrection: unsupported,
    listCorrections: unsupported, resolveCorrection: unsupported, updateMenu: unsupported,
    listPriceHistory: unsupported, listOwnerReviews: unsupported, saveReply: unsupported, reportReview: unsupported,
    listReports: unsupported, getReportDetail: unsupported, recordModeration: unsupported,
  }
}
