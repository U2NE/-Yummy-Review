import { createServer, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createCatalog, readId } from './catalog.ts'
import { ApiError, createSupabase } from './supabase.ts'
import { accessToken, createReviews, readJson } from './reviews.ts'

const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, HOST = '127.0.0.1', PORT = '8787' } = process.env
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in the backend environment.')
}

const db = createSupabase(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
const reviews = process.env.HANIP_REVIEWS_ENABLED === 'true' ? createReviews(db) : undefined
const catalog = createCatalog(db, reviews)

function send(response: ServerResponse, status: number, payload: object) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(payload))
}

const server = createServer(async (request, response) => {
  const requestId = randomUUID()
  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const [, api, version, resource, id, child, extra] = url.pathname.split('/')
    const method = request.method
    if (api !== 'api' || version !== 'v1' || extra !== undefined) {
      throw new ApiError(404, 'NOT_FOUND', '요청하신 경로를 찾을 수 없어요.')
    }
    if (reviews) {
      if (method === 'GET' && resource === 'me') {
        const token = accessToken(request)
        if (!id) return send(response, 200, { data: await reviews.me(token) })
        if (id === 'reviews' && !child) return send(response, 200, await reviews.list(null, url.searchParams, token))
        if (id === 'reviews' && child) return send(response, 200, { data: await reviews.get(readId(child), token) })
      }
      if (method === 'GET' && resource === 'menus' && id && child === 'reviews') {
        return send(response, 200, await reviews.list(readId(id), url.searchParams, accessToken(request, false)))
      }
      if (resource === 'reviews') {
        const token = accessToken(request)
        if (method === 'POST' && !id) return send(response, 201, { data: await reviews.save(await readJson(request), null, token) })
        if (method === 'PATCH' && id && !child) {
          return send(response, 200, { data: await reviews.save(await readJson(request), readId(id), token) })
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
    if (method !== 'GET') throw new ApiError(405, 'METHOD_NOT_ALLOWED', '지원하지 않는 요청 방식이에요.')
    if (resource === 'health' && !id) return send(response, 200, { data: { status: 'ok' } })
    if (resource === 'categories' && !id) return send(response, 200, { data: await catalog.categories() })
    if (resource === 'home-stats' && !id) return send(response, 200, { data: await catalog.homeStats() })
    if (resource === 'menus' && !id) return send(response, 200, await catalog.listMenus(url.searchParams))
    if (resource === 'menus' && id && !child) return send(response, 200, { data: await catalog.menu(readId(id)) })
    if (resource === 'restaurants' && id && !child) return send(response, 200, { data: await catalog.restaurant(readId(id)) })
    if (resource === 'restaurants' && id && child === 'menus') {
      return send(response, 200, await catalog.listMenus(url.searchParams, readId(id)))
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
