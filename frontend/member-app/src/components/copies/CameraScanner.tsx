import { useEffect, useRef, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { barcodeReader } from './barcodeReader'

/** The camera, until it has seen a barcode. Pictures stay on the device. */
export function CameraScanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void
  onClose: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const report = useRef(onCode)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    report.current = onCode
  })

  useEffect(() => {
    let live = true
    let stop = () => {}
    async function watch() {
      const reader = await barcodeReader()
      if (!live || !video.current) return
      stop = () => reader.reset()
      let last = ''
      await reader.decodeFromConstraints(
        { video: { facingMode: 'environment', width: { ideal: 1280 } } },
        video.current,
        (result) => {
          const code = result?.getText()
          if (!live || !code) return
          // A single look can be misread. Two that agree are not.
          if (code === last) {
            live = false
            report.current(code)
          }
          last = code
        },
      )
      if (!live) stop()
    }
    watch().catch((err: unknown) => {
      if (!live) return
      const name = err instanceof Error ? err.name : ''
      setProblem(
        name === 'NotAllowedError'
          ? 'The browser does not let this page use the camera. Allow it in the browser, or take a photo instead.'
          : 'No camera could be opened. Take a photo or type the digits instead.',
      )
    })
    return () => {
      live = false
      stop()
    }
  }, [])

  return (
    <div className="od-scan__camera">
      {problem ? (
        <p role="alert">{problem}</p>
      ) : (
        <>
          <video ref={video} muted playsInline aria-label="Camera" />
          <p>Hold the barcode in front of the camera.</p>
        </>
      )}
      <Button type="button" onClick={onClose}>
        Close the camera
      </Button>
    </div>
  )
}
