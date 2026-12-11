import type { ModerationActionCode, ReportReason, ReviewStatus } from '../types'
import { reportReasons } from '../api/moderation'

/** 샘플 모드도 실제 API(`reportReasons`)와 같은 사유 코드·문구를 쓴다. */
export const reportReasonLabel = Object.fromEntries(reportReasons) as Record<ReportReason, string>

export const reviewStatusLabel: Record<ReviewStatus, string> = {
  public: '공개 중',
  hidden: '숨김',
  deleted: '삭제됨',
}

export const actionLabel: Record<ModerationActionCode, string> = {
  keep_public: '공개 유지',
  hide: '숨김',
  delete: '운영 삭제',
}
