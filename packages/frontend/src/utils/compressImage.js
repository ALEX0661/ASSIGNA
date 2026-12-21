/**
 * Client-side logo resizer/compressor.
 * Resizes any uploaded PNG/JPG/WebP logo to max 160x160 so it stays ~15–40 KB
 * as a Base64 data URL and fits effortlessly inside a Firestore document
 * without requiring Firebase Cloud Storage / Blaze billing.
 */
export function compressLogoImage(file, maxSize = 160) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('Please select a PNG, JPG, or WebP image.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read image file.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Invalid image file.'))
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.clearRect(0, 0, w, h)
        ctx.drawImage(img, 0, 0, w, h)
        let out = canvas.toDataURL('image/webp', 0.88)
        if (!out.startsWith('data:image/webp')) {
          out = canvas.toDataURL('image/png')
        }
        resolve(out)
      }
      img.src = String(reader.result || '')
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Center-crops any uploaded photo to a crisp square (default 128x128 WebP, ~8-15 KB)
 * for circular faculty profile avatars stored directly in Firestore.
 */
export function compressAvatarImage(file, size = 256) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith('image/')) {
      reject(new Error('Please select a PNG, JPG, or WebP image.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read image file.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Invalid image file.'))
      img.onload = () => {
        const side = Math.min(img.width, img.height)
        const sx = Math.floor((img.width - side) / 2)
        const sy = Math.floor((img.height - side) / 2)
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        ctx.clearRect(0, 0, size, size)
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
        let out = canvas.toDataURL('image/webp', 0.82)
        if (!out.startsWith('data:image/webp')) {
          out = canvas.toDataURL('image/jpeg', 0.82)
        }
        resolve(out)
      }
      img.src = String(reader.result || '')
    }
    reader.readAsDataURL(file)
  })
}
