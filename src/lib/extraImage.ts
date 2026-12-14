import { photoSize } from './extraInfo.ts'

// Makes a picked picture ready to be one of an extra's photos: a JPEG whose
// longer side is 1600 pixels at most. This happens in the admin's browser, so
// a photo straight from a phone camera does not use up the storage.

const CANNOT_OPEN = 'This file could not be opened as a picture. Pick a JPG, PNG or WebP file.'
const CANNOT_PREPARE = 'This picture could not be made ready. Try once more, or pick a smaller one.'
const BIGGEST_FILE = 40 * 1024 * 1024

function openPicture(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(CANNOT_OPEN))
    }
    image.src = url
  })
}

export async function preparePhoto(file: Blob): Promise<Blob> {
  if (file.size > BIGGEST_FILE) throw new Error('That picture is too big (over 40 MB). Pick a smaller one.')
  const image = await openPicture(file)
  if (image.naturalWidth < 1 || image.naturalHeight < 1) throw new Error(CANNOT_OPEN)
  const size = photoSize(image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error(CANNOT_PREPARE)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  // A see-through picture gets a black ground, as on the screens it is shown on.
  context.fillStyle = '#000'
  context.fillRect(0, 0, size.width, size.height)
  try {
    context.drawImage(image, 0, 0, size.width, size.height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(CANNOT_PREPARE))), 'image/jpeg', 0.86)
    })
  } catch {
    // A canvas can fail on a phone that is short of memory.
    throw new Error(CANNOT_PREPARE)
  } finally {
    canvas.width = canvas.height = 0
  }
}
