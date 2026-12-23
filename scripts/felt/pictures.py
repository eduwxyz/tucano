"""From the renders to the pictures the app loads. See README.md.

    python3 scripts/felt/pictures.py <folder> [where to write, instead of the app's assets]
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

out = Path(sys.argv[1]) / 'out'
assets = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).parents[2] / 'src/renderer/src/assets'
(assets / 'felt').mkdir(parents=True, exist_ok=True)


def read(path):
    return np.asarray(Image.open(path).convert('RGBA')).astype(float) / 255


def picture(color, alpha):
    return Image.fromarray((np.dstack([np.clip(color, 0, 1), alpha]) * 255).round().astype('uint8'), 'RGBA')


def fur(path):
    """The middle gray at one half, the deep shade at 0 and the lit tips at 1: what the app's dye expects of every body."""
    a = read(path)
    gray, alpha = a[..., 0], a[..., 3]
    low, middle, high = np.percentile(gray[alpha > .9], [2, 52, 99.3])
    even = np.where(gray < middle, (gray - low) / (middle - low) * .5, .5 + (gray - middle) / (high - middle) * .5)
    im = picture(np.dstack([even] * 3), alpha)
    # Less of the empty margin (FELT_SCALE in felt.ts is what this leaves).
    edge, far = int(im.width * .06), int(im.width * .94)
    im.crop((edge, edge, far, far)).resize((320, 320), Image.LANCZOS).save(assets / 'felt' / f'{path.stem}.webp', quality=72, method=6, alpha_quality=80)


def hat(path):
    """Brighter than it renders, so it reads at a sidebar's size; the white and the red each in their way."""
    a = read(path)
    color, alpha = a[..., :3], a[..., 3]
    white = np.clip(1 - (color.max(-1) - color.min(-1)) * 5, 0, 1)[..., None]
    rim = np.clip(color ** .42 * [1.05, 1.02, .97], 0, 1)
    cloth = np.clip(color ** np.array([.62, .86, .86]) * [1.12, 1.05, 1.0], 0, 1)
    im = picture(rim * white + cloth * (1 - white), alpha).crop((68, 96, 630, 522))
    # A little flatter, so it doesn't reach the row above.
    im.resize((224, 146), Image.LANCZOS).save(assets / 'santa-hat.webp', quality=84, method=6)


for path in sorted(out.glob('*.png')):
    (hat if path.stem == 'hat' else fur)(path)
    print('wrote', path.stem)
