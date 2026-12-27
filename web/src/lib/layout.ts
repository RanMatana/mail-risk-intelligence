import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force'
import type { Graph, GraphNode } from '../../../shared/schema.ts'

export type Positions = Map<string, [x: number, y: number]>

const degrees = (graph: Graph) => {
  const count = new Map<string, number>()
  for (const { source, target } of graph.edges) for (const id of [source, target]) count.set(id, (count.get(id) ?? 0) + 1)
  return (node: GraphNode) => count.get(node.id) ?? 0
}

/** The best-connected node in the middle and the others around it. Limited, because more labels would overlap. */
export function radialLayout(graph: Graph, width: number, height: number, limit = 8): Positions {
  const degree = degrees(graph)
  const [center, ...others] = [...graph.nodes].sort((a, b) => degree(b) - degree(a)).slice(0, limit)
  const positions: Positions = new Map()
  if (!center) return positions
  const [cx, cy] = [width / 2, height / 2 - 6]
  positions.set(center.id, [cx, cy])
  others.forEach((node, i) => {
    const angle = -Math.PI / 2 + 0.5 + (i / others.length) * 2 * Math.PI
    positions.set(node.id, [cx + Math.cos(angle) * width * 0.35, cy + Math.sin(angle) * height * 0.35])
  })
  return positions
}

/** Force layout scaled to fill the box. It runs once, not live: the map should hold still while it is being read. */
export function forceLayout(graph: Graph, box: { left: number; top: number; right: number; bottom: number }): Positions {
  const nodes = graph.nodes.map(({ id }): SimulationNodeDatum & { id: string } => ({ id }))
  if (!nodes.length) return new Map()
  const known = new Set(nodes.map((n) => n.id))
  const links = graph.edges.filter((e) => known.has(e.source) && known.has(e.target)).map(({ source, target }) => ({ source, target }))
  forceSimulation(nodes)
    .force('link', forceLink<SimulationNodeDatum & { id: string }, { source: string; target: string }>(links).id((n) => n.id).distance(85))
    .force('charge', forceManyBody().strength(-420))
    .force('x', forceX(0).strength(0.07))
    .force('y', forceY(0).strength(0.1))
    .force('collide', forceCollide(42))
    .stop()
    .tick(300)
  const scale = (values: number[], from: number, to: number) => {
    const min = Math.min(...values)
    const span = Math.max(...values) - min
    return (value: number) => (span ? from + ((value - min) / span) * (to - from) : (from + to) / 2)
  }
  const x = scale(nodes.map((n) => n.x!), box.left, box.right)
  const y = scale(nodes.map((n) => n.y!), box.top, box.bottom)
  return new Map(nodes.map((n) => [n.id, [x(n.x!), y(n.y!)]]))
}
