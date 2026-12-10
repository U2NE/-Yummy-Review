import { useId, useState } from 'react'
import { reviewsApi, type PhotoPurpose } from '../api/reviews'
import type { ReviewPhoto } from '../types'

export function ReviewPhotoInput({ photos, uploading, onChange, onUploading, purpose = 'review', max = 5 }: {
  photos: ReviewPhoto[]; uploading: boolean; onChange: (value: ReviewPhoto[]) => void; onUploading: (value: boolean) => void
  purpose?: PhotoPurpose
  max?: number
}) {
  const inputId = useId()
  const [rights, setRights] = useState(false)
  const [error, setError] = useState('')
  const label = typeof purpose === 'object' ? '메뉴 사진' : purpose === 'evidence' ? '근거 사진' : '리뷰 사진'

  async function upload(files: File[]) {
    if (uploading || !rights || files.length === 0) return
    if (photos.length + files.length > max) {
      setError(`사진은 최대 ${max}장까지 첨부할 수 있어요.`)
      return
    }
    const next = [...photos]
    onUploading(true)
    setError('')
    try {
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) throw new Error('사진은 한 장당 10MB까지 올릴 수 있어요.')
        next.push(await reviewsApi.uploadPhoto(file, purpose))
      }
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      if (next.length > photos.length) onChange(next)
      onUploading(false)
    }
  }

  return <div className="field">
    <label htmlFor={inputId}>{label} <small>{photos.length}/{max}장</small></label>
    <label className="checkline">
      <input type="checkbox" checked={rights} disabled={uploading} onChange={(event) => setRights(event.target.checked)} />
      직접 찍었거나 올릴 권한이 있는 사진이에요.
    </label>
    <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1}
      disabled={!rights || photos.length >= max || uploading} onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        event.target.value = ''
        void upload(files)
      }} />
    {uploading && <p role="status">사진을 올리고 있어요.</p>}
    {error && <p role="alert">{error}</p>}
    {photos.length > 0 && <div className="review-thumbs">
      {photos.map((photo, index) => <div key={photo.id}>
        {photo.url && <img src={photo.url} alt={`첨부한 사진 ${index + 1}`} />}
        <button type="button" className="text-btn" disabled={uploading}
          onClick={() => onChange(photos.filter((item) => item.id !== photo.id))}>사진 {index + 1} 빼기</button>
      </div>)}
    </div>}
  </div>
}
