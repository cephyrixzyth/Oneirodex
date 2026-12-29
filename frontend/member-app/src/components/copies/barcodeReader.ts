/** The barcode reader, loaded when somebody scans. It works in the browser; no picture is sent. */
export async function barcodeReader() {
  const { BarcodeFormat, BrowserMultiFormatReader, DecodeHintType } = await import('@zxing/library')
  return new BrowserMultiFormatReader(
    new Map<number, unknown>([
      [
        DecodeHintType.POSSIBLE_FORMATS,
        [BarcodeFormat.EAN_13, BarcodeFormat.UPC_A, BarcodeFormat.EAN_8, BarcodeFormat.UPC_E],
      ],
      [DecodeHintType.TRY_HARDER, true],
    ]) as never,
    300,
  )
}

/** The barcode in a photo, or null when there is none to be read. */
export async function readPhoto(file: File): Promise<string | null> {
  const reader = await barcodeReader()
  const url = URL.createObjectURL(file)
  try {
    return (await reader.decodeFromImageUrl(url)).getText()
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
