export interface GifEncoderLibrary {
  GIFEncoder(): {
    writeFrame(indices: Uint8Array, width: number, height: number, options: { palette?: number[][]; delay: number; repeat: number }): void
    finish(): void
    bytes(): Uint8Array
  }
  quantize(data: Uint8Array, count: number): number[][]
  applyPalette(data: Uint8Array, palette: number[][]): Uint8Array
}
