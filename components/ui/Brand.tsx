import Link from 'next/link'

export default function Brand({ href = '/' }: { href?: string }) {
  return (
    <Link href={href} className="camp-brand">
      <svg width="33" height="36" viewBox="0 0 34 36" fill="none" aria-hidden>
        <path d="M17 1c1 10-10 11-7 18-3-1-4-4-4-6C-1 24 6 31 16 31S34 21 25 10c1 5-1 6-2 7C26 9 21 5 17 1Z" fill="#f37138"/>
        <path d="M17 15c0 5-6 7-5 11 1 5 10 5 10-1 0-3-2-5-5-10Z" fill="#ffda76"/>
        <path d="m5 34 23-5M6 29l22 5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"/>
      </svg>
      CampFire
    </Link>
  )
}
