// The Loja (src/shared/store.ts): official and community agents and teams, ready to add. Its home shows one
// kind at a time; an item's page shows who comes and what they do, and adds through a review.
// The same pages in Completo and in Leve: each puts them in its own frame.
import { useEffect, useRef, type ReactNode } from 'react'
import { STORE, storeItem } from '../../../../shared/store'
import { completoStart, getState, isLeve, navigate, useStore, type View } from '../../store'
import { StoreHome, type StoreTab } from './Home'
import { StoreItemPage } from './Item'
import { markStoreSeen } from './seen'
import { call } from '../../rpc'

export function StorePage({ item, tab, back }: { item?: string; tab?: StoreTab; back?: { to: View; label: string } }): ReactNode {
  const catalog = useStore(() => STORE)
  const empty = catalog.length === 0
  // An empty Loja has no way in, but its address may still come (a reload, the history): back home,
  // as a Leve screen left in Completo goes (App.tsx).
  useEffect(() => {
    if (empty) navigate(isLeve(getState()) ? { kind: 'home' } : completoStart(getState()))
  }, [empty, item, tab])
  // The catalog again on the way in (the core asks tucano.sh at most every 10 minutes).
  useEffect(() => {
    void call('storeFreshen').catch(() => {})
  }, [])
  // Opened once, it stops being tagged new in the sidebar.
  useEffect(() => {
    if (!empty) markStoreSeen()
  }, [empty])
  // An item that left the catalog (an old address): its home.
  const found = item ? storeItem(item) : undefined
  // Another page of the store starts at its top (in Leve it's the frame that scrolls).
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    for (const el of [scroll.current, scroll.current?.closest('.lv-main')]) if (el) el.scrollTop = 0
  }, [found?.id])
  if (empty) return null
  return (
    <section className="lj">
      <div className="lj__drag" />
      <div className="lj__scroll" ref={scroll}>{found ? <StoreItemPage key={`${found.id}:${found.version ?? 0}`} item={found} /> : <StoreHome tab={tab ?? 'agents'} back={back} />}</div>
    </section>
  )
}
