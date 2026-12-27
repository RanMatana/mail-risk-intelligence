import { RISK_LEVELS, type RiskLevel } from '../../../shared/levels.ts'
import { LEVEL_LABEL } from '../lib/text.ts'

/** Bars repeat the level as a shape, so it never depends on color alone. */
export function RiskBars({ level }: { level: RiskLevel }) {
  const filled = RISK_LEVELS.indexOf(level)
  return (
    <svg className="bars" viewBox="0 0 12 12" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <rect key={i} x={i * 4.3} y={8 - i * 3.5} width="3" height={4 + i * 3.5} rx="1" fill="currentColor" opacity={i < filled ? 1 : 0.28} />
      ))}
    </svg>
  )
}

export const RiskBadge = ({ level }: { level: RiskLevel }) => (
  <span className={`badge lv-${level}`}><RiskBars level={level} />{LEVEL_LABEL[level]}</span>
)

export const Working = ({ children }: { children: string }) => (
  <span className="wait"><span className="spin" aria-hidden="true" />{children}</span>
)
