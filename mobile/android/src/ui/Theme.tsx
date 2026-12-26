import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { PixelRatio, Platform, useColorScheme, type TextStyle, type ViewStyle } from 'react-native';
import { useFonts } from 'expo-font';
import {
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  Nunito_900Black,
} from '@expo-google-fonts/nunito';
import { DEFAULT_SKIN, skinColors, type Skin, type SkinArt } from '../core/Skins';
import { MaterialIconsRound } from './IconFont';

/** A color as the app draws it: "#rrggbb", or "rgba(…)" once it has an alpha. */
export type Color = string;

/** Kotlin's `FontWeight.X`, lower-case: Normal, Medium, SemiBold, Bold, ExtraBold, Black. */
export type Weight = 'normal' | 'medium' | 'semibold' | 'bold' | 'extrabold' | 'black';

const agentHex: Record<string, number> = {
  sky: 0x3b9eea, indigo: 0x5b6cf0, violet: 0x8b5cf6, rose: 0xe5557a,
  amber: 0xe3a008, green: 0x22a35a, teal: 0x14a3a3, graphite: 0x5d6470,
};

const hex6 = (v: number): Color => '#' + (v & 0xffffff).toString(16).padStart(6, '0');

function rgbOf(c: Color): [number, number, number, number] {
  if (c.startsWith('#')) {
    const h = c.slice(1);
    if (h.length === 3) return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1];
    const v = parseInt(h.slice(0, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff, a];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((x) => parseFloat(x.trim()));
    return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, p[3] ?? 1];
  }
  if (c === 'transparent') return [0, 0, 0, 0];
  return [255, 255, 255, 1];
}

const rgba = (r: number, g: number, b: number, a: number): Color =>
  a >= 1 ? '#' + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('') : `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${+a.toFixed(3)})`;

/** Kotlin's `color.copy(alpha = a)`: the same color, at that alpha. */
export function alpha(color: Color, a: number): Color {
  const [r, g, b] = rgbOf(color);
  return rgba(r, g, b, a);
}

/** Compose's `lerp(a, b, f)`: the color a fraction of the way from one to the other. */
export function lerp(from: Color, to: Color, f: number): Color {
  const a = rgbOf(from);
  const b = rgbOf(to);
  return rgba(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f);
}

function toHSV(c: Color): [number, number, number] {
  const [r0, g0, b0] = rgbOf(c);
  const r = r0 / 255, g = g0 / 255, b = b0 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return [h, max === 0 ? 0 : d / max, max];
}

function fromHSV(h: number, s: number, v: number): Color {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return rgba((r + m) * 255, (g + m) * 255, (b + m) * 255, 1);
}

/** The eight colors an agent can have (ui.tsx HEX), or its own #rrggbb. */
function agent(name: string | null | undefined, custom: string | null = null): Color {
  if (custom != null && custom.startsWith('#') && custom.length === 7) {
    const v = parseInt(custom.slice(1), 16);
    if (!Number.isNaN(v)) return hex6(v);
  }
  return hex6(agentHex[name ?? ''] ?? 0x5d6470);
}

/** One of the eight colors as #rrggbb, the way a drawn character takes it. */
function hex(name: string | null | undefined): string {
  return hex6(agentHex[name ?? ''] ?? 0x5d6470);
}

/** White on a strong color, a dark ink on a light one. */
function ink(onHex: string): Color {
  const h = onHex.startsWith('#') ? onHex.slice(1) : onHex;
  if (!/^[0-9a-fA-F]+$/.test(h)) return '#ffffff';
  const v = parseInt(h, 16);
  if (onHex.length !== 7) return '#ffffff';
  const r = ((v >> 16) & 0xff) / 255;
  const g = ((v >> 8) & 0xff) / 255;
  const b = (v & 0xff) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.62 ? '#1d1a16' : '#ffffff';
}

/**
 * Tucano's own colors, as the desktop draws them (styles.css): a warm paper and ink, the toucan's
 * orange. The same values as the iPhone's Theme.swift; each one reads light or dark from the theme.
 */
export interface Palette {
  readonly dark: boolean;
  readonly skin: Skin;
  readonly bg: Color;
  readonly panel: Color;
  readonly raised: Color;
  readonly border: Color;
  readonly text: Color;
  readonly text2: Color;
  readonly text3: Color;
  readonly accent: Color;
  readonly accentSoft: Color;
  readonly good: Color;
  readonly warn: Color;
  readonly danger: Color;
  // The 2026 redesign: fewer boxes, soft fills instead of hairlines.
  /** A primary button's fill. */
  readonly action: Color;
  /** Text and icons on top of `action` (dark on yellow/orange looks, white on dark fills). */
  readonly onAction: Color;
  /** The accent color for text and links on the page. */
  readonly actionText: Color;
  /** The dark pill: the tab bar, a chosen chip, a strong button. Inverts in dark mode. */
  readonly ink: Color;
  readonly onInk: Color;
  /** A chip or a quiet button's fill, a sunk area. */
  readonly chip: Color;
  readonly sunk: Color;
  /** A dot not reached yet, a track. */
  readonly track: Color;
  /** Landscape illustration colors for scenic skins, or null for `papel`. */
  readonly art: SkinArt | null;
  /** The eight colors an agent can have, or its own #rrggbb (doesn't depend on dark mode). */
  agent(name: string | null | undefined, custom?: string | null): Color;
  /** One of the eight colors as #rrggbb. */
  hex(name: string | null | undefined): string;
  /** `Theme.ink(onHex)`: white on a strong color, a dark ink on a light one (`T.ink` is the ink color itself). */
  inkOn(onHex: string): Color;
  /** An agent's color as a soft background: its card, its chat's header. */
  agentSoft(name: string | null | undefined, custom?: string | null): Color;
  /** An agent's color for text: on the light paper a deeper shade of it, so a pale pink still reads. */
  agentText(name: string | null | undefined, custom?: string | null): Color;
}

function makePalette(dark: boolean, skin: Skin = DEFAULT_SKIN, oled = false): Palette {
  const c = skinColors(skin, dark, oled);
  const effectiveDark = dark || oled;
  return {
    dark: effectiveDark,
    skin,
    bg: c.bg,
    panel: c.panel,
    raised: c.raised,
    border: c.border,
    text: c.text,
    text2: c.text2,
    text3: c.text3,
    accent: c.accent,
    accentSoft: c.accentSoft,
    good: c.good,
    warn: c.warn,
    danger: c.danger,
    action: c.action,
    onAction: c.onAction,
    actionText: c.actionText,
    ink: c.ink,
    onInk: c.onInk,
    chip: c.chip,
    sunk: c.sunk,
    track: c.track,
    art: c.art,
    agent,
    hex,
    inkOn: ink,
    agentSoft(name, custom = null) {
      const under = effectiveDark ? c.panel : c.raised;
      return lerp(under, agent(name, custom), effectiveDark ? 0.24 : 0.17);
    },
    agentText(name, custom = null) {
      const base = agent(name, custom);
      if (effectiveDark) return base;
      const [h, s, v] = toHSV(base);
      return fromHSV(h, Math.min(1, s * 1.15), Math.min(v, 0.62));
    },
  };
}

const light = makePalette(false, DEFAULT_SKIN);
const darkPalette = makePalette(true, DEFAULT_SKIN);

/**
 * `Theme.agent(...)`, `Theme.hex(...)`, `Theme.ink(hex)`: what doesn't depend on dark mode, as
 * plain functions. The colors themselves come from `useTheme()` (they do depend on it); `Theme.light`
 * and `Theme.dark` are the two default palettes, for what draws outside the tree.
 */
export const Theme = {
  agent,
  hex,
  ink,
  alpha,
  lerp,
  light,
  dark: darkPalette,
  palette: (isDark: boolean, skin: Skin = DEFAULT_SKIN, oled = false): Palette =>
    skin === DEFAULT_SKIN && !oled ? (isDark ? darkPalette : light) : makePalette(isDark, skin, oled),
} as const;

const PaletteContext = createContext(light);

/** Dark or light, as the phone (or the app's own setting, Você › Aparência) says. */
export function useDark(): boolean {
  return useTheme().dark;
}

/** The palette for the current mode: `const T = useTheme()`, then `T.bg`, `T.agentSoft(color, custom)`. */
export function useTheme(): Palette {
  return useContext(PaletteContext);
}

/** Light, dark, OLED black, or as the phone, combined with the person's look. */
export function ThemeProvider({
  appearance = 'system',
  skin = DEFAULT_SKIN,
  children,
}: {
  appearance?: 'system' | 'light' | 'dark' | 'oled' | string;
  skin?: Skin;
  children?: ReactNode;
}) {
  const scheme = useColorScheme();
  const isOled = appearance === 'oled';
  const dark = isOled || appearance === 'dark' ? true : appearance === 'light' ? false : scheme === 'dark';
  const colors = useMemo(() => Theme.palette(dark, skin, isOled), [dark, skin, isOled]);
  return <PaletteContext.Provider value={colors}>{children}</PaletteContext.Provider>;
}

/** Kotlin's TucanoTheme, by its name. */
export const TucanoTheme = ThemeProvider;

/** The redesign's rounded, heavy titles (SF Pro Rounded on the iPhone; Nunito here), one family per weight. */
export const Rounded: Record<Weight, string> = {
  normal: 'Nunito_400Regular',
  medium: 'Nunito_500Medium',
  semibold: 'Nunito_600SemiBold',
  bold: 'Nunito_700Bold',
  extrabold: 'Nunito_800ExtraBold',
  black: 'Nunito_900Black',
};

/** The fonts App.tsx loads before drawing: Nunito's weights and the icons' font. */
export const tucanoFonts = {
  Nunito_400Regular,
  Nunito_500Medium,
  Nunito_600SemiBold,
  Nunito_700Bold,
  Nunito_800ExtraBold,
  Nunito_900Black,
  ...MaterialIconsRound.font,
};

/** Loads `tucanoFonts`; true once they're in (App.tsx keeps the splash until then). */
export function useTucanoFonts(): boolean {
  const [loaded, error] = useFonts(tucanoFonts);
  return loaded || error != null;
}

const weights: Record<Weight, TextStyle['fontWeight']> = {
  normal: '400', medium: '500', semibold: '600', bold: '700', extrabold: '800', black: '900',
};

/**
 * A size in sp as Compose draws it. Android's RN rounds a text's size UP to whole pixels (15sp at
 * 2.625 is 39.375 px, drawn at 40), and its glyphs step by whole pixels where Compose's step by
 * fractions (about 1% wider at the same size): lines came out ~2.5% wider than the Kotlin's and
 * wrapped sooner. This asks for the whole pixel whose width comes closest to Compose's. `widen`:
 * how much wider RN draws the font at the same size (1.01 for the system's Roboto; Nunito, the
 * titles' font, draws as wide as Compose's).
 */
export function sp(size: number, scaled = true, widen = 1.01): number {
  if (Platform.OS !== 'android') return size;
  const k = PixelRatio.get() * (scaled ? PixelRatio.getFontScale() : 1);
  const px = Math.max(1, Math.round((size * k) / widen));
  return (px - 0.001) / k;
}

/**
 * A line height as Compose lays it out (LineHeightStyle Trim.Both): the extra room above the first
 * line and below the last is cut, so the text's box hugs its ink. RN keeps half of it on each side
 * (CSS's half-leading), which made every paragraph with a line height taller than the Kotlin's.
 * `ratio`: the font's own line height (hhea ascent + descent) over its size.
 */
function lineHeightOf(fontSize: number, lineHeight: number, ratio: number): TextStyle {
  if (Platform.OS !== 'android') return { lineHeight };
  // Compose's lines step by whole pixels, rounded up (21sp at 2.625 is 55.1 px, lines 56 apart).
  const k = PixelRatio.get() * PixelRatio.getFontScale();
  const lh = (Math.ceil(lineHeight * k) - 0.001) / k;
  const leading = lh - fontSize * ratio;
  return leading > 0 ? { lineHeight: lh, marginTop: -leading / 2, marginBottom: -leading / 2 } : { lineHeight: lh };
}

/** `display(34, 'black')`: a screen's big title. */
export function display(size: number, weight: Weight = 'extrabold', lineHeight?: number): TextStyle {
  // A static font per weight: no fontWeight on top (Android would fake a bold over it).
  const s: TextStyle = { fontFamily: Rounded[weight], fontSize: sp(size, true, 1), includeFontPadding: false };
  return lineHeight != null ? { ...s, ...lineHeightOf(sp(size, true, 1), lineHeight, 1.364) } : s; // Nunito
}

/** The body text: the system's, at a size and weight. */
export function body(size: number, weight: Weight = 'normal', lineHeight?: number): TextStyle {
  const s: TextStyle = { fontSize: sp(size), fontWeight: weights[weight], includeFontPadding: false };
  return lineHeight != null ? { ...s, ...lineHeightOf(sp(size), lineHeight, 1.171875) } : s; // Roboto
}

/**
 * Compose's `Modifier.shadow(elevation, shape, ambientColor = black·a, spotColor = black·a)`. On
 * Android the alpha goes in the shadow's color (as Compose's does), not in shadowOpacity, which
 * Android ignores: with plain black the shadow came out several times darker than the Kotlin's.
 */
export function softShadow(elevation: number, a: number, offsetY = elevation / 2): ViewStyle {
  if (Platform.OS === 'android') return { elevation, shadowColor: `rgba(0,0,0,${a})` };
  return { shadowColor: '#000000', shadowOpacity: a, shadowRadius: elevation, shadowOffset: { width: 0, height: offsetY } };
}
