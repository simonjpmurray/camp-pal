import type { NextRequest } from 'next/server'
import { notifyEvent } from '@/lib/push-delivery'

export async function POST(req: NextRequest) {
  return notifyEvent(req, 'message')
}
