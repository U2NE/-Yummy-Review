import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { ApiError, validUuid, type Supabase } from './supabase.ts'

const privateFields = { real_name: 80, student_no: 30, department: 80, contact: 40 } as const

function readDetails(input: Record<string, unknown>, required: boolean) {
  const values: Record<string, string> = {}
  for (const [field, max] of Object.entries(privateFields)) {
    const value = input[field]
    if (value === undefined && !required) continue
    if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > max) {
      throw new ApiError(422, 'INVALID_INPUT', '실명, 학번, 학과와 연락처를 확인해 주세요.')
    }
    values[field] = value.trim()
  }
  return values
}

export function createPrivateProfile(db: Supabase) {
  return {
    get: (token: string | undefined) => db.rpc<object>('hanip_private_profile', {}, token),
    change: (input: Record<string, unknown>, token: string | undefined) => {
      if (Object.keys(input).some((field) => !Object.hasOwn(privateFields, field))) {
        throw new ApiError(422, 'INVALID_INPUT', '변경할 수 있는 회원 정보만 보내 주세요.')
      }
      return db.rpc('hanip_change_private_profile', { p_data: readDetails(input, false) }, token)
    },
  }
}

type SendSchoolCode = (email: string, code: string) => Promise<void>

export function configuredSchoolMailer(env: NodeJS.ProcessEnv): SendSchoolCode | undefined {
  const { HANIP_SMTP_HOST: host, HANIP_SMTP_PORT: rawPort, HANIP_SMTP_USER: user,
    HANIP_SMTP_PASSWORD: pass, HANIP_SCHOOL_EMAIL_FROM: from } = env
  const port = Number(rawPort)
  if (!host || !user || !pass || !from || !Number.isInteger(port) || port < 1 || port > 65_535) return
  return async (email, code) => {
    const { default: nodemailer } = await import('nodemailer')
    const transport = nodemailer.createTransport({
      host, port, secure: port === 465, requireTLS: port !== 465, auth: { user, pass },
      connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
    })
    await transport.sendMail({
      from, to: email, subject: '한입 학교 이메일 인증 코드',
      text: `한입 학교 이메일 인증 코드는 ${code}입니다. 발급 후 10분 안에 입력해 주세요.`,
    })
  }
}

export function createSchoolVerification(db: Supabase, trustedDb: Supabase, secret: string, send: SendSchoolCode) {
  const proof = (user: string, id: string, code: string) => createHmac('sha256', secret).update(`${user}:${id}:${code}`).digest('hex')
  const caller = (token: string | undefined) => db.request<{ id: string }>('/auth/v1/user', {}, token)

  return {
    async issue(input: Record<string, unknown>, token: string | undefined) {
      const candidate = input.school_email
      if (typeof candidate !== 'string' || !candidate.trim() || candidate.length > 320) {
        throw new ApiError(422, 'INVALID_INPUT', '학교 이메일 주소를 확인해 주세요.')
      }
      const email = candidate.trim().toLowerCase()
      const { id: userId } = await caller(token)
      const id = randomUUID()
      const code = String(randomInt(1_000_000)).padStart(6, '0')
      const result = await trustedDb.rpc<object>('hanip_issue_school_code', {
        p_user_id: userId, p_email: email, p_id: id, p_digest: proof(userId, id, code),
      })
      try {
        await send(email, code)
      } catch {
        await trustedDb.rpc('hanip_cancel_school_code', { p_user_id: userId, p_id: id }).catch(() => {})
        throw new ApiError(503, 'SCHOOL_EMAIL_UNAVAILABLE', '인증 이메일을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.')
      }
      return result
    },
    async confirm(input: Record<string, unknown>, token: string | undefined) {
      const { challenge_id: id, code } = input
      if (!validUuid(id) || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
        throw new ApiError(422, 'INVALID_INPUT', '인증 코드 6자리를 확인해 주세요.')
      }
      const details = readDetails(input, true)
      const { id: userId } = await caller(token)
      const result = await trustedDb.rpc<'verified' | 'invalid' | 'used'>('hanip_confirm_school_code', {
        p_user_id: userId, p_id: id, p_digest: proof(userId, id, code), p_details: details,
      })
      if (result === 'used') throw new ApiError(409, 'SCHOOL_EMAIL_USED', '이미 다른 계정에서 인증한 학교 이메일이에요.')
      if (result !== 'verified') throw new ApiError(422, 'SCHOOL_CODE_INVALID', '인증 코드가 일치하지 않거나 만료됐어요.')
      return db.rpc<object>('hanip_me', {}, token)
    },
  }
}
