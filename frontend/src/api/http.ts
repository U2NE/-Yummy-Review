import type { FoodCategory, LocationCategory, MenuDetail, MenuListItem, MenuType } from '../types'
import type { HanipApi, MenuQuery, MenuSort, Page, RestaurantQuery, RestaurantResult, RestaurantSort } from './types'
import { request } from './request'
import { hasLiveReviews, reviewsApi } from './reviews'

interface Categories {
  locations: LocationCategory[]
  foods: FoodCategory[]
  menu_types: MenuType[]
  tags: MenuType[]
}

const menuOrder: Record<MenuSort, string> = {
  latest: 'latest', price: 'price_asc', rating: 'rating_desc', reviews: 'reviews_desc', distance: 'distance_asc',
}
const restaurantOrder: Record<RestaurantSort, string> = {
  latest: 'latest', name: 'name_asc', distance: 'distance_asc', rating: 'rating_desc',
}
const unsupported = async (): Promise<never> => { throw new Error('현재 사용할 수 없는 기능이에요.') }
const cover = <T extends MenuListItem>(item: T): T =>
  item.menu.image ? item : { ...item, menu: { ...item.menu, image: '/favicon.svg' } }

function menuParams({ q, categoryId, tagId, locationId, openNow, maxPrice, maxWalk, menuTypeId, excludeSoldout,
  maxSpiciness, portion, soloOrder, cafeteria, sort = 'latest' }: MenuQuery) {
  const query = new URLSearchParams({ sort: menuOrder[sort] })
  if (q) query.set('q', q)
  if (categoryId !== undefined) query.set('food_category_id', String(categoryId))
  if (tagId !== undefined) query.set('tag_id', String(tagId))
  if (locationId !== undefined) query.set('location_id', String(locationId))
  if (openNow) query.set('open_now', 'true')
  if (maxPrice !== undefined) query.set('max_price', String(maxPrice))
  if (maxWalk !== undefined) query.set('max_walk_minutes', String(maxWalk))
  if (menuTypeId !== undefined) query.set('menu_type_id', String(menuTypeId))
  if (excludeSoldout) query.set('exclude_soldout', 'true')
  if (maxSpiciness !== undefined) query.set('max_spiciness', String(maxSpiciness))
  if (portion) query.set('portion', portion)
  if (soloOrder) query.set('solo_order', 'true')
  if (cafeteria) query.set('cafeteria', 'true')
  return query
}

function restaurantParams({ q, categoryId, tagId, locationId, openNow, maxWalk, cafeteria, soloFriendly, sort = 'latest' }: RestaurantQuery) {
  const query = new URLSearchParams({ sort: restaurantOrder[sort] })
  if (q) query.set('q', q)
  if (categoryId !== undefined) query.set('food_category_id', String(categoryId))
  if (tagId !== undefined) query.set('tag_id', String(tagId))
  if (locationId !== undefined) query.set('location_id', String(locationId))
  if (openNow) query.set('open_now', 'true')
  if (maxWalk !== undefined) query.set('max_walk_minutes', String(maxWalk))
  if (cafeteria) query.set('cafeteria', 'true')
  if (soloFriendly) query.set('solo_friendly', 'true')
  return query
}

export function createHttpApi(base: string): HanipApi {
  const get = <T>(path: string) => request<T>(base, path)
  const data = async <T>(path: string) => (await get<{ data: T }>(path)).data
  let categoryRequest: Promise<Categories> | undefined
  function categories() {
    categoryRequest ??= data<Categories>('/categories')
      .finally(() => { categoryRequest = undefined })
    return categoryRequest
  }

  async function collect<T>(path: string, query: URLSearchParams, rowId: (row: T) => number) {
    const items: T[] = []
    const seen = new Set<number>()
    query.set('page_size', '100')
    for (let page = 1; ; page++) {
      query.set('page', String(page))
      const result = await get<Page<T>>(`${path}?${query}`)
      for (const item of result.data) {
        const id = rowId(item)
        if (seen.has(id)) continue
        seen.add(id)
        items.push(item)
      }
      if (!result.data.length || result.meta.page * result.meta.page_size >= result.meta.total) return items
    }
  }

  const menus = async (path: string, query: URLSearchParams) =>
    (await collect<MenuListItem>(path, query, (item) => item.menu.id)).map(cover)

  async function listingPage<T>(path: string, query: URLSearchParams, page: number, pageSize: number) {
    query.set('page_size', String(pageSize))
    query.set('page', String(page))
    const result = await get<Page<T>>(`${path}?${query}`)
    const last = Math.max(1, Math.ceil(result.meta.total / pageSize))
    if (page <= last) return result
    if (!result.meta.total) return { ...result, meta: { ...result.meta, page: 1 } }
    query.set('page', String(last))
    return get<Page<T>>(`${path}?${query}`)
  }

  return {
    getSession: async () => null, login: unsupported, logout: unsupported,
    listLocations: async () => (await categories()).locations,
    listFoodCategories: async () => (await categories()).foods,
    listMenuTypes: async () => (await categories()).menu_types,
    listTags: async () => (await categories()).tags,
    getHomeStats: () => data('/home-stats'),
    listMenus: (query) => menus('/menus', menuParams(query)),
    listRestaurants: (query) => collect<RestaurantResult>('/restaurants', restaurantParams(query), (item) => item.restaurant.id),
    async listMenuPage(query, page, pageSize) {
      const result = await listingPage<MenuListItem>('/menus', menuParams(query), page, pageSize)
      return { ...result, data: result.data.map(cover) }
    },
    listRestaurantPage: (query, page, pageSize) => listingPage('/restaurants', restaurantParams(query), page, pageSize),
    getMenu: async (id) => cover(await data<MenuDetail>(`/menus/${id}`)),
    getRestaurant: (id) => data(`/restaurants/${id}`),
    listRestaurantMenus: (id, archived) => menus(`/restaurants/${id}/${archived ? 'archived-menus' : 'menus'}`, new URLSearchParams()),
    listMenuReviews: (id) => hasLiveReviews ? reviewsApi.listForMenu(id) : Promise.resolve([]),
    listRestaurantReviews: (id) => hasLiveReviews ? reviewsApi.listForRestaurant(id) : Promise.resolve([]),
    async listSameTypeMenus(id, sort = 'price_asc', preferredMenu) {
      const query = new URLSearchParams({ sort })
      if (preferredMenu !== undefined) query.set('menu_id', String(preferredMenu))
      return (await collect<MenuDetail>(`/menu-types/${id}/compare`, query, (item) => item.menu.id)).map(cover)
    },
    async getMenuType(id) {
      const matched = (await categories()).menu_types.find((type) => type.id === id)
      if (!matched) throw new Error('메뉴 종류를 찾지 못했어요.')
      return matched
    },
    createMenuReview: unsupported, getMenuReview: unsupported, checkReviewPassword: unsupported,
    updateMenuReview: unsupported, deleteReview: unsupported, submitCorrection: unsupported,
    listCorrections: unsupported, resolveCorrection: unsupported, updateMenu: unsupported,
    listPriceHistory: unsupported, listOwnerReviews: unsupported, saveReply: unsupported, reportReview: unsupported,
    listReports: unsupported, getReportDetail: unsupported, recordModeration: unsupported,
  }
}
