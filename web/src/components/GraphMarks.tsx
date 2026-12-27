import type { Graph, GraphNode } from '../../../shared/schema.ts'
import type { Positions } from '../lib/layout.ts'
import { href } from '../lib/route.ts'
import { nodeLabel, shorten } from '../lib/text.ts'
import { iconPath } from './Icon.tsx'

interface Props {
  graph: Graph
  positions: Positions
  radius: number
  selectedId?: string | null
  /** The node whose neighbors stand out: the hovered one, or the selected one. */
  activeId: string | null
  /** Senders of high-risk email. The other people in such an email may be its targets, so they are not marked. */
  riskyNames?: Set<string>
  onHover: (id: string | null) => void
}

/** The nodes and lines of a connection map. Nodes are links, so they work with a keyboard. */
export function GraphMarks({ graph, positions, radius, selectedId = null, activeId, riskyNames, onHover }: Props) {
  const near = new Set(activeId ? [activeId] : [])
  for (const { source, target } of graph.edges) {
    if (source === activeId) near.add(target)
    if (target === activeId) near.add(source)
  }
  const nodeClass = (node: GraphNode) =>
    ['node', riskyNames?.has(node.name) && 'risky', node.id === selectedId && 'sel', activeId && (near.has(node.id) ? 'near' : 'dim')].filter(Boolean).join(' ')

  return (
    <>
      {graph.edges.map((edge) => {
        const from = positions.get(edge.source)
        const to = positions.get(edge.target)
        if (!from || !to) return null
        const on = edge.source === activeId || edge.target === activeId
        return <line key={edge.id} className={`edge ${activeId ? (on ? 'on' : 'dim') : ''}`} x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} />
      })}
      {graph.nodes.map((node) => {
        const at = positions.get(node.id)
        if (!at) return null
        const selected = node.id === selectedId
        return (
          <g key={node.id} className={nodeClass(node)} transform={`translate(${at[0]} ${at[1]})`}>
            <a
              href={href('connections', selected ? null : node.id)} aria-label={`${node.name}, ${node.type}`} aria-current={selected || undefined}
              onMouseEnter={() => onHover(node.id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(node.id)} onBlur={() => onHover(null)}
            >
              <circle className="hit" r={radius} />
              <circle className="dot" r={radius} />
              <path className="g" d={iconPath(node.type)} transform={`scale(${(radius * 1.16) / 24}) translate(-12 -12)`} />
              <text y={radius + 13}>{shorten(nodeLabel(node), 20)}</text>
            </a>
          </g>
        )
      })}
    </>
  )
}
