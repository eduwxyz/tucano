// The Dock's icon on a Mac: the toucan, or Tuco for whoever picked him (Settings.tucoMascot), with
// the hat or without it (shared/holiday.ts). Files in build/, which package.json ships with the app.
export const dockIconFile = (tuco: boolean, hat: boolean): string =>
  tuco ? (hat ? 'icon-tuco-natal.png' : 'icon-tuco.png') : hat ? 'icon-natal.png' : 'icon.png'
