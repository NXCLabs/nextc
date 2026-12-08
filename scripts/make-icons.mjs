// Rasterises build/logo.svg into every icon the app and installers need.
import sharp from 'sharp'
import png2icons from 'png2icons'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const svg = readFileSync('build/logo.svg')
mkdirSync('build', { recursive: true })
const glyph = size => sharp(svg, { density: Math.ceil((size / 512) * 72 * 4) }).resize(size, size).png().toBuffer()
async function tile(size, margin, glyphRatio) {
  const inner = Math.round(size * (1 - margin * 2)), r = Math.round(inner * 0.2237)
  const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${inner}" height="${inner}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#202020"/><stop offset="1" stop-color="#121212"/></linearGradient></defs><rect x="1" y="1" width="${inner - 2}" height="${inner - 2}" rx="${r}" fill="url(#g)" stroke="#3a3a3a" stroke-width="2"/></svg>`)
  const g = await glyph(Math.round(inner * glyphRatio))
  const tileBuf = await sharp(bg).composite([{ input: g, gravity: 'centre' }]).png().toBuffer()
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: tileBuf, gravity: 'centre' }]).png().toBuffer()
}
const mac = await tile(1024, 0.098, 0.62)   // macOS: transparent margin around the squircle
const win = await tile(512, 0.02, 0.66)     // Windows / Linux / in-app window icon
writeFileSync('build/icon.png', mac)
writeFileSync('build/icon-win.png', win)
writeFileSync('build/icon.icns', png2icons.createICNS(mac, png2icons.BICUBIC, 0))
writeFileSync('build/icon.ico', png2icons.createICO(win, png2icons.BICUBIC, 0, false, true))
writeFileSync('build/logo-white-512.png', await glyph(512))
console.log('icons written')
