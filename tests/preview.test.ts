import assert from 'node:assert/strict'
import {
  extractSessionPreviewUrls,
  isAllowedSessionPreviewNavigation,
  isLoopbackPreviewUrl,
  normalizeSessionPreviewUrl
} from '../src/shared/preview'

const urls = extractSessionPreviewUrls([
  'Local: http://localhost:5173/',
  'Network: http://192.168.1.12:5173/',
  'Listening on 0.0.0.0:3000',
  'http://localhost:5173/about'
].join('\n'))

assert.deepEqual(urls, [
  'http://localhost:5173/',
  'http://localhost:3000/'
])
assert.equal(normalizeSessionPreviewUrl('https://localhost:8443/app'), 'https://localhost:8443/app')
assert.equal(normalizeSessionPreviewUrl('https://example.com'), null)
assert.equal(normalizeSessionPreviewUrl('http://localhost:65536'), null)

const origins = new Set(['http://localhost:5173'])
assert.equal(isAllowedSessionPreviewNavigation('http://localhost:5173/nested', origins), true)
assert.equal(isAllowedSessionPreviewNavigation('http://localhost:3000', origins), false)
assert.equal(isAllowedSessionPreviewNavigation('https://example.com', origins), false)
assert.equal(isLoopbackPreviewUrl('http://127.0.0.1:8080'), true)
assert.equal(isLoopbackPreviewUrl('http://0.0.0.0:8080'), false)

console.log('  ✓ session preview URL detection and navigation restrictions')
