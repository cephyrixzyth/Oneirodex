/** Words for what a member records about a copy or a piece of hardware. */
export const CONDITIONS: Record<string, string> = {
  sealed: 'Sealed',
  mint: 'Mint',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
}

export const COMPLETENESS: Record<string, string> = {
  cib: 'Complete in box',
  boxed: 'Boxed, no manual',
  loose: 'Loose',
  manual: 'Manual only',
}

export function money(amount: string | null | undefined, currency: string | null | undefined) {
  return amount ? `${amount}${currency ? ` ${currency}` : ''}` : null
}
