import type { Health } from '../../../shared/schema.ts'
import { href, type Route } from '../lib/route.ts'
import { Icon } from './Icon.tsx'

interface Props {
  view: Route['view']
  count: number | null
  health: Health | null
  onAdd: () => void
}

export function Sidebar({ view, count, health, onAdd }: Props) {
  const current = (name: Route['view']) => (view === name ? 'page' : undefined)
  return (
    <div className="shell">
      <div className="brand"><img src="/icon.svg" alt="" width="26" height="26" /><span>Mail Risk</span></div>
      <button className="add" aria-label="Add email" onClick={onAdd}><Icon name="plus" /><span>Add email</span></button>
      <nav className="nav" aria-label="Main">
        <a href={href('mail')} aria-label="Mailbox" aria-current={current('mail')}>
          <Icon name="inbox" /><span>Mailbox</span>{count !== null && <span className="count num" aria-hidden="true">{count}</span>}
        </a>
        <a href={href('connections')} aria-label="Connections" aria-current={current('connections')}><Icon name="connections" /><span>Connections</span></a>
      </nav>
      {health && <ModelStatus {...health.llm} />}
    </div>
  )
}

function ModelStatus({ model, local, available }: Health['llm']) {
  return (
    <p className={`model ${available ? '' : 'off'}`}>
      <b><span className="cut">{available ? model : 'AI model not available'}</span></b>
      {!available ? 'New email is checked with simple rules.' : local ? 'Runs on this computer. Your mail stays here.' : 'Mail is sent to an outside AI service.'}
    </p>
  )
}
