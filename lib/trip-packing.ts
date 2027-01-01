import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { fetchWeather, remainingForecast, type Forecast } from '@/lib/weather'
import { generatePackingList } from '@/lib/packing'
import { differenceInCalendarDays, parseISO } from 'date-fns'

type SB = SupabaseClient<Database>

const WEATHER_CACHE_MS = 6 * 60 * 60 * 1000

const FALLBACK_FORECAST: Forecast = {
  days: [],
  tempMaxOverall: 18,
  tempMinOverall: 10,
  maxPrecipProbability: 20,
  totalPrecipitation: 5,
  maxWindspeed: 20,
}

function tripNights(startDate: string, endDate: string): number {
  return Math.max(1, differenceInCalendarDays(parseISO(endDate), parseISO(startDate)))
}

export type ForecastResult = {
  status: 'current' | 'stale' | 'unavailable' | 'outside-window'
  forecast: Forecast | null
  startDate: string
  endDate: string
  fetchedAt: string | null
  partial: boolean
}

export async function getForecastResult(
  supabase: SB, tripId: string, lat: number, lng: number, startDate: string, endDate: string,
): Promise<ForecastResult> {
  const key = `${lat},${lng},${startDate},${endDate}`
  const base = { startDate, endDate, partial: false }
  const dates = (forecast: Forecast) => ({
    startDate: forecast.days[0]?.date ?? startDate,
    endDate: forecast.days.at(-1)?.date ?? endDate,
    partial: forecast.days[0]?.date !== startDate || forecast.days.at(-1)?.date !== endDate,
  })
  const { data: cache } = await supabase.from('weather_cache').select('fetched_at, forecast_json').eq('trip_id', tripId).maybeSingle()
  const stored = cache?.forecast_json as { key?: string; forecast?: Forecast } | null
  const remaining = stored?.key === key && stored.forecast?.days?.length ? remainingForecast(stored.forecast, startDate, endDate) : null
  const valid = remaining?.days.length ? remaining : null
  if (valid && cache && Date.now() - new Date(cache.fetched_at).getTime() < WEATHER_CACHE_MS) {
    return { ...dates(valid), status: 'current', forecast: valid, fetchedAt: cache.fetched_at }
  }
  try {
    const forecast = await fetchWeather(lat, lng, startDate, endDate)
    if (!forecast.days.length) return { ...base, status: 'outside-window', forecast: null, fetchedAt: null }
    const fetchedAt = new Date().toISOString()
    await supabase.from('weather_cache').upsert({ trip_id: tripId, fetched_at: fetchedAt, forecast_json: { key, forecast } as never }, { onConflict: 'trip_id' })
    return { ...dates(forecast), status: 'current', forecast, fetchedAt }
  } catch {
    return { ...(valid ? dates(valid) : base), status: valid ? 'stale' : 'unavailable', forecast: valid, fetchedAt: valid && cache ? cache.fetched_at : null }
  }
}

export async function getOrFetchForecast(
  supabase: SB, tripId: string, lat: number, lng: number, startDate: string, endDate: string,
): Promise<Forecast> {
  const result = await getForecastResult(supabase, tripId, lat, lng, startDate, endDate)
  return result.forecast ?? FALLBACK_FORECAST
}

export interface RegenerateOk {
  ok: true
  itemCount: number
  memberCount: number
  nightCount: number
}

export interface RegenerateErr {
  error: string
  status: number
}

export async function regenerateTripPacking(
  supabase: SB,
  tripId: string,
  userId: string,
): Promise<RegenerateOk | RegenerateErr> {
  const { data: trip } = await supabase
    .from('trips')
    .select('lat, lng, start_date, end_date')
    .eq('id', tripId)
    .maybeSingle()
  if (!trip) return { error: 'Trip not found', status: 404 }

  const { data: member } = await supabase
    .from('trip_members')
    .select('id')
    .eq('trip_id', tripId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!member) return { error: 'Not a member', status: 403 }

  const nightCount = tripNights(trip.start_date, trip.end_date)

  const weather = await getForecastResult(
    supabase, tripId, trip.lat, trip.lng, trip.start_date, trip.end_date,
  )

  const items = generatePackingList(weather.forecast ?? FALLBACK_FORECAST, 1, nightCount)
    .map(item => weather.forecast ? item : { ...item, highlight_reason: null })
  const { error: refreshError } = await supabase.rpc('reconcile_trip_packing', {
    p_trip_id: tripId, p_lat: trip.lat, p_lng: trip.lng,
    p_start_date: trip.start_date, p_end_date: trip.end_date,
    p_items: items.map(item => ({ ...item })),
  })
  if (refreshError) return { error: refreshError.message, status: 500 }

  // The RPC computes quantities under the trip lock. This count is informational.
  const { count: rawMemberCount } = await supabase
    .from('trip_members')
    .select('id', { count: 'exact', head: true })
    .eq('trip_id', tripId)
  const memberCount = Math.max(1, rawMemberCount ?? 1)
  return { ok: true, itemCount: items.length, memberCount, nightCount }
}

export function tripNightCount(startDate: string, endDate: string): number {
  return tripNights(startDate, endDate)
}
