import { useState, useEffect } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { useStore } from '../app/Store'
import { Route } from '../app/Nav'
import { arr, obj, str, type WikiHit } from '../core/Models'
import { body, useTheme } from '../ui/Theme'
import { t } from '../ui/L10n'
import { absolute } from './Artifacts'

type Hit = { id: string; chat: string; label: string; snippet: string }
export function FindResults({ query }: { query: string }) {
  const store = useStore()
  const T = useTheme()
  const [retry, again] = useState(0)
  const [hits, setHits] = useState<Hit[]>([])
  const [wiki, setWiki] = useState<WikiHit[]>([])
  const [phase, setPhase] = useState<'loading' | 'ready' | 'partial'>('loading')
  useEffect(() => {
    let alive = true
    setHits([])
    setWiki([])
    setPhase('loading')
    const find = async () => {
      const [messages, pages] = await Promise.allSettled([store.request('searchMessages', { q: query }), store.wikiSearch(query)])
      if (!alive) return
      const list = messages.status === 'fulfilled' ? arr(messages.value) : undefined
      setHits(
        (list ?? []).flatMap((value) => {
          const o = obj(value)
          const id = str(o?.messageId),
            chat = str(o?.conversationId)
          return id && chat
            ? [{ id, chat, label: [str(o?.where), str(o?.author)].filter(Boolean).join(' · '), snippet: str(o?.snippet) ?? '' }]
            : []
        }),
      )
      if (pages.status === 'fulfilled') setWiki(pages.value)
      setPhase(!list || pages.status === 'rejected' ? 'partial' : 'ready')
    }
    const timer = setTimeout(() => void find(), 280)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [query, store, retry, store.phase])
  const matches = (text: string) => text.toLowerCase().includes(query.toLowerCase())
  const agents = store.team.filter((a) => matches([a.name, a.role, a.handle].join(' ')))
  const routines = store.routines.filter((r) => matches(r.name))
  const documents = store.waitingDocuments.filter((d) => matches(d.name + ' ' + d.summary))
  const files = store.artifacts.filter((f) => matches([f.name, f.title].join(' ')))
  const row = (key: string, title: string, detail: string, action: () => void) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      onPress={action}
      style={{ paddingVertical: 12, gap: 4, borderBottomWidth: 1, borderBottomColor: T.border }}
    >
      <Text numberOfLines={1} style={[body(14, 'bold'), { color: T.text }]}>
        {title}
      </Text>
      <Text numberOfLines={2} style={[body(14), { color: T.text2 }]}>
        {detail}
      </Text>
    </Pressable>
  )
  return (
    <View style={{ paddingHorizontal: 20 }}>
      {phase === 'loading' && <ActivityIndicator color={T.accent} />}
      {phase === 'partial' && (
        <Pressable accessibilityRole="button" onPress={() => again(retry + 1)}>
          <Text style={[body(14, 'semibold'), { paddingVertical: 12, color: T.accent }]}>
            {t('Busca parcial. Tentar novamente')}
          </Text>
        </Pressable>
      )}
      {agents.slice(0, 6).map((a) => row('a' + a.id, a.name, a.role, () => store.go(Route.Agent(a.id))))}
      {routines.slice(0, 5).map((r) => row('r' + r.id, r.name, t('Rotinas'), () => store.go(Route.Routines)))}
      {documents.map((d) => row('d' + d.id, d.name, d.summary || t('Pendências'), () => store.go(Route.Inbox)))}
      {files.slice(0, 8).map((f) =>
        row('f' + f.id, f.title ?? f.name, f.name, () => {
          store.page = absolute(store, f.path)
        }),
      )}
      {wiki.slice(0, 6).map((w) => row('w' + w.title, w.title, w.snippet, () => store.go(Route.Wiki(w.title))))}
      {hits.map((h) => row('m' + h.id, h.label, h.snippet, () => void store.openHit(h.chat, h.id)))}
      {phase === 'ready' &&
        !agents.length &&
        !routines.length &&
        !documents.length &&
        !files.length &&
        !hits.length &&
        !wiki.length && <Text style={[body(14), { color: T.text2 }]}>{t('Nenhum outro resultado.')}</Text>}
    </View>
  )
}
