export interface DayForecast {
  date: string
  tempMax: number
  tempMin: number
  precipitationSum: number
  precipitationProbabilityMax: number
  windspeedMax: number
  weatherCode: number
}

export interface Forecast {
  timezone?: string
  days: DayForecast[]
  tempMaxOverall: number
  tempMinOverall: number
  maxPrecipProbability: number
  totalPrecipitation: number
  maxWindspeed: number
}

export function summarizeForecast(days: DayForecast[], timezone?: string): Forecast {
  return {
    days, timezone,
    tempMaxOverall: days.length ? Math.max(...days.map(d => d.tempMax)) : 0,
    tempMinOverall: days.length ? Math.min(...days.map(d => d.tempMin)) : 0,
    maxPrecipProbability: days.length ? Math.max(...days.map(d => d.precipitationProbabilityMax)) : 0,
    totalPrecipitation: days.reduce((sum, d) => sum + d.precipitationSum, 0),
    maxWindspeed: days.length ? Math.max(...days.map(d => d.windspeedMax)) : 0,
  }
}

export function campsiteDate(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function remainingForecast(forecast: Forecast, start: string, end: string, now = new Date()): Forecast | null {
  // Old cache entries lack campsite timezone metadata; refetch rather than use UTC.
  if (!forecast.timezone || !Array.isArray(forecast.days)) return null
  let today: string
  try { today = campsiteDate(forecast.timezone, now) } catch { return null }
  return summarizeForecast(forecast.days.filter(day => day?.date >= start && day.date >= today && day.date <= end), forecast.timezone)
}

// WMO weather code → description
function describeCode(code: number): string {
  if (code === 0) return 'Clear sky'
  if (code <= 3) return 'Partly cloudy'
  if (code <= 49) return 'Fog'
  if (code <= 59) return 'Drizzle'
  if (code <= 69) return 'Rain'
  if (code <= 79) return 'Snow'
  if (code <= 82) return 'Rain showers'
  if (code <= 86) return 'Snow showers'
  if (code <= 99) return 'Thunderstorm'
  return 'Unknown'
}

export async function fetchWeather(lat: number, lng: number, startDate: string, endDate: string): Promise<Forecast> {
  const params = new URLSearchParams({
    latitude: lat.toString(),
    longitude: lng.toString(),
    daily: [
      'temperature_2m_max',
      'temperature_2m_min',
      'precipitation_sum',
      'precipitation_probability_max',
      'windspeed_10m_max',
      'weathercode',
    ].join(','),
    timezone: 'auto',
    // Let the provider resolve the campsite's local date and supported window.
    // Sending the original trip start fails for ongoing trips.
    forecast_days: '16',
    temperature_unit: 'celsius',
    windspeed_unit: 'kmh',
    precipitation_unit: 'mm',
  })

  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new Error('Weather fetch failed')

  const json = await res.json()
  const d = json.daily

  if (!Array.isArray(d?.time) || !d.time.length || !json.timezone) throw new Error('Empty forecast')
  const days: DayForecast[] = d.time.map((date: string, i: number) => ({
    date,
    tempMax: d.temperature_2m_max[i],
    tempMin: d.temperature_2m_min[i],
    precipitationSum: d.precipitation_sum[i] ?? 0,
    precipitationProbabilityMax: d.precipitation_probability_max[i] ?? 0,
    windspeedMax: d.windspeed_10m_max[i] ?? 0,
    weatherCode: d.weathercode[i],
  }))

  return summarizeForecast(days.filter(day => day.date >= startDate && day.date <= endDate), json.timezone)
}

export { describeCode }
