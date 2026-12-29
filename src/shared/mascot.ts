// The app's icon while it runs: the toucan, or Tuco for whoever picked him (Settings.tucoMascot), with
// the hat (in a Mac's Dock, shared/holiday.ts) or without it. Files in build/, which package.json ships with the app.
export const appIconFile = (tuco: boolean, hat: boolean): string =>
  tuco ? (hat ? 'icon-tuco-natal.png' : 'icon-tuco.png') : hat ? 'icon-natal.png' : 'icon.png'
