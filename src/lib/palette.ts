import { chroma, distance, labToRgb, PALETTE_SIZE, rgbToLab, toHex, type Lab } from './color.ts'

// Picks the colors of a picture: the ones that cover most of it, plus its most
// vivid one. The release's theme is built from these.
//
// The answer is always the same for the same pixels (nothing here is random),
// and it is always exactly `size` colors, most-used first.

export { PALETTE_SIZE }

// The pixels are first sorted into this many groups of similar colors.
const GROUPS = 12
const ROUNDS = 16
// Groups closer than this are one color to the eye, so they are joined.
const SAME_COLOR = 0.04
// A color needs at least this much of the picture. Smaller specks are mostly
// the blended pixels along an edge between two real colors.
const SMALLEST_SHARE = 0.01
// Below this a color is a grey, so it cannot be "the vivid one".
const GREY = 0.06

interface Group {
  lab: Lab
  // How much of the picture it covers, 0 to 1.
  share: number
}

// pixels: red, green, blue, alpha for each pixel in turn, as a canvas gives them.
export function extractPalette(pixels: ArrayLike<number>, size: number = PALETTE_SIZE): string[] {
  const points: number[] = []
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue // see-through
    const lab = rgbToLab(pixels[i], pixels[i + 1], pixels[i + 2])
    points.push(lab[0], lab[1], lab[2])
  }
  // A picture with nothing in it counts as black.
  if (points.length === 0) points.push(0, 0, 0)

  const chosen = choose(join(sortIntoGroups(points)), size)
  return chosen.map((group) => toHex(labToRgb(group.lab)))
}

// Sorts the pixels into groups of similar colors (k-means).
function sortIntoGroups(points: number[]): Group[] {
  const count = points.length / 3
  const centers: number[] = []
  const gap = (point: number, center: number) => {
    const p = point * 3
    const c = center * 3
    return (points[p] - centers[c]) ** 2 + (points[p + 1] - centers[c + 1]) ** 2 + (points[p + 2] - centers[c + 2]) ** 2
  }

  // Starting colors: the average of the picture, then again and again the
  // pixel that is least like every starting color so far.
  const sum = [0, 0, 0]
  for (let i = 0; i < points.length; i += 3) {
    sum[0] += points[i]
    sum[1] += points[i + 1]
    sum[2] += points[i + 2]
  }
  centers.push(sum[0] / count, sum[1] / count, sum[2] / count)
  const nearest = new Float64Array(count).fill(Infinity)
  while (centers.length / 3 < GROUPS) {
    const newest = centers.length / 3 - 1
    let farthest = 0
    for (let i = 0; i < count; i++) {
      nearest[i] = Math.min(nearest[i], gap(i, newest))
      if (nearest[i] > nearest[farthest]) farthest = i
    }
    if (nearest[farthest] < 1e-6) break // every color already has a group
    centers.push(points[farthest * 3], points[farthest * 3 + 1], points[farthest * 3 + 2])
  }

  // Put each pixel with its closest group, move each group to the average of
  // its pixels, and repeat until nothing moves.
  const groups = centers.length / 3
  const owner = new Int32Array(count).fill(-1)
  const sizes = new Float64Array(groups)
  for (let round = 0; round < ROUNDS; round++) {
    let moved = false
    for (let i = 0; i < count; i++) {
      let best = 0
      let bestGap = Infinity
      for (let g = 0; g < groups; g++) {
        const d = gap(i, g)
        if (d < bestGap) {
          bestGap = d
          best = g
        }
      }
      if (owner[i] !== best) {
        owner[i] = best
        moved = true
      }
    }
    if (!moved) break

    const totals = new Float64Array(groups * 3)
    sizes.fill(0)
    for (let i = 0; i < count; i++) {
      const g = owner[i]
      sizes[g] += 1
      totals[g * 3] += points[i * 3]
      totals[g * 3 + 1] += points[i * 3 + 1]
      totals[g * 3 + 2] += points[i * 3 + 2]
    }
    for (let g = 0; g < groups; g++) {
      if (sizes[g] === 0) continue
      centers[g * 3] = totals[g * 3] / sizes[g]
      centers[g * 3 + 1] = totals[g * 3 + 1] / sizes[g]
      centers[g * 3 + 2] = totals[g * 3 + 2] / sizes[g]
    }
  }

  const result: Group[] = []
  for (let g = 0; g < groups; g++) {
    if (sizes[g] > 0) result.push({ lab: [centers[g * 3], centers[g * 3 + 1], centers[g * 3 + 2]], share: sizes[g] / count })
  }
  return result
}

// Joins groups that look like the same color, closest pair first.
function join(groups: Group[]): Group[] {
  const list = [...groups]
  for (;;) {
    let pair: [number, number] | null = null
    let closest = SAME_COLOR
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const d = distance(list[i].lab, list[j].lab)
        if (d < closest) {
          closest = d
          pair = [i, j]
        }
      }
    }
    if (!pair) return list
    const [i, j] = pair
    const one = list[i]
    const other = list[j]
    const share = one.share + other.share
    const mix = (k: 0 | 1 | 2) => (one.lab[k] * one.share + other.lab[k] * other.share) / share
    list[i] = { lab: [mix(0), mix(1), mix(2)], share }
    list.splice(j, 1)
  }
}

function choose(groups: Group[], size: number): Group[] {
  const byShare = [...groups].sort((one, other) => other.share - one.share)
  const chosen: Group[] = [byShare[0]]
  const farFromChosen = (group: Group, gap: number) => chosen.every((other) => distance(group.lab, other.lab) >= gap)

  // The most vivid color makes the best accent, so it is kept even when it
  // covers only a little of the picture.
  const vividness = (group: Group) => chroma(group.lab) * Math.sqrt(Math.min(group.share, 0.05) / 0.05)
  const vivid = byShare
    .filter((group) => group.share >= SMALLEST_SHARE && chroma(group.lab) >= GREY)
    .sort((one, other) => vividness(other) - vividness(one))[0]
  if (vivid && chosen.length < size && farFromChosen(vivid, 0.08)) chosen.push(vivid)

  // Then the most-used colors, first only ones that differ a lot from those
  // already chosen, then (if there is room left) ones that differ less.
  for (const gap of [0.14, 0.09, 0.05]) {
    for (const group of byShare) {
      if (chosen.length >= size) break
      if (group.share >= SMALLEST_SHARE && !chosen.includes(group) && farFromChosen(group, gap)) chosen.push(group)
    }
  }

  // A picture with fewer colors than that (a plain logo, say) gets lighter
  // and darker shades of its main color.
  const main = byShare[0].lab
  for (const step of [0.16, -0.16, 0.32, -0.32, 0.48, -0.48, 0.64, -0.64, 0.8, -0.8]) {
    if (chosen.length >= size) break
    const lightness = main[0] + step
    if (lightness < 0.06 || lightness > 0.97) continue
    const shade: Group = { lab: [lightness, main[1], main[2]], share: 0 }
    if (farFromChosen(shade, 0.05)) chosen.push(shade)
  }
  // Cannot normally happen, but the answer must always be `size` colors.
  while (chosen.length < size) chosen.push({ lab: [0.15 + 0.14 * chosen.length, 0, 0], share: 0 })

  return chosen.sort((one, other) => other.share - one.share).slice(0, size)
}
