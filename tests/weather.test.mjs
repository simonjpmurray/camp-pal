import test from 'node:test'
import assert from 'node:assert/strict'
import { campsiteDate, fetchWeather, remainingForecast } from '../lib/weather.ts'
import { generatePackingList } from '../lib/packing.ts'

test('day two uses remaining campsite days and recomputes packing advice at local midnight', () => {
  const now = new Date('2026-07-02T03:00:00Z')
  assert.equal(campsiteDate('America/Los_Angeles', now), '2026-07-01')
  assert.equal(campsiteDate('Pacific/Auckland', now), '2026-07-02')
  const days = [1, 2, 3].map(i => ({
    date: '2026-07-0' + i, tempMin: i, tempMax: i + 10, precipitationSum: i,
    precipitationProbabilityMax: i === 1 ? 100 : 80, windspeedMax: 10,
  }))
  const data = remainingForecast({ timezone: 'Pacific/Auckland', days }, '2026-07-01', '2026-07-03', now)
  assert.equal(data.totalPrecipitation, 5)
  assert.equal(data.tempMinOverall, 2)
  assert.equal(data.maxPrecipProbability, 80)
  assert.ok(generatePackingList(data).some(item => /rain/i.test(item.name) && item.weather_highlight === 'red'))
  assert.equal(remainingForecast({ timezone: 'invalid', days }, '2026-07-01', '2026-07-03', now), null)
})

test('provider local window clips past and far future dates', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const params = new URL(url).searchParams
    assert.equal(params.get('timezone'), 'auto')
    assert.equal(params.get('forecast_days'), '16')
    assert.equal(params.has('start_date'), false)
    const daily = { time: ['2026-07-02', '2026-07-03'] }
    for (const field of params.get('daily').split(',')) daily[field] = [1, 2]
    return Response.json({ timezone: 'Europe/Dublin', daily })
  })
  for (const [start, end, expected] of [[1, 1, []], [1, 2, [2]], [3, 5, [3]], [4, 5, []]]) {
    const result = await fetchWeather(53, -8, '2026-07-0' + start, '2026-07-0' + end)
    assert.deepEqual(result.days.map(day => Number(day.date.slice(-2))), expected)
  }
})
