import { ApiError, validUuid, type Supabase } from './supabase.ts'

export function createWithdrawal(db: Supabase, trustedDb: Supabase) {
  const revokeAccount = (id: string) => trustedDb.request(`/auth/v1/admin/users/${id}`, {
    method: 'DELETE', body: JSON.stringify({ should_soft_delete: true }),
  })

  return {
    async withdraw(input: Record<string, unknown>, token: string | undefined) {
      const { confirm, delete_reviews = false } = input
      if (confirm !== true || typeof delete_reviews !== 'boolean'
        || Object.keys(input).some((key) => key !== 'confirm' && key !== 'delete_reviews')) {
        throw new ApiError(422, 'INVALID_INPUT', '탈퇴 확인과 리뷰 보존 여부를 확인해 주세요.')
      }
      const { id } = await db.request<{ id: string }>('/auth/v1/user', {}, token)
      if (!validUuid(id)) throw new ApiError(401, 'AUTH_REQUIRED', '로그인해 주세요.')
      await trustedDb.rpc('hanip_begin_withdrawal', { p_user_id: id, p_delete_reviews: delete_reviews })
      try {
        await revokeAccount(id)
      } catch {
        return 'pending'
      }
      return 'done'
    },
    async retryPending() {
      const pending = await trustedDb.rpc<Array<{ user_id: string }>>('hanip_pending_withdrawals', {})
      for (const { user_id } of pending) {
        if (!validUuid(user_id)) continue
        await revokeAccount(user_id).catch(() => console.error('Account withdrawal will retry on the next run.'))
      }
    },
  }
}
