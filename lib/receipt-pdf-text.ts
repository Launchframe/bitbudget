/** PDF text extraction for receipt scan (testable / mockable). */
export async function extractReceiptPdfText(buffer: Buffer): Promise<string> {
  const { initReceiptPdfParseEnvironment } = await import("@/lib/pdfjs-server-globals")
  await initReceiptPdfParseEnvironment()
  const { PDFParse } = await import("pdf-parse")
  const parser = new PDFParse({ data: buffer })
  try {
    const textResult = await parser.getText()
    return textResult.text ?? ""
  } finally {
    await parser.destroy()
  }
}