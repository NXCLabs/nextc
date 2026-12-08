// Embeds the NextC icon and Windows version info into the app executable using pure JS (resedit),
// so a Windows build can be produced on any OS without Wine/rcedit.
const fs = require('node:fs')
const path = require('node:path')
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return
  const ResEdit = require('resedit')
  const info = context.packager.appInfo
  const exe = path.join(context.appOutDir, `${info.productFilename}.exe`)
  const nt = ResEdit.NtExecutable.from(fs.readFileSync(exe))
  const res = ResEdit.NtExecutableResource.from(nt)
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '../build/icon.ico')))
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)
  const ids = groups.length ? groups.map(g => ({ id: g.id, lang: g.lang })) : [{ id: 1, lang: 1033 }]
  for (const g of ids) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map(i => i.data))
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty()
  const [maj, min, pat] = String(info.version).split('.').map(n => parseInt(n, 10) || 0)
  vi.setFileVersion(maj, min, pat, 0, 1033); vi.setProductVersion(maj, min, pat, 0, 1033)
  vi.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: info.productName, FileDescription: 'NextC - agentic coding environment', CompanyName: 'NextC', LegalCopyright: info.copyright || 'NextC', OriginalFilename: `${info.productFilename}.exe`, InternalName: info.productFilename })
  vi.outputToResourceEntries(res.entries)
  res.outputResource(nt)
  fs.writeFileSync(exe, Buffer.from(nt.generate()))
  console.log(`  • embedded icon and version info into ${path.basename(exe)}`)
}
