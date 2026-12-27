import { initials } from '../lib/text.ts'

export const Avatar = ({ address }: { address: string }) => <span className="avatar" aria-hidden="true">{initials(address)}</span>
