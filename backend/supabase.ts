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
export const reviewPhotoBucket = 'hanip-reviewed-photos'
export const validUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const reviewErrors: Record<string, [number, string]> = {
  AUTH_REQUIRED: [401, '로그인해 주세요.'],
  PASSWORD_CHANGE_REQUIRED: [403, '기존 계정의 비밀번호를 변경한 뒤 다시 시도해 주세요.'],
  SCHOOL_VERIFICATION_REQUIRED: [403, '학교 이메일 인증이 필요해요.'],
  INVALID_INPUT: [422, '입력값을 확인해 주세요.'],
  NOT_FOUND: [404, '요청하신 정보를 찾을 수 없어요.'],
  FORBIDDEN: [403, '이 가게를 관리할 권한이 없어요.'],
  TARGET_NOT_REVIEWABLE: [409, '현재 이 대상에 리뷰를 남길 수 없어요.'],
  STALE_WRITE: [409, '다른 변경이 먼저 저장됐어요. 페이지를 새로고침해 주세요.'],
  DRAFT_EXISTS: [409, '이 메뉴에 임시 저장한 리뷰가 있어요. 새로고침한 뒤 이어서 작성해 주세요.'],
  CATEGORY_IN_USE: [409, '가게, 메뉴 또는 등록 요청에서 사용 중인 분류예요.'],
  CATEGORY_ALREADY_EXISTS: [409, '이미 등록된 분류예요.'],
  CATEGORY_SUGGESTION_EXISTS: [409, '같은 이름으로 보낸 건의가 검토 중이에요.'],
  CATEGORY_SUGGESTION_RATE_LIMIT: [429, '분류 건의를 많이 보냈어요. 다음 날 다시 시도해 주세요.'],
  RESTAURANT_REQUEST_EXISTS: [409, '이 가게는 이미 등록 검토 중이에요.'],
  RESTAURANT_ALREADY_LISTED: [409, '이미 같은 이름으로 등록된 가게가 있어요.'],
  OVERLAPPING_HOURS: [422, '서로 겹치는 영업시간을 확인해 주세요.'],
  RESTORE_EXPIRED: [409, '리뷰 복구 기간이 지났어요.'],
  RESTORE_BLOCKED: [409, '운영팀에서 삭제한 리뷰는 복구할 수 없어요.'],
  REPORT_OWN_REVIEW: [403, '내 리뷰는 신고할 수 없어요.'],
  REPORT_OWN_REPLY: [403, '내 답글은 신고할 수 없어요.'],
  REPLY_UNDER_MODERATION: [409, '운영팀에서 조치한 답글은 수정할 수 없어요.'],
  MEDIA_RIGHTS_REQUIRED: [422, '사진을 올릴 권한이 있는지 확인해 주세요.'],
  MEDIA_RATE_LIMIT: [429, '업로드가 많아요. 잠시 뒤 다시 시도해 주세요.'],
  MEDIA_NOT_READY: [409, '사진 업로드가 완료되지 않았어요.'],
  MEDIA_NOT_ATTACHABLE: [403, '리뷰에 첨부할 수 없는 사진이에요.'],
  INVALID_REVIEW_PHOTOS: [422, '사진을 중복 없이 5장까지 첨부해 주세요.'],
  EVIDENCE_REQUIRED: [422, '근거 사진을 중복 없이 1장 이상 첨부해 주세요.'],
  NO_CORRECTION_CHANGE: [409, '현재 등록된 내용과 같아요.'],
  CORRECTION_RATE_LIMIT: [429, '제보가 많아요. 잠시 뒤 다시 시도해 주세요.'],
  DUPLICATE_CORRECTION: [409, '이미 같은 내용으로 검토 중인 제보가 있어요.'],
  CORRECTION_ALREADY_DECIDED: [409, '이미 처리된 제보예요.'],
  CORRECTION_ADMIN_REVIEW: [409, '운영팀에서 검토할 제보예요.'],
  MENU_ALREADY_LISTED: [409, '같은 이름으로 등록된 메뉴가 있어요. 기존 메뉴를 확인해 주세요.'],
  MENU_CONTRIBUTION_RATE_LIMIT: [429, '메뉴를 많이 추가했어요. 다음 날 다시 시도해 주세요.'],
  CONTRIBUTION_ALREADY_DECIDED: [409, '이미 처리한 메뉴예요.'],
  DUPLICATE_REPORT: [409, '이미 신고한 내용이에요.'],
  DUPLICATE_REPLY: [409, '이미 답글이 등록됐어요. 기존 답글을 수정해 주세요.'],
  ADMIN_REQUIRED: [403, '서비스 관리자 권한이 필요해요.'],
  ACCOUNT_NOT_FOUND: [404, '일치하는 계정을 찾을 수 없어요.'],
  OWNER_PHONE_VERIFICATION_REQUIRED: [422, '가게 대표 전화로 사장임을 확인해 주세요.'],
  ALREADY_RESTAURANT_OWNER: [409, '이미 이 가게의 사장 계정으로 연결되어 있어요.'],
  OWNER_REQUEST_EXISTS: [409, '이 가게의 사장 연결 신청이 이미 검토 중이에요.'],
  OWNER_REQUEST_RATE_LIMIT: [429, '연결 신청을 많이 보냈어요. 다음 날 다시 시도해 주세요.'],
  RESTAURANT_CLOSED: [409, '폐업 가게는 아직 사장 계정을 연결할 수 없어요.'],
  ALREADY_PROCESSED: [409, '이미 처리된 신고예요.'],
  REVIEW_UNDER_MODERATION: [409, '검토 중이거나 숨김 처리된 리뷰는 수정할 수 없어요.'],
  APPEAL_FORBIDDEN: [403, '이 조치와 관련된 회원만 이의제기를 할 수 있어요.'],
  APPEAL_NOT_AVAILABLE: [409, '현재 이 리뷰의 조치에 이의제기를 할 수 없어요.'],
  APPEAL_EXISTS: [409, '이미 이 조치에 대한 이의제기를 보냈어요.'],
  APPEAL_RATE_LIMIT: [429, '이의제기를 많이 보냈어요. 다음 날 다시 시도해 주세요.'],
  APPEAL_ACTION_CHANGED: [409, '이후에 다른 조치가 이루어졌어요. 최신 처리 내역을 확인해 주세요.'],
  ACCOUNT_SUSPENDED: [403, '운영팀의 결정으로 작성 권한이 정지됐어요.'],
  ACCOUNT_WITHDRAWN: [409, '이미 탈퇴한 계정이에요.'],
  CATALOG_ALREADY_MERGED: [409, '이미 병합된 항목이에요. 연결된 메뉴나 가게를 확인해 주세요.'],
  CATALOG_MERGE_BLOCKED: [409, '병합할 수 없는 항목이 있어요. 미리보기를 다시 확인해 주세요.'],
  SCHOOL_DOMAIN_NOT_ALLOWED: [422, '단국대학교에서 발급한 이메일 주소를 입력해 주세요.'],
  SCHOOL_CODE_RATE_LIMIT: [429, '인증을 여러 번 요청했어요. 잠시 뒤에 다시 시도해 주세요.'],
  REPORT_RATE_LIMIT: [429, '신고를 여러 번 접수했어요. 잠시 뒤 다시 시도해 주세요.'],
  ACCOUNT_ACTION_SELF: [403, '자신의 계정 정지를 요청하거나 승인할 수 없어요.'],
  ACCOUNT_ACTION_UNCHANGED: [409, '현재 계정에 이미 적용된 상태예요.'],
  ACCOUNT_ACTION_EXISTS: [409, '이 계정의 정지 요청이 이미 승인 대기 중이에요.'],
  ACCOUNT_ACTION_ALREADY_APPROVED: [409, '이미 승인한 정지 요청이에요.'],
  LAST_ACTIVE_ADMIN: [409, '마지막 유효 관리자의 권한은 회수할 수 없어요.'],
}

export function createSupabase(projectUrl: string, apiKey: string, defaultToken?: string) {
  const project = new URL(projectUrl)
  if ((project.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(project.hostname))
    || project.pathname !== '/' || project.username || project.password || project.search || project.hash) {
    throw new Error('SUPABASE_URL must be the Supabase project origin.')
  }

  async function request<T>(path: string, options: RequestInit = {}, token = defaultToken): Promise<T> {
    const headers = new Headers(options.headers)
    headers.set('apikey', apiKey)
    if (options.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
    if (token) headers.set('authorization', `Bearer ${token}`)
    const response = await fetch(new URL(path, project), { ...options, headers, signal: AbortSignal.timeout(8_000) })
      .catch(() => { throw new ApiError(502, 'SUPABASE_UNAVAILABLE', 'Supabase에 연결하지 못했어요.') })
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { code?: string; message?: string } | null
      const message = error?.message
      const known = message && Object.hasOwn(reviewErrors, message) ? reviewErrors[message] : null
      if (known && message) throw new ApiError(known[0], message, known[1])
      if (token && (response.status === 401 || (path === '/auth/v1/user' && [400, 403].includes(response.status)))) {
        throw new ApiError(401, 'AUTH_REQUIRED', reviewErrors.AUTH_REQUIRED[1])
      }
      if (error?.code === '23505') throw new ApiError(409, 'ALREADY_EXISTS', '이미 등록된 항목이에요.')
      if (['23514', '23502', '22P02', '22007'].includes(error?.code ?? '')) {
        throw new ApiError(422, 'INVALID_INPUT', reviewErrors.INVALID_INPUT[1])
      }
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

  async function signReviewPhotos(ids: string[], token?: string) {
    const photoUrls = new Map<string, string>()
    for (let offset = 0; offset < ids.length; offset += PAGE_SIZE) {
      const paths = ids.slice(offset, offset + PAGE_SIZE).filter(validUuid).map((id) => `${id}.webp`)
      if (!paths.length) continue
      const result = await request<Array<{ path: string; signedURL?: string }>>(`/storage/v1/object/sign/${reviewPhotoBucket}`, {
        method: 'POST', body: JSON.stringify({ paths, expiresIn: 120 }),
      }, token)
      for (const { path, signedURL } of result) {
        if (signedURL?.startsWith(`/object/sign/${reviewPhotoBucket}/`)
          && paths.includes(path)) photoUrls.set(path.slice(0, -5), new URL(`/storage/v1${signedURL}`, project).href)
      }
    }
    return photoUrls
  }

  return { all, table, rpc, request, signedImages, signReviewPhotos }
}

export type Supabase = ReturnType<typeof createSupabase>
