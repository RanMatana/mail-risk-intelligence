import { useSyncExternalStore } from 'react'

export type Route = { view: 'mail'; id: string | null } | { view: 'connections'; id: string | null }

/** The open email or entity lives in the URL, so Back, refresh and links work. */
export function parseRoute(hash: string): Route {
  const [view, id] = hash.replace(/^#\/?/, '').split('/')
  return { view: view === 'connections' ? 'connections' : 'mail', id: id ? decode(id) : null }
}

export const href = (view: Route['view'], id?: string | null) => `#/${view}${id ? `/${encodeURIComponent(id)}` : ''}`

export const go = (view: Route['view'], id?: string | null) => {
  location.hash = href(view, id)
}

const subscribe = (onChange: () => void) => {
  addEventListener('hashchange', onChange)
  return () => removeEventListener('hashchange', onChange)
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => location.hash))
}

function decode(id: string): string | null {
  try {
    return decodeURIComponent(id)
  } catch {
    return null
  }
}
