import '../copies/copies.css'
import './sheets.css'

/** The button that opens a file, dressed like the buttons beside it. */
export function PickSheet({
  label,
  busy,
  onPick,
}: {
  label: string
  busy: boolean
  onPick: (file: File | undefined) => unknown
}) {
  return (
    <label className="od-cbtn od-copy-file">
      {label}
      <input
        type="file"
        accept=".csv,.tsv,.txt,text/csv"
        disabled={busy}
        onChange={(event) => {
          void onPick(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </label>
  )
}
