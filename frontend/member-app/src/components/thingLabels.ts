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

/** What a copy is, in one line, without what it cost. */
export function copyParts(copy: {
  kind: string
  edition: string | null
  region: string | null
  completeness: string | null
  condition: string | null
  grade_game?: string | null
  grade_box?: string | null
  grade_manual?: string | null
  graded_by?: string | null
  grade?: string | null
}) {
  const part = (label: string, grade?: string | null) =>
    grade ? `${label} ${(CONDITIONS[grade] || grade).toLowerCase()}` : null
  return [
    copy.kind === 'digital' ? 'Digital' : 'Physical',
    copy.edition,
    copy.region,
    copy.completeness ? COMPLETENESS[copy.completeness] || copy.completeness : null,
    copy.condition ? CONDITIONS[copy.condition] || copy.condition : null,
    part('game', copy.grade_game),
    part('box', copy.grade_box),
    part('manual', copy.grade_manual),
    copy.graded_by || copy.grade
      ? `graded ${[copy.graded_by, copy.grade].filter(Boolean).join(' ')}`
      : null,
  ].filter(Boolean) as string[]
}
