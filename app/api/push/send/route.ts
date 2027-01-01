import { NextRequest, NextResponse } from 'next/server'
import { isInternalRequest } from '@/lib/internal-secret'
import { dispatchPush } from '@/lib/push-delivery'

// Optional scheduled drain for committed events whose client disconnected.
export async function POST(req: NextRequest) {
  if (!isInternalRequest(req.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return dispatchPush()
}
