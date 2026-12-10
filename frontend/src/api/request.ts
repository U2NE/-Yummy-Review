export class RequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function request<T>(base: string, path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${base.replace(/\/$/, '')}${path}`, options)
    .catch(() => { throw new Error('한입 API에 연결하지 못했어요.') })
  if (response.status === 204) return undefined as T
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) {
    throw new RequestError(response.status, payload?.error?.message ?? '한입 API에 연결하지 못했어요.')
  }
  return payload as T
}
