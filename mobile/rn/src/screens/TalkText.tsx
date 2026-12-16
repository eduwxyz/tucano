import { Fragment, useMemo } from 'react';
import { Platform, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Markdown, type Block } from '../core/Markdown';
import { inline, useOpenUrl } from '../ui/Components';
import { alpha, body, useTheme, type Color } from '../ui/Theme';

const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

/**
 * A message's words in a bubble: the same blocks MarkdownView draws, without its text selection, so
 * a long press opens the message's menu (Copiar, Guardar na wiki, Denunciar) as on the iPhone,
 * instead of selecting a word. Links still open with a tap.
 */
export function TalkText({
  text,
  size = 16,
  color,
  links,
  quote,
  boxes,
  style,
}: {
  text: string;
  size?: number;
  color?: Color;
  links?: Color;
  quote?: Color;
  /** Under code and tables. */
  boxes?: Color;
  style?: StyleProp<ViewStyle>;
}) {
  const T = useTheme();
  const c = color ?? T.text;
  const l = links ?? T.accent;
  const q = quote ?? T.text2;
  const b = boxes ?? alpha(T.bg, 0.6);
  const blocks = useMemo(() => Markdown.blocks(text), [text]);
  const open = useOpenUrl();
  return (
    <View style={[{ gap: 10 }, style]}>
      {blocks.map((block: Block, i: number) => {
        switch (block.kind) {
          case 'heading':
            return (
              <Text key={i} style={[body(size + (block.level === 1 ? 6 : block.level === 2 ? 3 : 1), 'bold'), { color: c, paddingTop: 4 }]}>
                {inline(block.text, l, open)}
              </Text>
            );
          case 'paragraph':
            return (
              <Text key={i} style={[body(size, 'normal', size + 7), { color: c }]}>
                {inline(block.text, l, open)}
              </Text>
            );
          case 'bullet':
            return (
              <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
                <Text style={[body(size), { color: alpha(c, 0.6) }]}>{block.number != null ? `${block.number}.` : '•'}</Text>
                <Text style={[body(size, 'normal', size + 7), { color: c, flexShrink: 1 }]}>{inline(block.text, l, open)}</Text>
              </View>
            );
          case 'quote':
            return (
              <View key={i} style={{ flexDirection: 'row' }}>
                <View style={{ width: 3, height: size * 1.4, backgroundColor: T.border, borderRadius: 1.5 }} />
                <Text style={[body(size), { color: q, paddingLeft: 12, flexShrink: 1 }]}>{inline(block.text, l, open)}</Text>
              </View>
            );
          case 'code':
            return (
              <ScrollView
                key={i}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ alignSelf: 'stretch', backgroundColor: b, borderRadius: 12 }}
              >
                <Text style={[body(size - 3), { fontFamily: mono, color: c, padding: 12 }]}>{block.text}</Text>
              </ScrollView>
            );
          case 'table': {
            const columns = block.rows.reduce((m: number, r: readonly string[]) => Math.max(m, r.length), 0);
            return (
              <ScrollView
                key={i}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: b, borderRadius: 12 }}
              >
                <View style={{ padding: 12, gap: 8 }}>
                  {block.rows.map((row: readonly string[], ri: number) => (
                    <Fragment key={ri}>
                      <View style={{ flexDirection: 'row', gap: 16 }}>
                        {Array.from({ length: columns }, (_, ci) => (
                          <Text key={ci} style={[body(size - 2, ri === 0 ? 'semibold' : 'normal'), { color: c, width: 140 }]}>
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
