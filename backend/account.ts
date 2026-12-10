import type { Supabase } from './supabase.ts'

export async function existingAccount(db: Supabase, token: string | undefined) {
  const { id } = await db.request<{ id: string }>('/auth/v1/user', {}, token)
  const [profile] = await db.table<{ display_name: string }>('profiles', {
    select: 'display_name', user_id: `eq.${id}`, limit: '1',
  }, token)
  return {
    user_id: id, nickname: profile?.display_name ?? '회원',
    school_verified: false, writing_enabled: false,
  }
}
