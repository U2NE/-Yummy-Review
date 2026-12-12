import type { MenuDetail, MenuType, RatingSummary, Restaurant } from '../frontend/src/types.ts'
import type { RestaurantResult } from '../frontend/src/api/types.ts'
import { ApiError, type Supabase } from './supabase.ts'
import type { RestaurantRatingRow, Reviews } from './reviews.ts'
import type { Management } from './management.ts'
import { readHoursCatalog, todayHours } from './hours.ts'

const emptyRating: RatingSummary = { average: null, raters: 0, reviewCount: 0 }
const walkMinutes = (restaurant: Restaurant | undefined) =>
  restaurant?.walkMinutes ?? restaurant?.estimatedWalkMinutes ?? Infinity

interface CategoryRow {
  id: number
  name: string
  kind: 'locations' | 'foods' | 'tags'
  legacy_value: string | null
}

interface RestaurantRow {
  id: number
  name: string
  address: string | null
  region: string | null
  description: string | null
  hanip_catalog_source_url: string | null
  hanip_cuisine_category: string | null
  hanip_photo_url: string | null
  hanip_photo_source_url: string | null
  hanip_photo_caption: string | null
  hanip_instagram_post_code: string | null
  hanip_hours_verified_at: string | null
  hanip_walk_minutes: number | null
  hanip_walk_estimate_minutes: number | null
  hanip_phone: string | null
  hanip_is_cafeteria: boolean
  hanip_building: string | null
  hanip_contractor: string | null
  hanip_solo_friendly: boolean | null
  hanip_food_codes: string[]
  hanip_closed_at: string | null
  updated_at: string
}

interface MenuRow {
  id: number
  restaurant_id: number
  name: string
  description: string | null
  price_krw: number | null
  cuisine_category: string
  photo_media_id: string | null
  hanip_instagram_post_code: string | null
  active: boolean
  hanip_menu_type_id: number | null
  hanip_portion: string | null
  updated_at: string
}

interface MenuDetailsRow {
  menu_id: number
  spiciness: number | null
  saltiness: number | null
  oiliness: number | null
  solo_order: boolean | null
  small_portion: boolean | null
  components: string[]
  season_start: string | null
  season_end: string | null
}

function dateInKorea() {
  return new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)
}

function availableInSeason(details: MenuDetailsRow | undefined, date: string) {
  return !details?.season_start || !details.season_end || (details.season_start <= date && date <= details.season_end)
}

const menuFields = 'id,restaurant_id,name,description,price_krw,cuisine_category,photo_media_id,hanip_instagram_post_code,hanip_menu_type_id,hanip_portion,active,updated_at'
const restaurantFields = [
  'id', 'name', 'address', 'region', 'description', 'hanip_catalog_source_url',
  'hanip_cuisine_category', 'hanip_photo_url', 'hanip_photo_source_url', 'hanip_photo_caption', 'hanip_instagram_post_code',
  'hanip_hours_verified_at',
  'hanip_walk_minutes', 'hanip_walk_estimate_minutes', 'hanip_phone', 'hanip_is_cafeteria', 'hanip_building', 'hanip_contractor',
  'hanip_solo_friendly', 'hanip_food_codes', 'hanip_closed_at', 'updated_at',
].join(',')
const missing = () => new ApiError(404, 'NOT_FOUND', '요청하신 정보를 찾을 수 없어요.')

export function publicId(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new ApiError(502, 'INVALID_DATA', '지원하지 않는 데이터 식별자예요.')
  return value
}

export function readId(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new ApiError(400, 'INVALID_INPUT', '식별자가 올바르지 않아요.')
  }
  return Number(value)
}

export function readPage(params: URLSearchParams) {
  const page = readId(params.get('page') ?? '1')
  const pageSize = readId(params.get('page_size') ?? '20')
  if (pageSize > 100 || !Number.isSafeInteger((page - 1) * pageSize)) {
    throw new ApiError(400, 'INVALID_INPUT', '페이지 범위가 올바르지 않아요.')
  }
  return { page, page_size: pageSize, offset: (page - 1) * pageSize }
}

function flag(params: URLSearchParams, name: string) {
  const value = params.get(name)
  if (value !== null && value !== 'true' && value !== 'false') {
    throw new ApiError(400, 'INVALID_INPUT', '필터 조건이 올바르지 않아요.')
  }
  return value === 'true'
}

function limit(params: URLSearchParams, key: string) {
  const text = params.get(key)
  if (text === null) return null
  const value = Number(text)
  if (!/^\d+$/.test(text) || value > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '숫자 검색 조건을 확인해 주세요.')
  return value
}

export function createCatalog(db: Supabase, reviews?: Reviews, management?: Management) {
  let cached: { until: number; data: ReturnType<typeof load> } | undefined
  async function load() {
    const [restaurants, menus, hours, types, details, categories, foodLinks] = await Promise.all([
      db.all<RestaurantRow>('restaurants', { select: restaurantFields, order: 'id.asc' }),
      db.all<MenuRow>('menus', {
        select: menuFields,
        active: 'eq.true', order: 'id.asc',
      }),
      readHoursCatalog(db),
      db.all<MenuType>('hanip_menu_types', { select: 'id,name', order: 'id.asc' }),
      db.all<MenuDetailsRow>('hanip_menu_details', { select: '*', order: 'menu_id.asc' }),
      db.all<CategoryRow>('hanip_catalog_categories', { select: 'id,name,kind,legacy_value', order: 'kind.asc,id.asc' }),
      db.all<{ restaurant_id: number; category_id: number }>('hanip_restaurant_food_categories', {
        select: 'restaurant_id,category_id', order: 'restaurant_id.asc,category_id.asc',
      }),
    ])
    const locations = categories.filter(({ kind }) => kind === 'locations')
    const locationIds = new Map(locations.map(({ id, legacy_value }) => [legacy_value, id]))
    const foods = categories.filter(({ kind }) => kind === 'foods')
    const tags = categories.filter(({ kind }) => kind === 'tags')
    const tagLinks = tags.length ? await db.all<{ restaurant_id: number; tag_id: number }>('hanip_restaurant_tags', {
      select: 'restaurant_id,tag_id', order: 'restaurant_id.asc,tag_id.asc',
    }) : []
    const tagsByRestaurant = new Map<number, MenuType[]>()
    const tagById = new Map(tags.map(({ id, name }) => [id, { id, name }]))
    for (const { restaurant_id, tag_id } of tagLinks) {
      const tag = tagById.get(tag_id)
      if (!tag) continue
      const selected = tagsByRestaurant.get(restaurant_id) ?? []
      selected.push(tag)
      tagsByRestaurant.set(restaurant_id, selected)
    }
    const cuisines = new Map(foods.map((category) => [category.legacy_value, category]))
    const restaurantCategories = new Map<number, Set<number>>()
    for (const menu of menus) {
      const id = cuisines.get(menu.cuisine_category)?.id
      if (id == null) continue
      const categories = restaurantCategories.get(menu.restaurant_id) ?? new Set<number>()
      categories.add(id)
      restaurantCategories.set(menu.restaurant_id, categories)
    }
    for (const row of restaurants) {
      const categories = restaurantCategories.get(row.id) ?? new Set<number>()
      for (const code of [row.hanip_cuisine_category, ...row.hanip_food_codes]) {
        const category = code === null ? undefined : cuisines.get(code)
        if (category) categories.add(category.id)
      }
      restaurantCategories.set(row.id, categories)
    }
    const explicitFoods = new Map<number, Set<number>>()
    for (const { restaurant_id, category_id } of foodLinks) {
      const selected = explicitFoods.get(restaurant_id) ?? new Set<number>()
      selected.add(category_id)
      explicitFoods.set(restaurant_id, selected)
    }
    const restaurantById = new Map(restaurants.map((row): [number, Restaurant] => [row.id, {
      id: publicId(row.id), name: row.name, address: row.address ?? '', tagline: row.description ?? undefined,
      locationCategoryId: row.region ? locationIds.get(row.region) ?? null : null,
      categoryIds: [...(explicitFoods.get(row.id) ?? restaurantCategories.get(row.id) ?? [])],
      walkMinutes: row.hanip_walk_minutes, estimatedWalkMinutes: row.hanip_walk_estimate_minutes ?? undefined,
      phone: row.hanip_phone ?? undefined, isCafeteria: row.hanip_is_cafeteria,
      building: row.hanip_building ?? undefined, contractor: row.hanip_contractor ?? undefined,
      soloFriendly: row.hanip_solo_friendly ?? undefined,
      tags: tagsByRestaurant.get(row.id)?.map(({ name }) => name) ?? [],
      tagIds: tagsByRestaurant.get(row.id)?.map(({ id }) => id) ?? [],
      status: row.hanip_closed_at === null ? 'open' : 'closed_permanently', infoVerifiedAt: row.hanip_hours_verified_at,
      updatedAt: row.updated_at,
      hoursVerifiedAt: row.hanip_hours_verified_at,
      hours: hours.byRestaurant.get(row.id)?.hours ?? [],
      overrides: hours.byRestaurant.get(row.id)?.overrides ?? [],
      images: row.hanip_photo_url ? [row.hanip_photo_url] : [],
      catalogSourceUrl: row.hanip_catalog_source_url ?? undefined,
      photoSourceUrl: row.hanip_photo_source_url ?? undefined,
      photoCaption: row.hanip_photo_caption ?? undefined,
      instagramPostCode: row.hanip_instagram_post_code ?? undefined,
    }]))
    const menuTypes = new Map(types.map((type) => [publicId(type.id), type]))
    return { locations, foods, tags, cuisines, menus, restaurantById, seasons: hours.seasons, menuTypes,
      menuDetails: new Map(details.map((info) => [info.menu_id, info])) }
  }

  function snapshot() {
    if (cached && cached.until > Date.now()) return cached.data
    const data = load().catch((error: unknown) => {
      if (cached?.data === data) cached = undefined
      throw error
    })
    cached = { until: Date.now() + 10_000, data }
    return data
  }

  async function cards(data: Awaited<ReturnType<typeof load>>, rows: MenuRow[], summaries?: Awaited<ReturnType<Reviews['ratings']>>, token?: string) {
    const mediaIds = [...new Set(rows.map((row) => row.photo_media_id).filter((id) => id != null))]
    const metadata = new Map<number, { photo_id: string | null; unverified: boolean }>()
    async function catalogPhotos() {
      for (let offset = 0; offset < rows.length; offset += 100) {
        const values = await db.rpc<Array<{ menu_id: number; photo_id: string | null; unverified: boolean }>>(
          'hanip_menu_catalog_metadata', { p_ids: rows.slice(offset, offset + 100).map(({ id }) => id) }, token)
        for (const value of values) metadata.set(value.menu_id, value)
      }
      return db.signReviewPhotos([...new Set([...metadata.values()].flatMap(({ photo_id }) => photo_id ? [photo_id] : []))], token)
    }
    const [photos, operations, newPhotos] = await Promise.all([
      db.signedImages(mediaIds).catch(() => new Map<string, string>()),
      management?.operations(rows.map((row) => row.id), token),
      catalogPhotos().catch(() => new Map<string, string>()),
    ])
    const date = dateInKorea()
    return rows.map((row): MenuDetail => {
      const restaurant = data.restaurantById.get(row.restaurant_id)
      if (!restaurant) throw missing()
      const summary = summaries?.get(row.id)
      const state = operations?.get(row.id)
      const details = data.menuDetails.get(row.id)
      const saleStatus = state?.sale_status ?? (row.active ? 'on_sale' : 'discontinued')
      const photoId = metadata.get(row.id)?.photo_id
      const photo = photoId ? { id: photoId, url: newPhotos.get(photoId) ?? '' } : undefined
      const type = row.hanip_menu_type_id === null ? null : data.menuTypes.get(row.hanip_menu_type_id) ?? null
      const cuisine = data.cuisines.get(row.cuisine_category)
      return {
        menu: {
          id: publicId(row.id), restaurantId: restaurant.id, name: row.name, description: row.description ?? '',
          foodCategoryId: cuisine?.id ?? null,
          priceKrw: row.price_krw, priceVerifiedAt: state?.price_verified_at ?? null,
          image: photo?.url || photos.get(row.photo_media_id ?? '') || '', updatedAt: row.updated_at,
          catalogPhoto: photo,
          instagramPostCode: photo?.url ? undefined : row.hanip_instagram_post_code ?? undefined,
          saleStatus: saleStatus === 'on_sale' && details?.season_start ? 'seasonal' : saleStatus, menuTypeId: type?.id ?? null,
          portion: row.hanip_portion ?? undefined,
          spiciness: details?.spiciness ?? undefined, saltiness: details?.saltiness ?? undefined,
          oiliness: details?.oiliness ?? undefined, soloOrder: details?.solo_order ?? undefined,
          smallPortion: details?.small_portion ?? undefined, components: details?.components,
          seasonStart: details?.season_start ?? undefined, seasonEnd: details?.season_end ?? undefined,
          inSeason: availableInSeason(details, date),
          soldOutDates: state?.soldout_on ? [state.soldout_on] : [], unverified: metadata.get(row.id)?.unverified ?? false,
        },
        restaurant: { ...restaurant, todayHours: todayHours(restaurant.hours, restaurant.overrides, data.seasons) },
        locationName: data.locations.find((item) => item.id === restaurant.locationCategoryId)?.name ?? '지역 정보 없음',
        categoryName: cuisine?.name ?? '기타',
        rating: summary ? { average: summary.rating, raters: summary.rater_count, reviewCount: summary.review_count } : emptyRating,
        aspectAverages: {
          taste: summary?.taste_rating ?? null, value: summary?.value_rating ?? null, portion: summary?.portion_rating ?? null,
        },
        menuType: type,
      }
    })
  }

  function restaurantCard(data: Awaited<ReturnType<typeof load>>, restaurant: Restaurant, menuPhoto?: string,
    summary?: RestaurantRatingRow): RestaurantResult {
    return {
      restaurant: { ...restaurant, todayHours: todayHours(restaurant.hours, restaurant.overrides, data.seasons) },
      rating: summary ? { average: summary.rating, raters: summary.rater_count, reviewCount: summary.review_count } : emptyRating,
      reviewItems: summary?.items,
      menuPhoto,
      locationName: data.locations.find((location) => location.id === restaurant.locationCategoryId)?.name ?? '지역 정보 없음',
      categoryNames: data.foods.filter((food) => restaurant.categoryIds.includes(food.id)).map((food) => food.name),
    }
  }

  return {
    invalidate() { cached = undefined },
    async seasons() { return (await snapshot()).seasons },
    async managedRestaurants(ids: number[], isAdmin: boolean) {
      const { restaurantById } = await snapshot()
      return [...restaurantById.values()].filter((restaurant) => isAdmin || ids.includes(restaurant.id))
    },
    async managedMenus(restaurantId: number, token: string | undefined) {
      const rows: MenuRow[] = []
      let afterId = 0
      for (;;) {
        const page = await db.rpc<MenuRow[]>('hanip_managed_menu_rows', {
          p_restaurant_id: restaurantId, p_after_id: afterId,
        }, token)
        rows.push(...page)
        if (page.length < 100) break
        afterId = page[page.length - 1].id
      }
      const state = await snapshot()
      const known = new Map(state.menuDetails)
      for (let after = 0; ; ) {
        const page = await db.rpc<MenuDetailsRow[]>('hanip_managed_menu_details', {
          p_restaurant_id: restaurantId, p_after_id: after,
        }, token)
        for (const info of page) known.set(info.menu_id, info)
        if (page.length < 100) break
        after = page[page.length - 1].menu_id
      }
      return (await cards({ ...state, menuDetails: known }, rows, undefined, token)).map((card) => card.menu)
    },
    async categories() {
      const { locations, foods, tags, menuTypes } = await snapshot()
      return { locations: locations.map(({ id, name }) => ({ id, name })),
        foods: foods.map(({ id, name }) => ({ id, name })), menu_types: [...menuTypes.values()], tags: tags.map(({ id, name }) => ({ id, name })) }
    },
    async homeStats() {
      const data = await snapshot()
      const openIds = new Set([...data.restaurantById.values()].filter((row) => row.status === 'open').map((row) => row.id))
      const date = dateInKorea()
      const menus = data.menus.filter((menu) => openIds.has(menu.restaurant_id) && availableInSeason(data.menuDetails.get(menu.id), date))
      const [summaries, restaurantSummaries] = await Promise.all([
        reviews?.ratings(menus.map((menu) => menu.id)),
        reviews?.restaurantRatings([...openIds]),
      ])
      const reviewCount = [...(summaries?.values() ?? []), ...(restaurantSummaries?.values() ?? [])]
        .reduce((sum, row) => sum + row.review_count, 0)
      return { restaurants: openIds.size, menus: menus.length, reviews: reviewCount }
    },
    async archivedMenus(restaurantId: number, params: URLSearchParams) {
      const { page, page_size, offset } = readPage(params)
      const data = await snapshot()
      const restaurant = data.restaurantById.get(restaurantId)
      if (!restaurant) throw missing()
      const rows = await db.all<MenuRow>('hanip_archived_menus', {
        restaurant_id: `eq.${restaurantId}`, select: menuFields, order: 'id.desc',
      })
      if (restaurant.status === 'closed_permanently') {
        rows.push(...data.menus.filter((menu) => menu.restaurant_id === restaurantId))
        rows.sort((first, second) => second.id - first.id)
      }
      const visible = rows.slice(offset, offset + page_size)
      return {
        data: await cards(data, visible, await reviews?.ratings(visible.map((menu) => menu.id))),
        meta: { page, page_size, total: rows.length },
      }
    },
    async listMenus(params: URLSearchParams, restaurantId?: number, compareType?: number) {
      const { page, page_size, offset } = readPage(params)
      const search = params.get('q')?.trim().toLocaleLowerCase('ko') ?? ''
      const location = params.has('location_id') ? readId(params.get('location_id')!) : null
      const food = params.has('food_category_id') ? readId(params.get('food_category_id')!) : null
      const requestedRestaurant = params.get('restaurant_id')
      const tag = params.has('tag_id') ? readId(params.get('tag_id')!) : null
      const requestedType = params.get('menu_type_id')
      const restaurantFilter = restaurantId ?? (requestedRestaurant === null ? null : readId(requestedRestaurant))
      const typeFilter = compareType ?? (requestedType === null ? null : readId(requestedType))
      const openNow = flag(params, 'open_now')
      const excludeSoldout = flag(params, 'exclude_soldout')
      const maxPrice = limit(params, 'max_price')
      const maxWalk = limit(params, 'max_walk_minutes')
      const maxSpiciness = limit(params, 'max_spiciness')
      const portion = params.get('portion')
      const soloOrder = flag(params, 'solo_order')
      const cafeteria = flag(params, 'cafeteria')
      const sort = params.get('sort') ?? (compareType === undefined ? 'latest' : 'price_asc')
      if (search.length > 100 || (maxSpiciness !== null && maxSpiciness > 3)
        || (portion !== null && portion !== 'small' && portion !== 'regular')
        || !['latest', 'price_asc', 'rating_desc', 'reviews_desc', 'distance_asc'].includes(sort)) {
        throw new ApiError(400, 'INVALID_INPUT', '검색 또는 정렬 조건이 올바르지 않아요.')
      }
      const data = await snapshot()
      if (restaurantId !== undefined && !data.restaurantById.has(restaurantId)) throw missing()
      if (compareType !== undefined && !data.menuTypes.has(compareType)) throw missing()
      const foodCategory = food === null ? undefined : data.foods.find((category) => category.id === food)
      const openRestaurants = openNow ? new Set([...data.restaurantById.values()]
        .filter((row) => todayHours(row.hours, row.overrides, data.seasons).status === 'open').map((row) => row.id)) : null
      const date = dateInKorea()
      let rows = data.menus.filter((row) => {
        const restaurant = data.restaurantById.get(row.restaurant_id)
        const details = data.menuDetails.get(row.id)
        const typeName = row.hanip_menu_type_id == null ? '' : data.menuTypes.get(row.hanip_menu_type_id)?.name ?? ''
        return restaurant && (restaurantFilter == null || restaurant.id === restaurantFilter)
          && (typeFilter === null || row.hanip_menu_type_id === typeFilter)
          && restaurant.status === 'open'
          && availableInSeason(details, date)
          && (!cafeteria || restaurant.isCafeteria)
          && (!soloOrder || details?.solo_order === true)
          && (portion === null || details?.small_portion === (portion === 'small'))
          && (maxSpiciness === null || (details?.spiciness != null && details.spiciness <= maxSpiciness))
          && (location == null || restaurant.locationCategoryId === location)
          && (food === null || (foodCategory && (foodCategory.legacy_value === null
            ? restaurant.categoryIds.includes(food) : row.cuisine_category === foodCategory.legacy_value)))
          && (tag === null || restaurant.tagIds?.includes(tag))
          && (openRestaurants === null || openRestaurants.has(restaurant.id))
          && (maxPrice === null || (row.price_krw !== null && row.price_krw <= maxPrice))
          && (maxWalk === null || walkMinutes(restaurant) <= maxWalk)
          && (!search || `${row.name} ${restaurant.name} ${typeName}`.toLocaleLowerCase('ko').includes(search))
      })
      if (excludeSoldout && management) {
        const operations = await management.operations(rows.map((row) => row.id))
        rows = rows.filter((row) => !operations.get(row.id)?.soldout_on)
      }
      const rankByRating = sort === 'rating_desc' || sort === 'reviews_desc'
      const allRatings = rankByRating ? await reviews?.ratings(rows.map((row) => row.id)) : undefined
      const compareRows = (a: MenuRow, b: MenuRow) => {
        if (sort === 'price_asc') return (a.price_krw ?? Infinity) - (b.price_krw ?? Infinity) || a.id - b.id
        if (sort === 'rating_desc' && allRatings) return (allRatings.get(b.id)?.rating ?? -1) - (allRatings.get(a.id)?.rating ?? -1) || a.id - b.id
        if (sort === 'reviews_desc' && allRatings) return (allRatings.get(b.id)?.review_count ?? 0) - (allRatings.get(a.id)?.review_count ?? 0) || a.id - b.id
        if (sort === 'distance_asc') return walkMinutes(data.restaurantById.get(a.restaurant_id))
          - walkMinutes(data.restaurantById.get(b.restaurant_id)) || a.id - b.id
        return b.id - a.id
      }
      rows.sort(compareRows)
      if (compareType !== undefined) {
        const preferred = params.get('menu_id')
        const preferredId = preferred === null ? null : readId(preferred)
        const preferredRow = rows.find((row) => row.id === preferredId)
        const selected = new Map<number, MenuRow>()
        for (const row of rows) {
          if (!selected.has(row.restaurant_id)) {
            selected.set(row.restaurant_id, preferredRow?.restaurant_id === row.restaurant_id ? preferredRow : row)
          }
        }
        rows = [...selected.values()].sort(compareRows)
      }
      const visible = rows.slice(offset, offset + page_size)
      return {
        data: await cards(data, visible, allRatings ?? await reviews?.ratings(visible.map((row) => row.id))),
        meta: { page, page_size, total: rows.length },
      }
    },
    async menu(id: number) {
      const data = await snapshot()
      const row = data.menus.find((menu) => menu.id === id)
        ?? (await db.table<MenuRow>('hanip_archived_menus', { id: `eq.${id}`, select: menuFields, limit: '1' }))[0]
      if (!row) throw missing()
      const [card] = await cards(data, [row], await reviews?.ratings([row.id]))
      if (management) {
        const assets = await db.rpc<Array<{ legacy_photo: string | null; catalog_photo: string | null; instagram_code: string | null }>>(
          'hanip_merged_menu_photos', { p_menu_id: id },
        )
        if (assets.length) {
          const [legacy, catalog] = await Promise.all([
            db.signedImages(assets.flatMap(({ legacy_photo }) => legacy_photo ? [legacy_photo] : [])).catch(() => new Map<string, string>()),
            db.signReviewPhotos(assets.flatMap(({ catalog_photo }) => catalog_photo ? [catalog_photo] : [])).catch(() => new Map<string, string>()),
          ])
          const photos = [...new Set([...catalog.values(), ...legacy.values()])]
          const posts = [...new Set(assets.flatMap(({ instagram_code }) => instagram_code ? [instagram_code] : []))]
          if (!card.menu.image && !card.menu.instagramPostCode) {
            if (photos.length) card.menu.image = photos.shift()!
            else card.menu.instagramPostCode = posts.shift()
          }
          card.menu.additionalPhotos = photos.filter((photo) => photo !== card.menu.image)
          card.menu.additionalInstagramPosts = posts.filter((post) => post !== card.menu.instagramPostCode)
        }
      }
      return card
    },
    async restaurant(id: number) {
      const data = await snapshot()
      const restaurant = data.restaurantById.get(id)
      if (!restaurant) throw missing()
      const ratings = await reviews?.restaurantRatings([id])
      const card = restaurantCard(data, restaurant, undefined, ratings?.get(id))
      if (management) {
        const merged = await db.rpc<Array<{ photo_url: string | null; instagram_code: string | null }>>(
          'hanip_merged_restaurant_photos', { p_restaurant_id: id },
        )
        if (merged.length) {
          card.restaurant.images = [...new Set([...restaurant.images, ...merged.flatMap(({ photo_url }) => photo_url ? [photo_url] : [])])]
          card.restaurant.additionalInstagramPosts = [...new Set(merged.flatMap(({ instagram_code }) =>
            instagram_code && instagram_code !== restaurant.instagramPostCode ? [instagram_code] : []))]
        }
      }
      return card
    },
    async listRestaurants(params: URLSearchParams) {
      const { page, page_size, offset } = readPage(params)
      const search = params.get('q')?.trim().toLocaleLowerCase('ko') ?? ''
      const location = params.has('location_id') ? readId(params.get('location_id')!) : null
      const food = params.has('food_category_id') ? readId(params.get('food_category_id')!) : null
      const sort = params.get('sort') ?? 'latest'
      const tag = params.has('tag_id') ? readId(params.get('tag_id')!) : null
      const openNow = flag(params, 'open_now')
      const maxWalk = limit(params, 'max_walk_minutes')
      const cafeteria = flag(params, 'cafeteria')
      const soloFriendly = flag(params, 'solo_friendly')
      if (search.length > 100 || !['latest', 'name_asc', 'distance_asc', 'rating_desc'].includes(sort)) {
        throw new ApiError(400, 'INVALID_INPUT', '검색 또는 정렬 조건이 올바르지 않아요.')
      }
      const data = await snapshot()
      const rows = [...data.restaurantById.values()].filter((row) =>
        row.status === 'open'
        && (!cafeteria || row.isCafeteria)
        && (!soloFriendly || row.soloFriendly)
        && (location === null || row.locationCategoryId === location)
        && (food === null || row.categoryIds.includes(food))
        && (tag === null || row.tagIds?.includes(tag))
        && (!openNow || todayHours(row.hours, row.overrides, data.seasons).status === 'open')
        && (maxWalk === null || walkMinutes(row) <= maxWalk)
        && (!search || row.name.toLocaleLowerCase('ko').includes(search)),
      )
      const allRatings = sort === 'rating_desc' ? await reviews?.restaurantRatings(rows.map((row) => row.id)) : undefined
      rows.sort((a, b) => {
        if (sort === 'name_asc') return a.name.localeCompare(b.name, 'ko') || a.id - b.id
        if (sort === 'distance_asc') return walkMinutes(a) - walkMinutes(b) || a.id - b.id
        if (allRatings) return (allRatings.get(b.id)?.rating ?? -1) - (allRatings.get(a.id)?.rating ?? -1) || a.id - b.id
        return b.id - a.id
      })
      const shown = rows.slice(offset, offset + page_size)
      const imageIds = new Map(shown.map((row) => [row.id, data.menus.find((menu) => menu.restaurant_id === row.id && menu.photo_media_id)?.photo_media_id]))
      const [signed, ratings] = await Promise.all([
        db.signedImages([...new Set([...imageIds.values()].filter((id) => id != null))]).catch(() => new Map<string, string>()),
        allRatings ?? reviews?.restaurantRatings(shown.map((row) => row.id)),
      ])
      return {
        data: shown.map((row) => restaurantCard(data, row, signed.get(imageIds.get(row.id) ?? ''), ratings?.get(row.id))),
        meta: { page, page_size, total: rows.length },
      }
    },
  }
}

export type Catalog = ReturnType<typeof createCatalog>
