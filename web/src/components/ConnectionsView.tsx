import { select } from 'd3-selection'
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EmailSummary, Graph, GraphNode } from '../../../shared/schema.ts'
import { forceLayout } from '../lib/layout.ts'
import { href } from '../lib/route.ts'
import { nodeLabel, subjectOf, words } from '../lib/text.ts'
import { GraphMarks } from './GraphMarks.tsx'
import { Icon } from './Icon.tsx'
import { RiskBadge } from './Risk.tsx'

const WIDTH = 1000
const HEIGHT = 760
const BOX = { left: 60, top: 110, right: 940, bottom: 690 }

export function ConnectionsView({ graph, emails, selectedId }: { graph: Graph; emails: EmailSummary[]; selectedId: string | null }) {
  const svg = useRef<SVGSVGElement>(null)
  const behavior = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const [view, setView] = useState<ZoomTransform>(zoomIdentity)
  const [hovered, setHovered] = useState<string | null>(null)
  const positions = useMemo(() => forceLayout(graph, BOX), [graph])
  const riskyNames = useMemo(() => new Set(emails.flatMap((e) => (e.level === 'high' && e.from ? [e.from] : []))), [emails])
  const selected = graph.nodes.find((n) => n.id === selectedId) ?? null
  const isEmpty = graph.nodes.length === 0

  useEffect(() => {
    if (!svg.current) return
    behavior.current = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.5, 5])
      .extent([[0, 0], [WIDTH, HEIGHT]])
      .on('zoom', (event: { transform: ZoomTransform }) => setView(event.transform))
    const target = select(svg.current)
    target.call(behavior.current).on('dblclick.zoom', null)
    return () => { target.on('.zoom', null) }
  }, [isEmpty])

  const zoomBy = (factor: number) => svg.current && behavior.current?.scaleBy(select(svg.current), factor)
  const fit = () => svg.current && behavior.current?.transform(select(svg.current), zoomIdentity)

  if (isEmpty) {
    return (
      <div className="net-empty empty"><Icon name="connections" /><h1>No connections yet</h1><p>People, companies and accounts appear here when an email has been analyzed.</p><a className="ghost" href={href('mail')}>Go to the mailbox</a></div>
    )
  }
  return (
    <div className="net">
      <section className="stage" aria-label="Connection map">
        <svg ref={svg} id="map" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group" aria-label="Map of everything the emails mention" className={view.k > 1.8 ? 'close' : undefined}>
          <g transform={view.toString()}>
            <GraphMarks graph={graph} positions={positions} radius={17} selectedId={selected?.id} activeId={hovered ?? selected?.id ?? null} riskyNames={riskyNames} onHover={setHovered} />
          </g>
        </svg>
        <header>
          <h1>Connections</h1>
          <p>{graph.nodes.length} people, companies and numbers in {emails.length} {emails.length === 1 ? 'email' : 'emails'}</p>
          <p className="legend"><span className="key" />Sent a high-risk email</p>
        </header>
        <div className="zoom">
          <button aria-label="Zoom out" onClick={() => zoomBy(0.75)}><Icon name="minus" /></button>
          <button aria-label="Zoom in" onClick={() => zoomBy(1.35)}><Icon name="plus" /></button>
          <button onClick={fit}>Fit</button>
        </div>
      </section>
      <aside className="side" aria-label="Details" aria-live="polite">
        {selected ? <NodeDetails key={selected.id} node={selected} graph={graph} emails={emails} /> : <Overview nodes={graph.nodes} />}
      </aside>
    </div>
  )
}

function Overview({ nodes }: { nodes: GraphNode[] }) {
  const shared = nodes.filter((n) => n.emailIds.length > 1).sort((a, b) => b.emailIds.length - a.emailIds.length).slice(0, 12)
  return (
    <section>
      <h3>{shared.length ? 'Seen in more than one email' : 'Nothing repeats yet'}</h3>
      <p className="lead">Select anything on the map to see what it touches.</p>
      <ul className="ents">{shared.map((n) => <EntityLink key={n.id} node={n} note={`${n.emailIds.length} emails`} />)}</ul>
    </section>
  )
}

function NodeDetails({ node, graph, emails }: { node: GraphNode; graph: Graph; emails: EmailSummary[] }) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  // The same fact is stored once per email. Here it is one line.
  const related = new Map(graph.edges.flatMap((edge) => {
    if (edge.source !== node.id && edge.target !== node.id) return []
    const outgoing = edge.source === node.id
    const other = byId.get(outgoing ? edge.target : edge.source)
    return other ? [[`${outgoing}:${edge.type}:${other.id}`, { edge, other, outgoing }] as const] : []
  }))
  const mentions = emails.filter((e) => node.emailIds.includes(e.id))
  return (
    <>
      <section>
        <h2 className="node-name">{node.name}</h2>
        <p className="lead"><span className="type">{node.type}</span>, in {mentions.length} {mentions.length === 1 ? 'email' : 'emails'}</p>
        <a className="clear" href={href('connections')}>Show everything</a>
      </section>
      {related.size > 0 && (
        <section>
          <h3>Connected to</h3>
          <ul className="ents">
            {[...related].map(([key, { edge, other, outgoing }]) => (
              <EntityLink key={key} node={other} before={outgoing ? words(edge.type) : undefined} note={outgoing ? undefined : `${words(edge.type)} ${nodeLabel(node)}`} />
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>Emails</h3>
        <ul>{mentions.map((e) => <li key={e.id}><a className="maillink" href={href('mail', e.id)}><b className="cut">{subjectOf(e)}</b>{e.level && <RiskBadge level={e.level} />}</a></li>)}</ul>
      </section>
    </>
  )
}

const EntityLink = ({ node, before, note }: { node: GraphNode; before?: string; note?: string }) => (
  <li>
    <a href={href('connections', node.id)}>
      <span className="ic"><Icon name={node.type} /></span>
      <span className="ent-text">{before && <small>{before}</small>}<b className="cut" title={node.name}>{node.name}</b>{note && <small>{note}</small>}</span>
    </a>
  </li>
)
