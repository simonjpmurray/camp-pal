import Link from 'next/link'
import { Backpack, LayoutGrid, MessagesSquare } from 'lucide-react'

const tabs = [
  { path: '', label: 'Overview', icon: LayoutGrid },
  { path: '/packing', label: 'Packing', icon: Backpack },
  { path: '/chat', label: 'Chat', icon: MessagesSquare },
]

export default function TripNav({ tripId, pathname }: { tripId: string; pathname: string }) {
  return <nav aria-label="Trip" className="trip-tabs">
    {tabs.map(({ path, label, icon: Icon }) => {
      const href = '/trips/' + tripId + path
      return <Link key={label} href={href} aria-current={pathname === href ? 'page' : undefined}>
        <Icon size={18} aria-hidden />{label}
      </Link>
    })}
  </nav>
}
