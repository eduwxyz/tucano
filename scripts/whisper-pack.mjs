// Every electron-builder entry point, including --dir and the release jobs. Use the
// target's platform and architecture, which needn't be those of the build machine.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Arch } from 'electron-builder'
import { whisperFor, whisperProblem } from './whisper.mjs'

export function beforePack({ packager, arch }) {
  const os = packager.platform.buildConfigurationKey
  const want = whisperFor(os, Arch[arch])
  const problem = whisperProblem(join(packager.projectDir, 'build', 'whisper', want.target), want)
  if (problem) throw new Error(`${problem}. Run node scripts/whisper.mjs ${os} ${Arch[arch]} before packaging.`)
}

// extraResources can silently skip a missing source. Check the copy before signing.
export function afterPack({ packager, arch, appOutDir }) {
  const { target, files } = whisperFor(packager.platform.buildConfigurationKey, Arch[arch])
  const dir = join(packager.getResourcesDir(appOutDir), 'whisper')
  const problem = whisperProblem(dir, { files })
  if (problem) throw new Error(problem)
  for (const name of files) {
    const source = join(packager.projectDir, 'build', 'whisper', target, name)
    if (!readFileSync(join(dir, name)).equals(readFileSync(source))) throw new Error(`Packaged whisper-cli differs from ${source}`)
  }
}
