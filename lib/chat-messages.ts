export function mergeMessages<T extends { id: string; created_at: string }>(current: T[], incoming: T[]): T[] {
  const messages = new Map(current.map(message => [message.id, message]))
  incoming.forEach(message => messages.set(message.id, message))
  return [...messages.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
}
