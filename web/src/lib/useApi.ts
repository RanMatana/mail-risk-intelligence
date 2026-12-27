import { useCallback, useEffect, useState } from 'react'

export interface Loaded<T> {
  data: T | null
  error: string | null
  reload: () => void
}

/**
 * Loads data, and loads it again when `key` changes or every `pollMs`.
 * The last good data stays on screen while newer data loads or fails to load. A null key loads nothing.
 */
export function useApi<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>, pollMs: number | null = null): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (key === null) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const run = async () => {
      try {
        const data = await load(controller.signal)
        if (!controller.signal.aborted) setState({ data, error: null })
      } catch (error) {
        if (!controller.signal.aborted) setState((last) => ({ ...last, error: (error as Error).message }))
      }
      if (pollMs && !controller.signal.aborted) timer = setTimeout(run, pollMs)
    }
    void run()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
    // `load` is described by `key`, so callers do not have to memoize it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pollMs, version])

  return { ...state, reload: useCallback(() => setVersion((v) => v + 1), []) }
}
