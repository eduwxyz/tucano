// Tuco on a Linux desktop's bar. Many draw a running app with the icon its launcher (a .desktop file) names,
// and give a window no way to bring its own (GNOME and COSMIC on Wayland). So while he is on, the person's own
// folder, which every desktop reads first, has a copy of the installed launcher that shows a picture the app
// keeps in its data folder.
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const read = (path: string): string | undefined => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

// The person's launcher called name, and the installed one it stands for.
export function launchersOf(name: string, home = homedir(), env: NodeJS.ProcessEnv = process.env): { own: string; installed?: string } {
  const at = (dir: string): string => join(dir, 'applications', `${name}.desktop`)
  return { own: at(env['XDG_DATA_HOME'] || join(home, '.local/share')), installed: (env['XDG_DATA_DIRS'] || '/usr/local/share:/usr/share').split(':').filter(Boolean).map(at).find(existsSync) }
}

// The installed launcher with another picture. TryExec: with the app uninstalled, desktops leave it out.
export function launcherWith(entry: string, icon: string, exec: string): string {
  const lines = entry.split('\n').filter((line) => !/^TryExec\s*=/.test(line))
  return lines.map((line) => (/^Icon\s*=/.test(line) ? `Icon=${icon}\nTryExec=${exec}` : line)).join('\n')
}

// picture: what it shows now; kept: where it is kept. Nothing is written for whoever never turned him on, nor
// over a launcher of the person's own. kept stays when he is turned off, with the toucan: a desktop may go on
// with the launcher it read at login (COSMIC does), and would show nothing without it.
export function setLauncherIcon({ own, installed }: { own: string; installed?: string }, picture: string, kept: string, exec: string, on: boolean): void {
  if (!on && !existsSync(kept)) return
  try {
    if (!existsSync(kept) || !readFileSync(kept).equals(readFileSync(picture))) {
      copyFileSync(picture, `${kept}.new`)
      renameSync(`${kept}.new`, kept) // whole at every moment: a desktop may be reading it
    }
    const had = read(own)
    const entry = installed && read(installed)
    if (!entry || (had !== undefined && !had.split('\n').includes(`Icon=${kept}`))) return
    if (!on) {
      if (had !== undefined) unlinkSync(own)
      return
    }
    const wanted = launcherWith(entry, kept, exec)
    if (had === wanted) return
    mkdirSync(dirname(own), { recursive: true })
    writeFileSync(own, wanted)
  } catch { /* The icon stays as it was. */ }
}
