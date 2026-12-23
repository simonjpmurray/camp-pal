export interface TravelInput {
  arrivalTime: string
  departureTime: string
  meetingPoint: string
}

export function travelDetails(input: TravelInput & { startDate: string; endDate: string }) {
  const { arrivalTime, departureTime, meetingPoint, startDate, endDate } = input
  for (const time of [arrivalTime, departureTime]) {
    if (typeof time !== 'string' || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
      return { error: 'Use a valid local time or leave the time blank.' } as const
    }
  }
  if (arrivalTime && departureTime && startDate === endDate && departureTime <= arrivalTime) {
    return { error: 'Departure must be after arrival for a same-day trip.' } as const
  }
  if (typeof meetingPoint !== 'string' || meetingPoint.trim().length > 160) {
    return { error: 'Use up to 160 characters for the meeting point.' } as const
  }
  return { fields: {
    meeting_point: meetingPoint.trim() || null,
    arrival_time: arrivalTime || null,
    departure_time: departureTime || null,
  } } as const
}

// Always navigate within CampFire, even for an invite pasted from another device.
export function inviteCode(value: string) {
  const match = value.trim().match(/^(?:(?:https?:\/\/[^/\s]+)?\/?join\/)?([a-zA-Z0-9_-]{1,128})\/?(?:[?#]\S*)?$/)
  return match?.[1] ?? null
}
