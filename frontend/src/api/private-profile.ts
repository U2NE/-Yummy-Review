import { accountRequest, type Member } from './reviews'

export interface PrivateDetails {
  real_name: string
  student_no: string
  department: string
  contact: string
}

export interface PrivateProfile extends Partial<PrivateDetails> {
  school_email?: string
  verified_at?: string
}

export interface SchoolChallenge {
  challenge_id: string
  expires_at: string
  retry_after_seconds: number
}

export const privateProfileApi = {
  async get() {
    return (await accountRequest<{ data: PrivateProfile }>('/me/private')).data
  },
  async update(details: PrivateDetails) {
    return (await accountRequest<{ data: PrivateProfile }>('/me/private', 'PATCH', details)).data
  },
  async schoolEmailAvailable() {
    return (await accountRequest<{ data: { available: boolean } }>('/school-verification')).data.available
  },
  async sendCode(school_email: string) {
    return (await accountRequest<{ data: SchoolChallenge }>('/school-verification/send', 'POST', { school_email })).data
  },
  async verify(challenge_id: string, code: string, details: PrivateDetails) {
    return (await accountRequest<{ data: Member }>('/school-verification/confirm', 'POST', {
      challenge_id, code, ...details,
    })).data
  },
}
