/** "Friday, January 2, 7:30 PM" in this device's own language and time zone. */
export const nightTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
