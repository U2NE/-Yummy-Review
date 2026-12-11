import { createServer, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createCatalog, readId } from './catalog.ts'
import { ApiError, createSupabase } from './supabase.ts'
import { accessToken, createReviews, readJson } from './reviews.ts'
import { createManagement } from './management.ts'
import { existingAccount } from './account.ts'
import { createModeration } from './moderation.ts'
import { createHoursManagement } from './hours.ts'
import { createRestaurantRequests } from './restaurant-requests.ts'
import { createReviewMedia } from './review-media.ts'
import { createCorrections } from './corrections.ts'
import { createMenuContributions } from './menu-contributions.ts'
import { createOwnerRequests } from './owner-requests.ts'
import { createCategorySuggestions } from './category-suggestions.ts'
import { createAppeals } from './appeals.ts'
import { createAccountActions } from './account-actions.ts'
import { configuredSchoolMailer, createPrivateProfile, createSchoolVerification } from './school-verification.ts'
import { createWithdrawal } from './withdrawal.ts'
import { createSearchLimit } from './search-limit.ts'

const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, HOST = '127.0.0.1', PORT = '8787' } = process.env
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in the backend environment.')
}

const db = createSupabase(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
const reviews = process.env.HANIP_REVIEWS_ENABLED === 'true' ? createReviews(db) : undefined
const management = process.env.HANIP_MANAGEMENT_ENABLED === 'true' ? createManagement(db) : undefined
const hours = management && createHoursManagement(db)
const moderation = reviews && process.env.HANIP_MODERATION_ENABLED === 'true' ? createModeration(db) : undefined
const appeals = moderation && createAppeals(db)
const accountActions = moderation && createAccountActions(db)
const roleLookup = management ?? (moderation ? createManagement(db) : undefined)
const catalog = createCatalog(db, reviews, management)
const configuredSearchLimit = Number(process.env.HANIP_SEARCH_REQUESTS_PER_MINUTE)
const limitSearch = createSearchLimit(Number.isSafeInteger(configuredSearchLimit) && configuredSearchLimit > 0 ? configuredSearchLimit : 300)
const restaurantRequests = reviews && createRestaurantRequests(db)
const corrections = reviews && createCorrections(db)
const menuContributions = reviews && createMenuContributions(db)
const ownerRequests = management && createOwnerRequests(db)
const categorySuggestions = management && createCategorySuggestions(db)
const serverKey = process.env.SUPABASE_SECRET_KEY
const trustedDb = serverKey ? createSupabase(SUPABASE_URL, serverKey, serverKey) : undefined
const withdrawal = reviews && trustedDb ? createWithdrawal(db, trustedDb) : undefined
const reviewMedia = reviews && process.env.HANIP_REVIEW_MEDIA_ENABLED === 'true' && trustedDb
  ? createReviewMedia(db, trustedDb) : undefined
const privateProfile = reviews && createPrivateProfile(db)
const schoolEmailSecret = process.env.HANIP_SCHOOL_CODE_SECRET
const sendSchoolCode = configuredSchoolMailer(process.env)
const schoolVerification = reviews && trustedDb && schoolEmailSecret && schoolEmailSecret.length >= 32 && sendSchoolCode
  ? createSchoolVerification(db, trustedDb, schoolEmailSecret, sendSchoolCode) : undefined
if (reviews && trustedDb) {
  const clean = async () => {
    try {
      await trustedDb.rpc('hanip_cleanup_expired_reviews', {})
    } catch {
      console.error('Expired review cleanup will retry on the next run.')
    }
    try {
      await reviewMedia?.cleanup()
    } catch {
      console.error('Review media cleanup will retry on the next run.')
    }
    try {
      await withdrawal?.retryPending()
    } catch {
      console.error('Account withdrawals will retry on the next run.')
    }
  }
  let cleaning = false
  const runCleanup = () => {
    if (cleaning) return
    cleaning = true
    void clean().finally(() => { cleaning = false })
  }
  runCleanup()
  setInterval(runCleanup, 15 * 60_000).unref()
}

function send(response: ServerResponse, status: number, payload: object) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(payload))
}

const server = createServer(async (request, response) => {
  const requestId = randomUUID()
  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const [, api, version, resource, id, child, extra, date, overflow] = url.pathname.split('/')
    const method = request.method
    const overrideRoute = Boolean(hours && resource === 'manage' && id === 'restaurants' && child && extra === 'overrides' && date)
    const revisionsRoute = Boolean(reviews && method === 'GET' && resource === 'me' && id === 'reviews' && child && extra === 'revisions')
    const mergeRoute = Boolean(management && method === 'POST' && resource === 'admin'
      && (id === 'menus' || id === 'restaurants') && child && extra === 'merge')
    if (api !== 'api' || version !== 'v1' || overflow !== undefined || (date !== undefined && !overrideRoute)
      || (extra !== undefined && !(management && (resource === 'owner' || resource === 'manage'
        || (resource === 'admin' && id === 'categories'))) && !(moderation && resource === 'admin')
        && !(restaurantRequests && resource === 'admin' && id === 'restaurant-requests')
        && !(ownerRequests && resource === 'admin' && id === 'owner-requests')
        && !(categorySuggestions && resource === 'admin' && id === 'category-suggestions')
        && !(menuContributions && resource === 'admin' && id === 'menu-contributions') && !revisionsRoute && !mergeRoute)) {
      throw new ApiError(404, 'NOT_FOUND', '요청하신 경로를 찾을 수 없어요.')
    }
    if (management && method === 'GET' && id && !extra && (resource === 'menus' || resource === 'restaurants')
      && (!child || child === 'reviews' || (resource === 'restaurants' && (child === 'menus' || child === 'archived-menus')))) {
      const target = await db.rpc<string | null>('hanip_catalog_redirect', {
        p_type: resource === 'menus' ? 'menu' : 'restaurant', p_source: readId(id),
      })
      if (target) return void response.writeHead(308, {
        location: `/api/v1/${resource}/${readId(target)}${child ? `/${child}` : ''}${url.search}`, 'cache-control': 'no-store',
      }).end()
    }
    if (restaurantRequests) {
      if (management && resource === 'manage' && id === 'restaurants' && child && !extra && method === 'PATCH') {
        const token = accessToken(request)
        const result = await restaurantRequests.save(readId(child), await readJson(request), token, false)
        catalog.invalidate()
        return send(response, 200, { data: result })
      }
      if (management && resource === 'admin' && id === 'restaurants' && !extra) {
        const token = accessToken(request)
        if (method === 'GET' && !child) {
          if (!(await management.access(token)).is_server_admin) throw new ApiError(403, 'ADMIN_REQUIRED', '서비스 관리자 권한이 필요해요.')
          return send(response, 200, { data: await catalog.managedRestaurants([], true) })
        }
        if ((method === 'POST' && !child) || (method === 'PATCH' && child)) {
          const result = await restaurantRequests.save(child ? readId(child) : null, await readJson(request), token)
          catalog.invalidate()
          return send(response, child ? 200 : 201, { data: result })
        }
      }
      if (resource === 'restaurant-requests' && method === 'POST' && !id) {
        const token = accessToken(request)
        return send(response, 201, { data: await restaurantRequests.submit(await readJson(request), token) })
      }
      if (resource === 'me' && id === 'restaurant-requests' && !child && method === 'GET') {
        return send(response, 200, await restaurantRequests.list(false, url.searchParams, accessToken(request)))
      }
      if (resource === 'admin' && id === 'restaurant-requests') {
        const token = accessToken(request)
        if (method === 'GET' && !child) return send(response, 200, await restaurantRequests.list(true, url.searchParams, token))
        if (method === 'POST' && child && (extra === 'approve' || extra === 'reject')) {
          const data = await restaurantRequests.decide(readId(child), extra === 'approve', await readJson(request), token)
          catalog.invalidate()
          return send(response, 200, { data })
        }
      }
    }
    if (ownerRequests) {
      if (resource === 'owner-requests' && !id && method === 'POST') {
        const token = accessToken(request)
        return send(response, 201, { data: await ownerRequests.submit(await readJson(request), token) })
      }
      if (id === 'owner-requests' && !child && method === 'GET' && (resource === 'me' || resource === 'admin')) {
        return send(response, 200, await ownerRequests.list(resource === 'admin', url.searchParams, accessToken(request)))
      }
      if (resource === 'admin' && id === 'owner-requests' && child && extra === 'decision' && method === 'POST') {
        const token = accessToken(request)
        return send(response, 200, { data: await ownerRequests.decide(readId(child), await readJson(request), token) })
      }
    }
    if (categorySuggestions) {
      if (resource === 'category-suggestions' && !id && method === 'POST') {
        const token = accessToken(request)
        return send(response, 201, { data: await categorySuggestions.submit(await readJson(request), token) })
      }
      if (id === 'category-suggestions' && !child && method === 'GET' && (resource === 'me' || resource === 'admin')) {
        return send(response, 200, await categorySuggestions.list(resource === 'admin', url.searchParams, accessToken(request)))
      }
      if (resource === 'admin' && id === 'category-suggestions' && child && extra === 'resolve' && method === 'POST') {
        const token = accessToken(request)
        const data = await categorySuggestions.resolve(readId(child), await readJson(request), token)
        catalog.invalidate()
        return send(response, 200, { data })
      }
    }
    if (resource === 'me' && !id && (method === 'GET' || (method === 'PATCH' && reviews))) {
      const token = accessToken(request)
      const [member, access] = await Promise.all([
        reviews ? (method === 'PATCH' ? reviews.changeNickname(await readJson(request), token) : reviews.me(token)) : existingAccount(db, token),
        roleLookup?.access(token),
      ])
      return send(response, 200, { data: { ...member, ...access } })
    }
    if (reviews) {
      if (resource === 'me' && id === 'withdraw' && !child && method === 'POST') {
        const token = accessToken(request)
        if (!withdrawal) throw new ApiError(503, 'WITHDRAWAL_UNAVAILABLE', '탈퇴 처리를 잠시 사용할 수 없어요.')
        const result = await withdrawal.withdraw(await readJson(request), token)
        if (result === 'pending') return send(response, 202, { data: { status: result } })
        return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
      }
      if (privateProfile && resource === 'me' && id === 'private' && !child && (method === 'GET' || method === 'PATCH')) {
        const token = accessToken(request)
        const data = method === 'GET' ? await privateProfile.get(token) : await privateProfile.change(await readJson(request), token)
        return send(response, 200, { data })
      }
      if (resource === 'school-verification' && !child) {
        const token = accessToken(request)
        if (method === 'GET' && !id) return send(response, 200, { data: { available: Boolean(schoolVerification) } })
        if (method === 'POST' && (id === 'send' || id === 'confirm')) {
          if (!schoolVerification) throw new ApiError(503, 'SCHOOL_EMAIL_UNAVAILABLE', '학교 이메일 코드 발송이 아직 연결되지 않았어요.')
          const input = await readJson(request)
          const data = id === 'send' ? await schoolVerification.issue(input, token) : await schoolVerification.confirm(input, token)
          return send(response, id === 'send' ? 201 : 200, { data })
        }
      }
      if (reviewMedia && (resource === 'review-media' || resource === 'correction-evidence') && method === 'POST' && !id) {
        return send(response, 201, { data: await reviewMedia.upload(request, accessToken(request), resource === 'correction-evidence' ? 'evidence' : 'review') })
      }
      if (reviewMedia && resource === 'catalog-media' && method === 'POST' && id && !child) {
        return send(response, 201, { data: await reviewMedia.upload(request, accessToken(request), {
          restaurantId: readId(id), memberSubmission: url.searchParams.get('type') === 'contribution',
        }) })
      }
      if (resource === 'me' && id === 'drafts') {
        const token = accessToken(request)
        if (method === 'GET' && !child) return send(response, 200, await reviews.drafts(url.searchParams, token))
        if ((method === 'POST' && !child) || (method === 'PATCH' && child)) {
          const draft = await reviews.saveDraft(await readJson(request), child ? readId(child) : null, token)
          return send(response, child ? 200 : 201, { data: draft })
        }
        if (method === 'DELETE' && child) {
          await reviews.deleteDraft(readId(child), token)
          return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        }
      }
      if (method === 'GET' && resource === 'me') {
        const token = accessToken(request)
        if (id === 'reviews' && !child) return send(response, 200, await reviews.list(null, url.searchParams, token))
        if (revisionsRoute && child) return send(response, 200, await reviews.revisions(readId(child), url.searchParams, token))
        if (id === 'reviews' && child) return send(response, 200, { data: await reviews.get(readId(child), token) })
      }
      if (method === 'GET' && resource === 'menus' && id && child === 'reviews') {
        return send(response, 200, await reviews.list(readId(id), url.searchParams, accessToken(request, false)))
      }
      if (method === 'GET' && resource === 'restaurants' && id && child === 'reviews') {
        return send(response, 200, await reviews.listRestaurant(readId(id), url.searchParams, accessToken(request, false)))
      }
      if (resource === 'reviews') {
        const token = accessToken(request)
        if ((method === 'POST' && !id) || (method === 'PATCH' && id && !child)) {
          const body = await readJson(request)
          const reviewId = id ? readId(id) : null
          const data = body.review_type === 'restaurant' ? await reviews.saveRestaurant(body, reviewId, token)
            : await reviews.save(body, reviewId, token)
          return send(response, method === 'POST' ? 201 : 200, { data })
        }
        if (method === 'DELETE' && id && !child) {
          await reviews.setDeleted(readId(id), true, token)
          response.writeHead(204, { 'cache-control': 'no-store' }).end()
          return
        }
        if (method === 'POST' && id && child === 'restore') {
          return send(response, 200, { data: await reviews.setDeleted(readId(id), false, token) })
        }
      }
    }
    if (corrections) {
      if (resource === 'corrections' && !id && method === 'POST') {
        return send(response, 201, { data: await corrections.submit(await readJson(request), accessToken(request)) })
      }
      if (id === 'corrections' && !child && method === 'GET' && (resource === 'me' || resource === 'admin')) {
        return send(response, 200, await corrections.list(resource === 'me' ? 'mine' : 'admin', null, url.searchParams, accessToken(request)))
      }
    }
    if (menuContributions) {
      if (resource === 'menu-contributions' && method === 'POST' && !id) {
        const data = await menuContributions.submit(await readJson(request), accessToken(request))
        catalog.invalidate()
        return send(response, 201, { data })
      }
      if (resource === 'admin' && id === 'menu-contributions') {
        const token = accessToken(request)
        if (method === 'GET' && !child) return send(response, 200, await menuContributions.list(url.searchParams, token))
        if (method === 'POST' && child && extra === 'decision') {
          await menuContributions.decide(readId(child), await readJson(request), token)
          catalog.invalidate()
          return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        }
      }
    }
    if (management && resource === 'admin' && id === 'merges' && child === 'preview' && !extra && method === 'POST') {
      const token = accessToken(request)
      const { type, source_id, target_id } = await readJson(request)
      if (type !== 'menu' && type !== 'restaurant') throw new ApiError(422, 'INVALID_INPUT', '병합 대상을 선택해 주세요.')
      const data = await db.rpc('hanip_merge_preview', {
        p_type: type, p_source: readId(String(source_id ?? '')), p_target: readId(String(target_id ?? '')),
      }, token)
      return send(response, 200, { data })
    }
    if (mergeRoute && child) {
      const token = accessToken(request)
      const { target_id, reason, preview } = await readJson(request)
      if (typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500
        || typeof preview !== 'object' || !preview || Array.isArray(preview)) {
        throw new ApiError(422, 'INVALID_INPUT', '최신 미리보기와 병합 사유를 확인해 주세요.')
      }
      const data = await db.rpc('hanip_merge_catalog', {
        p_type: id === 'menus' ? 'menu' : 'restaurant', p_source: readId(child),
        p_target: readId(String(target_id ?? '')), p_reason: reason.trim(), p_preview: preview,
      }, token)
      catalog.invalidate()
      return send(response, 200, { data })
    }
    if (management && resource === 'owner' && id === 'restaurants' && method === 'GET') {
      const token = accessToken(request)
      if (!child) {
        const access = await management.access(token)
        return send(response, 200, { data: await catalog.managedRestaurants(access.managed_restaurant_ids, access.is_server_admin) })
      }
      if (extra === 'menus') {
        const restaurantId = readId(child)
        await management.requireRestaurant(restaurantId, token)
        return send(response, 200, { data: await catalog.managedMenus(restaurantId, token) })
      }
    }
    if (management && resource === 'manage' && child && extra !== undefined) {
      const token = accessToken(request)
      if (id === 'restaurants' && extra === 'stats' && method === 'GET') {
        return send(response, 200, { data: await management.insights(readId(child), url.searchParams, token) })
      }
      if (id === 'restaurants' && extra === 'tags' && method === 'PUT') {
        await management.replaceTags(readId(child), await readJson(request), token)
        catalog.invalidate()
        return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
      }
      if (corrections && id === 'restaurants' && extra === 'corrections' && method === 'GET') {
        return send(response, 200, await corrections.list('owner', readId(child), url.searchParams, token))
      }
      if (corrections && id === 'corrections' && extra === 'resolve' && method === 'POST') {
        const data = await corrections.resolve(readId(child), await readJson(request), token)
        catalog.invalidate()
        return send(response, 200, { data })
      }
      if (id === 'restaurants' && extra === 'status' && method === 'PUT') {
        const restaurantId = readId(child)
        await management.setClosed(restaurantId, await readJson(request), token)
        catalog.invalidate()
        return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
      }
      if (id === 'restaurants' && extra === 'managers') {
        const restaurantId = readId(child)
        if (method === 'GET') return send(response, 200, { data: await management.managers(restaurantId, token) })
        if (method === 'POST' || method === 'DELETE') {
          await management.changeManager(restaurantId, method === 'POST', await readJson(request), token)
          return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        }
      }
      if (reviews && id === 'restaurants' && extra === 'reviews' && method === 'GET') {
        return send(response, 200, await reviews.listRestaurant(readId(child), url.searchParams, token, true))
      }
      if (reviews && id === 'reviews' && extra === 'reply' && (method === 'POST' || method === 'PATCH' || method === 'DELETE')) {
        const data = await management.reply(readId(child), method === 'POST' ? 'create' : method === 'PATCH' ? 'update' : 'remove',
          method === 'DELETE' ? null : (await readJson(request)).body, token)
        if (method === 'DELETE') return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        return send(response, method === 'POST' ? 201 : 200, { data })
      }
      if (hours && id === 'restaurants' && extra === 'hours') {
        const restaurantId = readId(child)
        await management.requireRestaurant(restaurantId, token)
        if (method === 'PUT') {
          await hours.replace(restaurantId, await readJson(request), token)
          catalog.invalidate()
        }
        if (method === 'GET' || method === 'PUT') {
          const { restaurant } = await catalog.restaurant(restaurantId)
          return send(response, 200, { data: { slots: restaurant.hours, overrides: restaurant.overrides,
            verified_at: restaurant.hoursVerifiedAt } })
        }
      }
      if (hours && overrideRoute && date && (method === 'PUT' || method === 'DELETE')) {
        const restaurantId = readId(child)
        await management.requireRestaurant(restaurantId, token)
        await hours.override(restaurantId, date, method === 'PUT'
          ? await readJson(request)
          : { remove: true, expected_verified_at: url.searchParams.get('expected_verified_at') }, token)
        catalog.invalidate()
        if (method === 'DELETE') return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        const { restaurant } = await catalog.restaurant(restaurantId)
        return send(response, 200, { data: { overrides: restaurant.overrides, verified_at: restaurant.hoursVerifiedAt } })
      }
      if (method === 'POST' && id === 'restaurants' && extra === 'menus') {
        const result = await management.save(readId(child), null, await readJson(request), token)
        catalog.invalidate()
        return send(response, 201, { data: result })
      }
      if (method === 'GET' && id === 'menus' && extra === 'price-history') {
        return send(response, 200, { data: await management.history(readId(child), token) })
      }
    }
    if (management && resource === 'manage' && method === 'PATCH' && id === 'menus' && child && extra === undefined) {
      const result = await management.save(null, readId(child), await readJson(request), accessToken(request))
      catalog.invalidate()
      return send(response, 200, { data: result })
    }
    if (management && hours && resource === 'admin' && id === 'service-seasons' && !child && (method === 'GET' || method === 'PUT')) {
      const token = accessToken(request)
      if (!(await management.access(token)).is_server_admin) throw new ApiError(403, 'FORBIDDEN', '서비스 관리자만 변경할 수 있어요.')
      if (method === 'PUT') {
        await hours.replaceSeasons(await readJson(request), token)
        catalog.invalidate()
      }
      return send(response, 200, { data: await catalog.seasons() })
    }
    if (management && resource === 'admin' && id === 'categories' && (child === 'menu_types' || child === 'locations' || child === 'foods' || child === 'tags')) {
      const token = accessToken(request)
      if (!(await management.access(token)).is_server_admin) throw new ApiError(403, 'FORBIDDEN', '서비스 관리자만 변경할 수 있어요.')
      if (method === 'GET' && !extra) return send(response, 200, { data: (await catalog.categories())[child] })
      if ((method === 'POST' && !extra) || ((method === 'PATCH' || method === 'DELETE') && extra)) {
        const data = await management.changeCategory(child, extra ? readId(extra) : null,
          method === 'DELETE' ? null : (await readJson(request)).name, method === 'DELETE', token)
        catalog.invalidate()
        if (method === 'DELETE') return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        return send(response, method === 'POST' ? 201 : 200, { data })
      }
    }
    if (moderation) {
      if (resource === 'admin' && id === 'stats' && !child && method === 'GET') {
        return send(response, 200, { data: await moderation.stats(url.searchParams, accessToken(request)) })
      }
      if (accountActions && id === 'account-actions' && !child && method === 'GET' && (resource === 'admin' || resource === 'me')) {
        return send(response, 200, await accountActions.list(resource === 'admin', url.searchParams, accessToken(request)))
      }
      if (accountActions && resource === 'admin' && id === 'users') {
        if (method === 'GET' && !child) return send(response, 200, await accountActions.users(url.searchParams, accessToken(request)))
        if (child && extra === 'private' && (method === 'GET' || method === 'POST')) {
          const token = accessToken(request)
          const input = method === 'POST' ? await readJson(request) : Object.fromEntries(url.searchParams)
          return send(response, 200, { data: await accountActions.memberPrivate(child, input, token) })
        }
      }
      if (accountActions && resource === 'admin' && id === 'audit' && !child && method === 'GET') {
        return send(response, 200, await accountActions.audit(url.searchParams, accessToken(request)))
      }
      if (accountActions && resource === 'admin' && id === 'account-actions' && method === 'POST') {
        const token = accessToken(request)
        if (!child) return send(response, 201, { data: await accountActions.change(await readJson(request), token) })
        if (extra === 'approve') return send(response, 200, { data: await accountActions.approve(readId(child), token) })
      }
      if (appeals && (resource === 'appeals' || resource === 'account-appeals') && !id && method === 'POST') {
        const token = accessToken(request)
        return send(response, 201, { data: await appeals.submit(await readJson(request), token, resource === 'account-appeals') })
      }
      if (appeals && (id === 'appeals' || id === 'account-appeals') && (resource === 'me' || resource === 'admin')) {
        const account = id === 'account-appeals'
        if (!child && method === 'GET') return send(response, 200, await appeals.list(resource === 'admin', url.searchParams, accessToken(request), account))
        if (resource === 'admin' && child && extra === 'resolve' && method === 'POST') {
          const token = accessToken(request)
          return send(response, 200, { data: await appeals.resolve(readId(child), await readJson(request), token, account) })
        }
      }
      if (resource === 'admin' && id === 'rating-holds' && !child && method === 'GET') {
        return send(response, 200, await moderation.ratingHolds(url.searchParams, accessToken(request)))
      }
      if (resource === 'admin' && id === 'reviews' && child && extra === 'rating-hold' && method === 'POST') {
        const token = accessToken(request)
        const data = await moderation.setRatingHold(readId(child), await readJson(request), token)
        return send(response, 200, { data })
      }
      if (method === 'POST' && resource === 'reports' && !id) {
        const token = accessToken(request)
        return send(response, 201, { data: await moderation.report(await readJson(request), token) })
      }
      if (method === 'GET' && resource === 'me' && id === 'reports' && !child) {
        const list = url.searchParams.get('target') === 'reply' ? moderation.myReplyReports : moderation.mine
        return send(response, 200, await list(url.searchParams, accessToken(request)))
      }
      if (resource === 'admin' && id === 'reply-reports') {
        const token = accessToken(request)
        if (method === 'GET' && !child) return send(response, 200, await moderation.queue('reply', url.searchParams, token))
        if (method === 'POST' && child && extra === 'start') {
          await moderation.start('reply', readId(child), token)
          return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        }
        if (method === 'POST' && child && extra === 'resolve') {
          return send(response, 200, { data: await moderation.resolve('reply', readId(child), await readJson(request), token) })
        }
        if (method === 'POST' && child && extra === 'decision') {
          await moderation.decide(readId(child), await readJson(request), token, true)
          return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        }
      }
      if (resource === 'admin' && id === 'reports') {
        const token = accessToken(request)
        if (method === 'GET' && !child) {
          const target = url.searchParams.get('target_type') ?? 'review'
          if (target !== 'review' && target !== 'reply') throw new ApiError(422, 'INVALID_INPUT', '신고 대상을 확인해 주세요.')
          return send(response, 200, await moderation.queue(target, url.searchParams, token))
        }
        if (method === 'GET' && child && !extra) {
          return send(response, 200, { data: await moderation.detail(readId(child), token) })
        }
        if (method === 'GET' && child && extra === 'revisions' && reviews) {
          return send(response, 200, await reviews.revisions(readId(child), url.searchParams, token, true))
        }
        if (method === 'POST' && child && extra === 'decision') {
          return send(response, 200, { data: await moderation.decide(readId(child), await readJson(request), token) })
        }
        if (method === 'POST' && child && extra === 'start') {
          await moderation.start('review', readId(child), token)
          return void response.writeHead(204, { 'cache-control': 'no-store' }).end()
        }
        if (method === 'POST' && child && extra === 'resolve') {
          return send(response, 200, { data: await moderation.resolve('review', readId(child), await readJson(request), token) })
        }
      }
    }
    if (method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '지원하지 않는 요청 방식이에요.')
    if (!id && (resource === 'menus' || resource === 'restaurants') && url.searchParams.get('q')?.trim()) {
      limitSearch(request.socket.remoteAddress ?? 'unknown')
    }
    if (resource === 'health' && !id) return send(response, 200, { data: { status: 'ok' } })
    if (resource === 'categories' && !id) return send(response, 200, { data: await catalog.categories() })
    if (resource === 'home-stats' && !id) return send(response, 200, { data: await catalog.homeStats() })
    if (resource === 'menus' && !id) return send(response, 200, await catalog.listMenus(url.searchParams))
    if (resource === 'menu-types' && id && child === 'compare') {
      return send(response, 200, await catalog.listMenus(url.searchParams, undefined, readId(id)))
    }
    if (resource === 'menus' && id && !child) return send(response, 200, { data: await catalog.menu(readId(id)) })
    if (resource === 'restaurants' && !id) return send(response, 200, await catalog.listRestaurants(url.searchParams))
    if (resource === 'restaurants' && id && !child) return send(response, 200, { data: await catalog.restaurant(readId(id)) })
    if (resource === 'restaurants' && id && child === 'menus') {
      return send(response, 200, await catalog.listMenus(url.searchParams, readId(id)))
    }
    if (resource === 'restaurants' && id && child === 'archived-menus') {
      return send(response, 200, await catalog.archivedMenus(readId(id), url.searchParams))
    }
    throw new ApiError(404, 'NOT_FOUND', '요청하신 경로를 찾을 수 없어요.')
  } catch (error) {
    if (error instanceof ApiError) {
      return send(response, error.status, { error: { code: error.code, message: error.message, request_id: requestId } })
    }
    console.error('Hanip request failed', requestId, error instanceof Error ? error.name : 'UnknownError')
    return send(response, 500, { error: { code: 'INTERNAL_ERROR', message: '요청을 처리하지 못했어요.', request_id: requestId } })
  }
})

server.listen(Number(PORT), HOST, () => console.log(`Hanip API listening at http://${HOST}:${PORT}/api/v1`))
