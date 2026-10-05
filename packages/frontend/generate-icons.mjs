import sharp from 'sharp'

const SIZE = 512
const LOGO = 100 // logo box inside the safe zone
const BG = '#ecf8ee' // pale green; use '#ffffff' for plain white

const logo = await sharp('public/icon-512.png')
  .trim() // cut the transparent padding so centering is based on the visible logo
  .resize(LOGO, LOGO, { fit: 'inside' })
  .toBuffer()

await sharp({
  create: { width: SIZE, height: SIZE, channels: 4, background: BG },
})
  .composite([{ input: logo, gravity: 'center' }])
  .png()
  .toFile('public/icon-maskable-512.png')

console.log('done')