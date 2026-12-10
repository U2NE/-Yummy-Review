import type { IncomingMessage } from 'node:http'
import { ApiError, reviewPhotoBucket, validMediaId, type Supabase } from './supabase.ts'

const maxBytes = 10 * 1024 * 1024
const imageTypes = new Map([['image/jpeg', 'jpeg'], ['image/png', 'png'], ['image/webp', 'webp']])
type UploadPurpose = 'review' | 'evidence' | { restaurantId: number; memberSubmission: boolean }

async function readPhoto(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBytes) {
      request.resume()
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '사진은 한 장당 10MB까지 올릴 수 있어요.')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

export async function normalizeReviewPhoto(input: Buffer, format: string) {
  const { default: sharp } = await import('sharp')
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000, failOn: 'warning' })
    const meta = await image.metadata()
    if (meta.format !== format || (meta.pages ?? 1) > 1) throw new Error('Unsupported image')
    return await image.autoOrient().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer()
  } catch {
    throw new ApiError(422, 'INVALID_PHOTO', '열 수 있는 JPEG, PNG 또는 WebP 사진을 올려 주세요.')
  }
}

export function createReviewMedia(db: Supabase, serverDb: Supabase) {
  let uploads = 0

  async function deleteObjects(ids: string[]) {
    await serverDb.request(`/storage/v1/object/${reviewPhotoBucket}`, {
      method: 'DELETE', body: JSON.stringify({ prefixes: ids.map((id) => `${id}.webp`) }),
    })
  }

  async function cleanup() {
    const rows = await serverDb.rpc<{ id: string }[]>('hanip_claim_unused_review_media', {})
    const ids = rows.map(({ id }) => id).filter(validMediaId)
    if (!ids.length) return
    await deleteObjects(ids)
    await serverDb.rpc('hanip_finish_review_media_cleanup', { p_ids: ids })
  }

  return {
    cleanup,
    async upload(request: IncomingMessage, token: string | undefined, purpose: UploadPurpose) {
      const format = imageTypes.get(request.headers['content-type'] ?? '')
      if (!format) throw new ApiError(415, 'INVALID_PHOTO', 'JPEG, PNG 또는 WebP 사진만 올릴 수 있어요.')
      if (Number(request.headers['content-length']) > maxBytes) {
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '사진은 한 장당 10MB까지 올릴 수 있어요.')
      }
      if (uploads >= 3) throw new ApiError(429, 'MEDIA_RATE_LIMIT', '잠시 뒤에 사진을 다시 올려 주세요.')
      uploads++
      try {
        const rpc = typeof purpose === 'object' ? 'hanip_begin_catalog_media'
          : purpose === 'evidence' ? 'hanip_begin_evidence_media' : 'hanip_begin_review_media'
        const id = await db.rpc<string>(rpc, {
          p_rights_confirmed: request.headers['x-hanip-photo-rights'] === 'confirmed',
          ...(typeof purpose === 'object' ? { p_restaurant_id: purpose.restaurantId, p_member_submission: purpose.memberSubmission } : {}),
        }, token)
        const bytes = await normalizeReviewPhoto(await readPhoto(request), format)
        await serverDb.request(`/storage/v1/object/${reviewPhotoBucket}/${id}.webp`, {
          method: 'POST', headers: { 'content-type': 'image/webp', 'cache-control': 'max-age=0' }, body: bytes,
        })
        try {
          await serverDb.rpc('hanip_finish_review_media', { p_id: id })
        } catch (error) {
          await deleteObjects([id]).catch(() => {})
          throw error
        }
        const url = (await db.signReviewPhotos([id], token)).get(id)
        if (!url) throw new ApiError(502, 'MEDIA_NOT_READY', '사진 미리보기를 불러오지 못했어요.')
        return { id, url }
      } finally {
        uploads--
      }
    },
  }
}

export function reviewPhotoIds(value: unknown) {
  if (value === undefined) return null
  if (!Array.isArray(value) || value.length > 5 || new Set(value).size !== value.length || !value.every(validMediaId)) {
    throw new ApiError(422, 'INVALID_REVIEW_PHOTOS', '사진을 중복 없이 5장까지 첨부해 주세요.')
  }
  return value as string[]
}

export async function withReviewPhotos<T extends { photo_ids?: string[] }>(db: Supabase, entries: T[], token?: string) {
  const ids = [...new Set(entries.flatMap((entry) => entry.photo_ids ?? []))]
  const signed = await db.signReviewPhotos(ids, token).catch(() => new Map<string, string>())
  return entries.map((entry) => ({ ...entry, photo_assets: (entry.photo_ids ?? []).map((id) => ({ id, url: signed.get(id) ?? '' })) }))
}
