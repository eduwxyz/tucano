import { createContext, Fragment, useContext, useMemo, type ReactNode } from 'react';
import { Platform, ScrollView, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import type { Agent, Person } from '../core/Models';
import { avatarIdOf, hasPlush } from '../core/Plush';
import { Markdown, type Block } from '../core/Markdown';
import { alpha, body, display, Theme, useTheme, type Color } from './Theme';
import { WorkingRing } from './Design';
import { DrawnAgent } from './Avatars';
import { t } from './L10n';

const toucan = require('../../assets/toucan.png');

/**
 * Where a link tapped in a reply or a page goes: the Root decides (a wiki page in this tab, a page
 * of the server's in the app, the rest to the browser). The iPhone's `openURL` environment.
 */
export const LocalOpenUrl = createContext<(url: string) => void>(() => {});

/** Kotlin's `LocalOpenUrl.current`. */
export function useOpenUrl(): (url: string) => void {
  return useContext(LocalOpenUrl);
}

/** An agent's color as #rrggbb, its own or one of the eight. (Kotlin's `agent.hex`) */
export function agentHex(agent: Agent): string {
  const c = agent.customColor;
  return c != null && c.startsWith('#') && c.length === 7 ? c : Theme.hex(agent.color);
}

const gradient = (from: Color, to: Color) => `linear-gradient(to bottom right, ${from}, ${to})`;

/** A data: URL's picture, the way the Kotlin decodes it (anything else isn't a picture). */
function pictureOf(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  return dataUrl.startsWith('data:image') && dataUrl.indexOf(',') > 0 ? dataUrl : null;
}

/**
 * An agent's face: the Tuca's toucan, its picture, its drawn character on a wash of its color, or
 * Tucano's own face (two eyes on its color). While it works, the character thinks and a ring turns.
 */
export function AgentFace({ agent, size = 36, working = false, asks = false, style }: { agent: Agent | null | undefined; size?: number; working?: boolean; asks?: boolean; style?: StyleProp<ViewStyle> }) {
  const tint = Theme.agent(agent?.color ?? 'graphite', agent?.customColor ?? null);
  const corner = size * 0.3;
  const label = agent?.name ?? t('Agente');
  const picture = useMemo(() => pictureOf(agent?.picture), [agent?.picture]);
  const avatarId = avatarIdOf(agent?.avatar);
  const inPlush = agent != null && picture == null && agent.kind !== 'tuca' && agent.avatarFinish === 'felt' && hasPlush(avatarId);
  const isDrawn = agent != null && picture == null && agent.kind !== 'tuca' && agent.avatar != null && (agent.avatarFinish != null || avatarId !== 'tucano-face');
  if (inPlush && agent != null) {
    const pad = size * 0.09;
    return (
      <View accessible accessibilityLabel={label} style={[{ width: size, height: size }, style]}>
        <DrawnAgent
          agent={agent}
          live={(working || asks) && size >= 28}
          mood={working ? 'thinking' : 'idle'}
          asks={asks}
          style={{ position: 'absolute', left: -pad, top: -pad, right: -pad, bottom: -pad }}
        />
        {working ? <WorkingRing color={tint} corner={size * 0.36} size={size + 8} style={{ position: 'absolute', left: -4, top: -4 }} /> : null}
      </View>
    );
  }
  let inner: ReactNode;
  if (agent?.kind === 'tuca') {
    inner = <Image source={toucan} contentFit="cover" style={{ width: size, height: size, transform: [{ scale: 1.24 }] }} />;
  } else if (picture != null) {
    inner = <Image source={{ uri: picture }} contentFit="cover" style={{ width: size, height: size }} />;
  } else if (isDrawn && agent != null) {
    inner = (
      <>
        <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundImage: gradient(alpha(tint, 0.3), alpha(tint, 0.1)) }} />
        <DrawnAgent
          agent={agent}
          live={working && size >= 28}
          mood={working ? 'thinking' : 'idle'}
          style={{ position: 'absolute', left: size * 0.09, top: size * 0.09, right: size * 0.09, bottom: size * 0.09 }}
        />
      </>
    );
  } else {
    inner = (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundImage: gradient(tint, alpha(tint, 0.78)) }}>
        <View style={{ flexDirection: 'row', gap: size * 0.16, transform: [{ translateY: -size * 0.04 }] }}>
          {[0, 1].map((i) => (
            <View key={i} style={{ width: size * 0.13, height: size * 0.22, backgroundColor: '#ffffff', borderRadius: size * 0.06 }} />
          ))}
        </View>
      </View>
    );
  }
  return (
    <View accessible accessibilityLabel={label} style={[{ width: size, height: size }, style]}>
      <View style={{ flex: 1, borderRadius: corner, overflow: 'hidden' }}>{inner}</View>
      {working ? <WorkingRing color={tint} corner={size * 0.36} size={size + 8} style={{ position: 'absolute', left: -4, top: -4 }} /> : null}
    </View>
  );
}

/** Several faces, overlapping, as a group shows: a channel's members. */
export function FaceStack({ agents, size = 26, max = 3, ring }: { agents: readonly Agent[]; size?: number; max?: number; ring?: Color }) {
  const T = useTheme();
  const r = ring ?? T.panel;
  const overlap = -size * 0.38;
  return (
    <View style={{ flexDirection: 'row' }}>
      {agents.slice(0, max).map((a, i) => (
        // The ring is drawn over the face's edge (Compose's border doesn't take room): the face 1 in, the ring on top.
        <View key={a.id} style={{ width: size + 2, height: size + 2, marginLeft: i === 0 ? 0 : overlap }}>
          <View style={{ position: 'absolute', left: 1, top: 1 }}>
            <AgentFace agent={a} size={size} />
          </View>
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: r, borderRadius: size * 0.3 + 1 }} />
        </View>
      ))}
      {agents.length > max ? (
        <View style={{ width: size, height: size, marginLeft: overlap, backgroundColor: T.border, borderRadius: size * 0.3, borderWidth: 2, borderColor: r, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[body(Math.trunc(size * 0.36), 'bold'), { color: T.text2 }]}>+{agents.length - max}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** A channel's face: two of its agents, one over the other's corner; "#" when it has none. */
export function GroupFace({ agents, size = 52, working = false, ring }: { agents: readonly Agent[]; size?: number; working?: boolean; ring?: Color }) {
  const T = useTheme();
  const r = ring ?? T.bg;
  const small = size * 0.65;
  const label = agents.slice(0, 3).map((a) => a.name).join(', ');
  let inner: ReactNode;
  if (agents.length >= 2) {
    inner = (
      <>
        <View style={{ position: 'absolute', left: 0, top: 0 }}>
          <AgentFace agent={agents[0]} size={small} />
        </View>
        <View style={{ position: 'absolute', right: 0, bottom: 0, borderWidth: 3, borderColor: r, borderRadius: small * 0.3 + 3 }}>
          <AgentFace agent={agents[1]} size={small} />
        </View>
      </>
    );
  } else if (agents.length === 1) {
    inner = <AgentFace agent={agents[0]} size={size} />;
  } else {
    inner = (
      <View style={{ flex: 1, backgroundColor: T.chip, borderRadius: size * 0.34, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={[body(Math.trunc(size * 0.45), 'bold'), { color: T.text2 }]}>#</Text>
      </View>
    );
  }
  return (
    <View accessible accessibilityLabel={label} style={{ width: size, height: size }}>
      {inner}
      {working ? <WorkingRing corner={size * 0.4} size={size + 8} style={{ position: 'absolute', left: -4, top: -4 }} /> : null}
    </View>
  );
}

/** A person: their initials on their color, the same color on every phone. */
export function PersonFace({ person, size = 36 }: { person: Person | null | undefined; size?: number }) {
  const words = (person?.name ?? '?').split(' ').filter((w) => w.length > 0);
  const initials = words.slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase() || '?';
  const tint = personTint(person?.id);
  const label = person?.name ?? t('Alguém');
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundImage: gradient(tint, alpha(tint, 0.75)) }}
    >
      <Text style={[display(Math.trunc(size * 0.4), 'bold'), { color: '#ffffff' }]}>{initials}</Text>
    </View>
  );
}

/** A person's color: the same on every phone (as PersonFace and YouGlyph pick it). */
export function personTint(id: string | null | undefined): Color {
  const palette = [0x3b9eea, 0x5b6cf0, 0x8b5cf6, 0xe5557a, 0xd08a08, 0x22a35a, 0x14a3a3, 0x5d6470];
  let n = 7;
  const s = id ?? '';
  for (let i = 0; i < s.length; i++) n = (Math.imul(n, 31) + s.charCodeAt(i)) >>> 0;
  return '#' + palette[n % palette.length].toString(16).padStart(6, '0');
}

const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

/** A reply or a page, in blocks: headings, lists, quotes, code, tables. [[Wiki]] links open the wiki. */
export function MarkdownView({ text, size = 16, color, links, style }: { text: string; size?: number; color?: Color; links?: Color; style?: StyleProp<ViewStyle> }) {
  const T = useTheme();
  const c = color ?? T.text;
  const l = links ?? T.accent;
  const blocks = useMemo(() => Markdown.blocks(text), [text]);
  const open = useOpenUrl();
  const para: TextStyle = { ...body(size, 'normal', size + 7), color: c };
  return (
    <View style={[{ gap: 10 }, style]}>
      {blocks.map((block: Block, i: number) => {
        switch (block.kind) {
          case 'heading':
            return (
              <Text key={i} selectable style={[body(size + (block.level === 1 ? 6 : block.level === 2 ? 3 : 1), 'bold'), { color: c, paddingTop: 4 }]}>
                {inline(block.text, l, open)}
              </Text>
            );
          case 'paragraph':
            return <Text key={i} selectable style={para}>{inline(block.text, l, open)}</Text>;
          case 'bullet':
            return (
              <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
                <Text style={[body(size), { color: T.text3 }]}>{block.number != null ? `${block.number}.` : '•'}</Text>
                <Text selectable style={[para, { flexShrink: 1 }]}>{inline(block.text, l, open)}</Text>
              </View>
            );
          case 'quote':
            return (
              <View key={i} style={{ flexDirection: 'row' }}>
                <View style={{ width: 3, height: size * 1.4, backgroundColor: T.border, borderRadius: 1.5 }} />
                <Text selectable style={[body(size), { color: T.text2, paddingLeft: 12, flexShrink: 1 }]}>{inline(block.text, l, open)}</Text>
              </View>
            );
          case 'code':
            return (
              <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false} style={{ alignSelf: 'stretch', backgroundColor: T.bg, borderRadius: 12 }}>
                <Text selectable style={[body(size - 3), { fontFamily: mono, color: c, padding: 12 }]}>{block.text}</Text>
              </ScrollView>
            );
          case 'table': {
            const columns = block.rows.reduce((m: number, r: readonly string[]) => Math.max(m, r.length), 0);
            return (
              <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false} style={{ alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: T.bg, borderRadius: 12 }}>
                <View style={{ padding: 12, gap: 8 }}>
                  {block.rows.map((row: readonly string[], ri: number) => (
                    <Fragment key={ri}>
                      <View style={{ flexDirection: 'row', gap: 16 }}>
                        {Array.from({ length: columns }, (_, ci) => (
                          <Text key={ci} selectable style={[body(size - 2, ri === 0 ? 'semibold' : 'normal'), { color: c, width: 140 }]}>
                            {inline(row[ci] ?? '', l, open)}
                          </Text>
                        ))}
                      </View>
                      {ri === 0 ? <View style={{ height: 1, width: 156 * columns, backgroundColor: T.border }} /> : null}
                    </Fragment>
                  ))}
                </View>
              </ScrollView>
            );
          }
          case 'rule':
            return <View key={i} style={{ height: 1, alignSelf: 'stretch', backgroundColor: T.border }} />;
          default:
            return null;
        }
      })}
    </View>
  );
}

/**
 * The inline marks of Markdown (bold, italic, `code`, links, ~~strike~~), drawn; [[Wiki]] links too.
 * Kotlin's AnnotatedString is the nodes to put inside a `<Text>`: `<Text>{inline(s, T.accent, open)}</Text>`.
 */
export function inline(source: string, links: Color, open: (url: string) => void): ReactNode[] {
  const text = Markdown.wikiLinks(source);
  const key = { n: 0 };
  return inlineInto(text, links, open, false, key);
}

const autolink = /https?:\/\/[^\s<>()[\]]+/y;
const letterOrDigit = /[\p{L}\p{N}]/u;
const space = /\s/;
const CODE_BG = 'rgba(136,136,136,0.133)'; // Kotlin's Color(0x22888888)

function inlineInto(s: string, links: Color, open: (url: string) => void, inLink: boolean, key: { n: number }): ReactNode[] {
  const out: ReactNode[] = [];
  let plain = '';
  const flush = () => { if (plain.length > 0) { out.push(plain); plain = ''; } };
  const styled = (style: TextStyle, children: ReactNode) => out.push(<Text key={key.n++} style={style}>{children}</Text>);
  const link = (label: string, url: string, marked = true) => {
    flush();
    // A bare address is its own label: drawn as it is (read again, it'd be a link inside a link, forever).
    out.push(
      <Text key={key.n++} accessibilityRole="link" style={{ color: links, textDecorationLine: 'underline' }} onPress={() => open(url)}>
        {marked ? inlineInto(label, links, open, true, key) : label}
      </Text>,
    );
  };
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    if (rest.startsWith('\\') && rest.length > 1) {
      plain += rest[1];
      i += 2;
    } else if (rest.startsWith('**') || rest.startsWith('__')) {
      const mark = rest.slice(0, 2);
      const end = s.indexOf(mark, i + 2);
      if (end > i + 2) { flush(); styled({ fontWeight: '700' }, inlineInto(s.slice(i + 2, end), links, open, false, key)); i = end + 2; } else { plain += mark; i += 2; }
    } else if (rest.startsWith('~~')) {
      const end = s.indexOf('~~', i + 2);
      if (end > i + 2) { flush(); styled({ textDecorationLine: 'line-through' }, inlineInto(s.slice(i + 2, end), links, open, false, key)); i = end + 2; } else { plain += '~~'; i += 2; }
    } else if (rest.startsWith('`')) {
      const end = s.indexOf('`', i + 1);
      if (end > i) { flush(); styled({ fontFamily: mono, backgroundColor: CODE_BG }, s.slice(i + 1, end)); i = end + 1; } else { plain += '`'; i++; }
    } else if ((rest.startsWith('*') || rest.startsWith('_')) && rest.length > 1 && !space.test(rest[1])) {
      const mark = rest[0];
      const end = s.indexOf(mark, i + 1);
      const wordEdge = mark === '*' || i === 0 || !letterOrDigit.test(s[i - 1]);
      if (end > i + 1 && wordEdge && !space.test(s[end - 1])) { flush(); styled({ fontStyle: 'italic' }, inlineInto(s.slice(i + 1, end), links, open, false, key)); i = end + 1; } else { plain += mark; i++; }
    } else if (rest.startsWith('[') && !inLink) {
      const close = matching(s, i);
      if (close > 0 && close + 1 < s.length && s[close + 1] === '(') {
        const paren = s.indexOf(')', close + 2);
        if (paren > 0) { link(s.slice(i + 1, close), s.slice(close + 2, paren).trim().split(' ')[0]); i = paren + 1; } else { plain += '['; i++; }
      } else { plain += '['; i++; }
    } else if (rest.startsWith('http') && !inLink && (i === 0 || !letterOrDigit.test(s[i - 1]))) {
      autolink.lastIndex = i;
      const m = autolink.exec(s);
      if (m) { const url = m[0].replace(/[.,;:!?]+$/, ''); link(url, url, false); i += url.length; } else { plain += s[i]; i++; }
    } else {
      plain += s[i];
      i++;
    }
  }
  flush();
  return out;
}

function matching(s: string, open: number): number {
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (s[j] === '[') depth++;
    if (s[j] === ']') { depth--; if (depth === 0) return j; }
  }
  return -1;
}
