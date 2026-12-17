// Generate resources at prebuild. Nine backgrounds share 81 vector foregrounds.
const fs = require('fs');
const path = require('path');
const art = require('../src/screens/iconLayers.json');
const backgrounds = require('../src/screens/iconBackgrounds.json');

const ids = Array.from({ length: 9 }, (_, index) => index);
const names = ids.flatMap(style => ids.flatMap(bg => ids.map(beak => `Tuca${style}${bg}${beak}`)));
const ns = 'xmlns:android="http://schemas.android.com/apk/res/android"';

function generate(res) {
  for (const folder of ['drawable', 'mipmap-anydpi-v26', 'mipmap']) {
    fs.mkdirSync(path.join(res, folder), { recursive: true });
  }
  for (const style of ids) {
    for (const beak of ids) {
      const foreground = 'tuca_face_' + style + beak;
      const paths = [...art['ArtBase' + style], ...art['ArtBeak' + beak], ...art['ArtExtra' + style]]
        .map(({ d, fill, opacity }) => `<path android:pathData="${d}" android:fillColor="${fill}" android:fillAlpha="${opacity}"/>`).join('\n');
      fs.writeFileSync(path.join(res, 'drawable', foreground + '.xml'),
        `<vector ${ns} android:width="108dp" android:height="108dp" android:viewportWidth="100" android:viewportHeight="100">${paths}</vector>`);
      for (const bg of ids) {
        const file = `tuca${style}${bg}${beak}.xml`;
        const fill = `<shape android:shape="rectangle"><solid android:color="${backgrounds[bg]}"/></shape>`;
        fs.writeFileSync(path.join(res, 'mipmap', file),
          `<layer-list ${ns}><item>${fill}</item><item android:drawable="@drawable/${foreground}"/></layer-list>`);
        fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', file),
          `<adaptive-icon ${ns}><background>${fill}</background><foreground><inset android:inset="18%" android:drawable="@drawable/${foreground}"/></foreground></adaptive-icon>`);
      }
    }
  }
}

module.exports = { names, generate };
