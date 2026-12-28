import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { showToast } from '../utils/toast'

/** The card drawn at twice its size as a PNG, which every phone and chat app can show. */
async function drawPng(url: string): Promise<Blob> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth * 2
  canvas.height = image.naturalHeight * 2
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'),
  )
}

/** Hands a recap picture to the device: its share sheet where there is one, else a download. */
export function SaveCardButton({ url, name }: { url: string; name: string }) {
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    try {
      const file = new File([await drawPng(url)], `${name}.png`, { type: 'image/png' })
      if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] })
        return
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
    } catch (err) {
      // Closing the share sheet is not a failure.
      if ((err as Error)?.name !== 'AbortError') showToast('Could not make the picture.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button type="button" disabled={busy} onClick={() => void save()}>
      Save as picture
    </Button>
  )
}
