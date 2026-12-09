export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const PAGE_SIZE = 100

export function createSupabase(projectUrl: string, publishableKey: string) {
  const project = new URL(projectUrl)
  if ((project.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(project.hostname))
    || project.pathname !== '/' || project.username || project.password || project.search || project.hash) {
    throw new Error('SUPABASE_URL must be the Supabase project origin.')
  }

  async function request<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
    const headers = new Headers(options.headers)
    headers.set('apikey', publishableKey)
    if (options.body) headers.set('content-type', 'application/json')
    if (token) headers.set('authorization', `Bearer ${token}`)
    const response = await fetch(new URL(path, project), { ...options, headers, signal: AbortSignal.timeout(8_000) })
      .catch(() => { throw new ApiError(502, 'SUPABASE_UNAVAILABLE', 'Supabase에 연결하지 못했어요.') })
    if (!response.ok) {
      throw new ApiError(502, 'SUPABASE_REQUEST_FAILED', 'Supabase에서 데이터를 불러오지 못했어요.')
    }
    return response.status === 204 ? undefined as T : await response.json() as T
  }

  const table = <T>(name: string, query: Record<string, string>, token?: string) =>
    request<T[]>(`/rest/v1/${name}?${new URLSearchParams(query)}`, {}, token)

  async function all<T>(name: string, query: Record<string, string>, token?: string): Promise<T[]> {
    const rows: T[] = []
    for (let offset = 0; ; ) {
      const page = await table<T>(name, { ...query, limit: String(PAGE_SIZE), offset: String(offset) }, token)
      rows.push(...page)
      if (page.length < PAGE_SIZE) return rows
      offset += page.length
    }
  }

  const rpc = <T>(name: string, args: object, token?: string) =>
    request<T>(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) }, token)

  async function signedImages(ids: string[]): Promise<Map<string, string>> {
    const images = new Map<string, string>()
    for (let start = 0; start < ids.length; start += PAGE_SIZE) {
      const batch = ids.slice(start, start + PAGE_SIZE)
      const assets = await table<{ id: string; object_path: string }>('media_assets', {
        id: `in.(${batch.join(',')})`, select: 'id,object_path', media_kind: 'eq.MENU',
      })
      if (!assets.length) continue
      const signed = await request<Array<{ path: string; signedURL?: string }>>('/storage/v1/object/sign/yum-review-media', {
        method: 'POST',
        body: JSON.stringify({ paths: assets.map((asset) => asset.object_path), expiresIn: 3600 }),
      }).catch(() => [])
      const assetsByPath = new Map(assets.map((asset) => [asset.object_path, asset.id]))
      for (const item of signed) {
        const id = assetsByPath.get(item.path)
        if (id && item.signedURL?.startsWith('/object/sign/yum-review-media/')) {
          images.set(id, new URL(`/storage/v1${item.signedURL}`, project).href)
        }
      }
    }
    return images
  }

  return { all, table, rpc, request, signedImages }
}

export type Supabase = ReturnType<typeof createSupabase>
