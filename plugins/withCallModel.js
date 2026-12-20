const { withDangerousMod } = require('expo/config-plugins')
const { createHash } = require('node:crypto')
const { existsSync, readFileSync, renameSync, copyFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')
const { tmpdir } = require('node:os')

// Bundle the verified model at build time. A call never needs a model download.
module.exports = config => withDangerousMod(config, ['ios', async config => {
  const sha = '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898'
  const cached = join(tmpdir(), 'hanasand-' + sha)
  const valid = path => existsSync(path) && createHash('sha256').update(readFileSync(path)).digest('hex') === sha
  if (!valid(cached)) {
    const path = cached + '.' + process.pid
    execFileSync('curl', ['-fsSL', '--retry', '3', '--max-time', '150', 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin', '-o', path])
    if (!valid(path)) throw new Error('Unexpected call model checksum')
    renameSync(path, cached)
  }
  copyFileSync(cached, join(config.modRequest.projectRoot, 'modules/hanasand-call/ios/call-base.bin'))
  return config
}])
