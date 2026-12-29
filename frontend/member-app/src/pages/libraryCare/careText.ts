const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export const dayText = (iso: string) => DAY.format(new Date(iso))

export function sizeText(bytes: number) {
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(gb < 10 ? 1 : 0)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`
}
