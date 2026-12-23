import type { TravelInput } from '@/lib/trip-brief'

export default function TravelFields({ value, onChange }: {
  value: TravelInput
  onChange: (value: TravelInput) => void
}) {
  return (
    <fieldset className="travel-fields">
      <legend>Meeting details</legend>
      <p>Optional · Use local time at the campsite. These details appear on the invitation.</p>
      <label>Meeting point
        <input value={value.meetingPoint} maxLength={160} placeholder="e.g. Main gate by reception"
          onChange={e => onChange({ ...value, meetingPoint: e.target.value })} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label>Arrival time
          <input type="time" value={value.arrivalTime}
            onChange={e => onChange({ ...value, arrivalTime: e.target.value })} />
        </label>
        <label>Departure time
          <input type="time" value={value.departureTime}
            onChange={e => onChange({ ...value, departureTime: e.target.value })} />
        </label>
      </div>
    </fieldset>
  )
}
