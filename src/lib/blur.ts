// Blurs a picture's pixels in place.
//
// Each pass replaces every pixel with the average of its neighbours up to
// `radius` pixels away. Three passes come out very close to a real (Gaussian)
// blur. It is done by hand because the canvas blur filter is missing in some
// versions of Safari, and the blurred cover must look the same everywhere.
//
// pixels: red, green, blue, alpha for each pixel in turn, as a canvas gives them.
export function blurPixels(pixels: Uint8ClampedArray, width: number, height: number, radius: number, passes: number = 3): void {
  if (radius < 1 || width < 1 || height < 1 || pixels.length < width * height * 4) return
  const span = radius * 2 + 1
  const one = Float64Array.from(pixels)
  const other = new Float64Array(one.length)

  for (let pass = 0; pass < passes; pass++) {
    // Along each row: one -> other. Past an edge, the edge pixel repeats.
    for (let y = 0; y < height; y++) {
      for (let channel = 0; channel < 4; channel++) {
        const start = y * width * 4 + channel
        let sum = 0
        for (let i = -radius; i <= radius; i++) sum += one[start + Math.min(width - 1, Math.max(0, i)) * 4]
        for (let x = 0; x < width; x++) {
          other[start + x * 4] = sum / span
          sum += one[start + Math.min(width - 1, x + radius + 1) * 4] - one[start + Math.max(0, x - radius) * 4]
        }
      }
    }
    // Down each column: other -> one.
    const row = width * 4
    for (let x = 0; x < width; x++) {
      for (let channel = 0; channel < 4; channel++) {
        const start = x * 4 + channel
        let sum = 0
        for (let i = -radius; i <= radius; i++) sum += other[start + Math.min(height - 1, Math.max(0, i)) * row]
        for (let y = 0; y < height; y++) {
          one[start + y * row] = sum / span
          sum += other[start + Math.min(height - 1, y + radius + 1) * row] - other[start + Math.max(0, y - radius) * row]
        }
      }
    }
  }

  for (let i = 0; i < one.length; i++) pixels[i] = Math.round(one[i])
}
