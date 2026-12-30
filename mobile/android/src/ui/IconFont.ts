import createIconSet from '@expo/vector-icons/createIconSet';
import { roundGlyphs } from '../generated/icons';

/**
 * Compose's `Icons.Rounded`: Google's Material Icons Round font, the same glyphs the Kotlin draws
 * (not `@expo/vector-icons/MaterialIcons`, the filled set, whose corners are square). Its own file
 * so Theme (which loads the font) and Design (which draws it) don't import each other.
 */
export const MaterialIconsRound = createIconSet(roundGlyphs, 'MaterialIconsRound', require('../../assets/fonts/MaterialIconsRound.otf'));
