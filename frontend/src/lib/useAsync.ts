import { useCallback, useEffect, useState } from 'react'

/**
 * 비동기 조회 한 건의 상태. deps가 바뀌거나 reload()를 부르면 다시 가져온다.
 * deps가 바뀌면 이전 결과는 바로 버린다(다른 메뉴의 데이터가 잠깐 보이지 않게).
 * reload() 때는 새 결과가 올 때까지 이전 결과를 유지한다.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const key = JSON.stringify(deps)
  const [result, setResult] = useState<{ key: string; data?: T; error?: Error } | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    fn().then(
      (data) => alive && setResult({ key, data }),
      (e: unknown) => alive && setResult({ key, error: e instanceof Error ? e : new Error(String(e)) }),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  const current = result?.key === key ? result : null
  return { data: current?.data ?? null, error: current?.error ?? null, reload }
}
