const { withDangerousMod } = require('expo/config-plugins')
const { createHash } = require('node:crypto')
const { existsSync, readFileSync, renameSync, copyFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { join } = require('node:path')
const { tmpdir } = require('node:os')

// Bundle the verified model at build time. A call never needs a model download.
module.exports = config => withDangerousMod(config, ['ios', async config => {
  const sha = '818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7'
  const cached = join(tmpdir(), 'hanasand-' + sha)
  const valid = path => existsSync(path) && createHash('sha256').update(readFileSync(path)).digest('hex') === sha
  if (!valid(cached)) {
    const path = cached + '.' + process.pid
    execFileSync('curl', ['-fsSL', '--retry', '3', '--max-time', '150', 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny-q5_1.bin', '-o', path])
    if (!valid(path)) throw new Error('Unexpected call model checksum')
    renameSync(path, cached)
  }
  copyFileSync(cached, join(config.modRequest.projectRoot, 'modules/hanasand-call/ios/call-base.bin'))
  return config
}])
