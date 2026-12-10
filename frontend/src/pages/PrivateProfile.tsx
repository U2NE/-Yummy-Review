import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { privateProfileApi, type PrivateDetails, type PrivateProfile, type SchoolChallenge } from '../api/private-profile'
import { accountRequest, type Member } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { ErrorBox, Loading } from '../components/feedback'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const fields = [
  { key: 'real_name', label: '실명', max: 80, autoComplete: 'name' },
  { key: 'student_no', label: '학번', max: 30, autoComplete: 'off' },
  { key: 'department', label: '학과', max: 80, autoComplete: 'off' },
  { key: 'contact', label: '연락처', max: 40, autoComplete: 'tel' },
] as const

export default function PrivateProfilePage() {
  const { member } = useAccount()
  const profile = useAsync(privateProfileApi.get, [member?.user_id])
  const mail = useAsync(privateProfileApi.schoolEmailAvailable, [member?.user_id])
  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '내 리뷰', to: '/me/reviews' }, { label: '회원 정보' }]} />
    <h1>회원 정보</h1>
    {member && <NicknameForm key={member.user_id} member={member} />}
    {profile.error ? <ErrorBox error={profile.error} /> : profile.data === null ? <Loading /> : (
      <ProfileForm key={member?.user_id} profile={profile.data} reload={profile.reload}
        suspended={Boolean(member?.writing_suspended)} available={mail.data} availabilityError={mail.error} />
    )}
  </div>
}

function NicknameForm({ member }: { member: Member }) {
  const { refresh } = useAccount()
  const [nickname, setNickname] = useState(member.nickname)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState<Error | null>(null)

  async function save() {
    if (busy) return
    setBusy(true)
    setStatus('')
    setError(null)
    try {
      const { data } = await accountRequest<{ data: Member }>('/me', 'PATCH', { nickname })
      setNickname(data.nickname)
      refresh()
      setStatus('공개 닉네임을 저장했어요.')
    } catch (error) {
      setError(error as Error)
    } finally {
      setBusy(false)
    }
  }

  return <section className="auth-form">
    <form onSubmit={(event) => { event.preventDefault(); void save() }}>
      <div className="field">
        <label htmlFor="public-nickname">공개 닉네임</label>
        <input id="public-nickname" value={nickname} onChange={(event) => setNickname(event.target.value)}
          maxLength={40} autoComplete="nickname" required readOnly={!member.writing_enabled} disabled={busy} />
      </div>
      {member.writing_enabled && <button className="btn outline" disabled={busy || !nickname.trim() || nickname.trim() === member.nickname}>
        닉네임 저장하기
      </button>}
      {!member.writing_enabled && !member.writing_suspended && <Link to="/account/password">비밀번호 변경하기 →</Link>}
    </form>
    {error && <ErrorBox error={error} />}
    {status && <p role="status">{status}</p>}
  </section>
}

function ProfileForm({ profile, reload, suspended, available, availabilityError }: {
  profile: PrivateProfile
  reload: () => void
  suspended: boolean
  available: boolean | null
  availabilityError: Error | null
}) {
  const { refresh } = useAccount()
  const location = useLocation()
  const next = new URLSearchParams(location.search).get('next')
  const returnPath = next?.startsWith('/') && !/^\/[/\\]/.test(next) ? next : '/me/reviews'
  const [details, setDetails] = useState<PrivateDetails>({
    real_name: profile.real_name ?? '', student_no: profile.student_no ?? '',
    department: profile.department ?? '', contact: profile.contact ?? '',
  })
  const [changingEmail, setChangingEmail] = useState(false)
  const [email, setEmail] = useState('')
  const [challenge, setChallenge] = useState<(SchoolChallenge & { recipient: string; retryAt: number }) | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState<Error | null>(null)
  const verify = !profile.school_email || changingEmail

  async function sendCode() {
    if (busy) return
    setError(null)
    setStatus('')
    if (challenge && Date.now() < challenge.retryAt) {
      setError(new Error(`${dotDateTime(new Date(challenge.retryAt).toISOString())} 이후 다시 요청해 주세요.`))
      return
    }
    setBusy(true)
    try {
      const recipient = email.trim().toLowerCase()
      const issued = await privateProfileApi.sendCode(recipient)
      setCode('')
      setChallenge({ ...issued, recipient, retryAt: Date.now() + issued.retry_after_seconds * 1000 })
    } catch (error) {
      setError(error as Error)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (busy || (verify && !challenge)) return
    setBusy(true)
    setError(null)
    setStatus('')
    try {
      if (verify && challenge) {
        await privateProfileApi.verify(challenge.challenge_id, code, details)
        setEmail('')
        setCode('')
        setChallenge(null)
        setChangingEmail(false)
        refresh()
        setStatus('학교 이메일을 인증했어요.')
      } else {
        await privateProfileApi.update(details)
        setStatus('회원 정보를 저장했어요.')
      }
      reload()
    } catch (error) {
      setError(error as Error)
    } finally {
      setBusy(false)
    }
  }

  return <section className="auth-form">
    <h2>학교 이메일 인증</h2>
    {profile.school_email && <p>{profile.school_email} · 인증 완료</p>}
    {suspended && <p>계정 정지 기간에는 회원 정보를 수정할 수 없어요.</p>}
    {!suspended && !available && !availabilityError && available !== null && <p>학교 이메일 인증 메일 발송이 아직 연결되지 않았어요.</p>}
    {!suspended && availabilityError && <ErrorBox error={availabilityError} />}
    {!suspended && available && profile.school_email && <button type="button" className="text-btn" disabled={busy} onClick={() => {
      setChangingEmail(!changingEmail)
      setError(null)
      setStatus('')
    }}>{changingEmail ? '이메일 변경 취소' : '학교 이메일 변경'}</button>}
    {!suspended && verify && available && (
      <form onSubmit={(event) => { event.preventDefault(); void sendCode() }}>
        <div className="field">
          <label htmlFor="school-email">학교 이메일</label>
          <input id="school-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)}
            maxLength={320} autoComplete="email" disabled={busy} required />
        </div>
        <button className="btn outline" disabled={busy}>{challenge ? '인증 코드 다시 보내기' : '인증 코드 보내기'}</button>
      </form>
    )}
    {(!verify || Boolean(available && challenge)) && (
      <form onSubmit={(event) => { event.preventDefault(); void save() }}>
        {verify && challenge && <div className="field">
          <label htmlFor="school-code">인증 코드</label>
          <p>{challenge.recipient}로 보낸 코드 · {dotDateTime(challenge.expires_at)}까지</p>
          <input id="school-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
            value={code} onChange={(event) => setCode(event.target.value)} disabled={busy} required />
        </div>}
        <h2>비공개 회원 정보</h2>
        {fields.map(({ key, label, max, autoComplete }) => <div className="field" key={key}>
          <label htmlFor={key}>{label}</label>
          <input id={key} value={details[key]} onChange={(event) => setDetails({ ...details, [key]: event.target.value })}
            maxLength={max} autoComplete={autoComplete} disabled={busy} readOnly={suspended} required />
        </div>)}
        {!suspended && <button className="btn" disabled={busy}>{verify ? '인증 완료하기' : '회원 정보 저장하기'}</button>}
      </form>
    )}
    {error && <ErrorBox error={error} />}
    {status && <p role="status">{status}</p>}
    <p><Link className="inline-link" to={returnPath}>{returnPath === '/me/reviews' ? '내 리뷰로 돌아가기 →' : '이전 화면으로 돌아가기 →'}</Link></p>
  </section>
}
