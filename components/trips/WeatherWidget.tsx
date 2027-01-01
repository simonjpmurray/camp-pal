'use client'

import { useEffect, useState } from 'react'
import type { ForecastResult } from '@/lib/trip-packing'
import { format } from 'date-fns'
import { CloudRain, Sun, Cloud, CloudSnow, Wind, Droplets } from 'lucide-react'

function WeatherIcon({ code, className }: { code: number; className?: string }) {
  if (code >= 70 && code <= 79) return <CloudSnow className={className} />
  if (code >= 50 || (code >= 80 && code <= 82)) return <CloudRain className={className} />
  if (code <= 3) return code === 0 ? <Sun className={className} /> : <Cloud className={className} />
  return <Cloud className={className} />
}

export default function WeatherWidget({ tripId }: { tripId: string }) {
  const [forecast, setForecast] = useState<ForecastResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/trips/${tripId}/weather`, { signal: controller.signal })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => { setError(''); setForecast(d); setLoading(false) })
      .catch(() => { if (controller.signal.aborted) return; setError('Could not load forecast'); setLoading(false) })
    return () => controller.abort()
  }, [tripId])

  if (loading) return <div className="text-sm text-stone-400 animate-pulse">Loading forecast…</div>
  if (error) return <div className="text-sm text-stone-400">{error}</div>
  if (!forecast?.forecast) return <div className="text-sm">{forecast?.status === 'outside-window' ? 'Trip dates are outside the forecast window. Packing uses baseline advice.' : 'Forecast unavailable. Packing uses baseline advice.'}</div>
  const data = forecast.forecast

  return (
    <div>
      <p className="text-sm mb-3">{forecast.status === 'stale' ? 'Stale forecast' : 'Current forecast'}{forecast.partial && ' (partial)'} · {forecast.startDate} – {forecast.endDate}{forecast.fetchedAt ? ` · Updated ${new Date(forecast.fetchedAt).toLocaleString()}` : ''}</p>
      {/* Summary */}
      <div className="flex gap-4 text-sm text-stone-600 mb-4">
        <span className="flex items-center gap-1">
          <Droplets className="w-3.5 h-3.5 text-blue-400" />
          Up to {Math.round(data.maxPrecipProbability)}% rain
        </span>
        <span className="flex items-center gap-1">
          <Wind className="w-3.5 h-3.5 text-stone-400" />
          Up to {Math.round(data.maxWindspeed)} km/h
        </span>
      </div>

      {/* Day-by-day */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {data.days.map(day => (
          <div key={day.date} className="flex flex-col items-center gap-1.5 min-w-[52px]">
            <span className="text-xs text-stone-400 font-medium">
              {format(new Date(day.date + 'T12:00:00'), 'EEE')}
            </span>
            <WeatherIcon code={day.weatherCode} className="w-5 h-5 text-stone-500" />
            <span className="text-xs font-semibold text-stone-800">{Math.round(day.tempMax)}°</span>
            <span className="text-xs text-stone-400">{Math.round(day.tempMin)}°</span>
            {day.precipitationProbabilityMax > 30 && (
              <span className="text-xs text-blue-500 font-medium">{Math.round(day.precipitationProbabilityMax)}%</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
