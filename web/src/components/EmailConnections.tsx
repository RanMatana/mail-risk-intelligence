import { useMemo, useState } from 'react'
import type { Graph } from '../../../shared/schema.ts'
import { radialLayout } from '../lib/layout.ts'
import { href } from '../lib/route.ts'
import { nodeLabel, words } from '../lib/text.ts'
import { GraphMarks } from './GraphMarks.tsx'
import { Icon } from './Icon.tsx'

const WIDTH = 300
const HEIGHT = 236
/** True for every email, so listing them would hide the ones that matter. */
const OBVIOUS = new Set(['uses_domain_of', 'mentions'])

export function EmailConnections({ graph, mailboxGraph, tags }: { graph: Graph; mailboxGraph: Graph | null; tags: string[] }) {
  const [hovered, setHovered] = useState<string | null>(null)
  const positions = useMemo(() => radialLayout(graph, WIDTH, HEIGHT), [graph])
  const names = new Map(graph.nodes.map((n) => [n.id, nodeLabel(n)]))
  const telling = graph.edges.filter((e) => !OBVIOUS.has(e.type))
  const emailCount = (id: string) => mailboxGraph?.nodes.find((n) => n.id === id)?.emailIds.length ?? 1

  return (
    <aside className="side" aria-label="Connections">
      <section>
        <h2>Connections</h2>
        <div className="mini">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="Map of the connections in this email">
            <GraphMarks graph={graph} positions={positions} radius={15} activeId={hovered} onHover={setHovered} />
          </svg>
        </div>
        {telling.length > 0 && (
          <ul className="relations">
            {telling.map((e) => <li key={e.id}><b>{names.get(e.source)}</b> {words(e.type)} <b>{names.get(e.target)}</b></li>)}
          </ul>
        )}
      </section>
      <section>
        <h2>People, companies and numbers</h2>
        <ul className="ents">
          {graph.nodes.map((node) => {
            const count = emailCount(node.id)
            return (
              <li key={node.id}>
                <a href={href('connections', node.id)} onMouseEnter={() => setHovered(node.id)} onMouseLeave={() => setHovered(null)}>
                  <span className="ic"><Icon name={node.type} /></span>
                  <span className="ent-text"><b className="cut" title={node.name}>{node.name}</b><small>{count > 1 ? `In ${count} emails` : node.type}</small></span>
                </a>
              </li>
            )
          })}
        </ul>
      </section>
      {tags.length > 0 && <section><h2>Tags</h2><ul className="tags">{tags.map((tag) => <li key={tag}>{words(tag)}</li>)}</ul></section>}
    </aside>
  )
}
