const build = await Bun.build({ entrypoints: ['scripts/studio-viewer.js'], target: 'browser', format: 'iife', minify: true })
if (!build.success) throw new AggregateError(build.logs)
await Bun.write('assets/studio/viewer.json', JSON.stringify({ script: await build.outputs[0].text() }))
await Bun.write('assets/studio/LICENSE', Bun.file('node_modules/three/LICENSE'))
