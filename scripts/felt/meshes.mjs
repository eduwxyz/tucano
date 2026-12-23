// Each character's outline as a rounded 3D body, with the same volume open-bot-avatar gives it, for fur.py.
//
//   node scripts/felt/meshes.mjs <folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { examples } from 'open-bot-avatar'
import { FACE } from '../../src/shared/felt.ts'

// Not part of the package's public entries, so by path.
const LIBRARY = '../../node_modules/open-bot-avatar/dist'
const { buildVolume } = await import(`${LIBRARY}/volume.js`)
const { buildMesh } = await import(`${LIBRARY}/dom/fluffy/mesh.js`)

const folder = process.argv[2]
if (!folder) throw new Error('usage: node scripts/felt/meshes.mjs <folder>')
const gallery = JSON.parse(readFileSync(new URL('../../src/renderer/src/assets/bot-avatars.json', import.meta.url), 'utf8'))

const meshes = {}
for (const character of [FACE, ...examples, ...gallery]) {
  const mesh = buildMesh(buildVolume(character, 1), { cell: 1.05, sockets: false, roots: false })
  const vertices = []
  // Position, then normal: Blender makes its own normals.
  for (let i = 0; i < mesh.vertices.length; i += 6) vertices.push(...mesh.vertices.slice(i, i + 3))
  const { start, count } = mesh.coarse
  meshes[character.id] = { vertices: vertices.map((v) => Number(v.toFixed(2))), faces: [...mesh.indices.slice(start, start + count)] }
}
mkdirSync(folder, { recursive: true })
writeFileSync(join(folder, 'meshes.json'), JSON.stringify(meshes))
console.log(`${Object.keys(meshes).length} characters: ${Object.keys(meshes).join(' ')}`)
