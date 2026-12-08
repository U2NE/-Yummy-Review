import type { ModerationActionCode, ReportReason, ReviewStatus } from '../types'

export const reportReasonLabel: Record<ReportReason, string> = {
  abuse: '욕설·인신공격',
  privacy: '개인정보 노출',
  promotion: '홍보·바이럴',
  false_info: '부정확한 정보',
  wrong_photo: '다른 메뉴의 사진',
}

export const reviewStatusLabel: Record<ReviewStatus, string> = {
  public: '공개 중',
  hidden: '숨김',
  deleted: '삭제됨',
}

export const actionLabel: Record<ModerationActionCode, string> = {
  keep_public: '유지 (공개)',
  hide: '숨김',
  delete: '삭제',
}
