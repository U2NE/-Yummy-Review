import type { CategoryKind } from './management'
import { accountRequest } from './reviews'

export type SuggestionDecision = 'apply' | 'reject'
export interface CategorySuggestion {
  id: string
  kind: CategoryKind
  name: string
  state: 'pending' | 'applied' | 'rejected'
  category_id: string | null
  reason: string | null
  created_at: string
}

export const categorySuggestionsApi = {
  submit: (kind: CategoryKind, name: string) => accountRequest('/category-suggestions', 'POST', { kind, name }),
  list: (admin: boolean, page: number) =>
    accountRequest<{ data: CategorySuggestion[]; meta: { total: number; page_size: number } }>(
      `/${admin ? 'admin' : 'me'}/category-suggestions?page=${page}`,
    ),
  resolve: (id: string, decision: SuggestionDecision, reason: string) =>
    accountRequest(`/admin/category-suggestions/${id}/resolve`, 'POST', { decision, reason }),
}
