// The Loja (src/shared/store.ts): agents and teams made by Tucano, ready to add. Its home shows one
// kind at a time; an item's page shows who comes and what they do, and adds through a review.
// The same pages in Completo and in Leve: each puts them in its own frame.
import { useEffect, useRef, type ReactNode } from 'react'
import { storeItem } from '../../../../shared/store'
import type { View } from '../../store'
import { StoreHome, type StoreTab } from './Home'
import { StoreItemPage } from './Item'
import { markStoreSeen } from './seen'

export function StorePage({ item, tab, back }: { item?: string; tab?: StoreTab; back?: { to: View; label: string } }): ReactNode {
  // Opened once, it stops being tagged new in the sidebar.
  useEffect(markStoreSeen, [])
  // An item that left the catalog (an old address): its home.
  const found = item ? storeItem(item) : undefined
  // Another page of the store starts at its top (in Leve it's the frame that scrolls).
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    for (const el of [scroll.current, scroll.current?.closest('.lv-main')]) if (el) el.scrollTop = 0
  }, [found?.id])
  return (
    <section className="lj">
      <div className="lj__drag" />
      <div className="lj__scroll" ref={scroll}>{found ? <StoreItemPage key={found.id} item={found} /> : <StoreHome tab={tab ?? 'agents'} back={back} />}</div>
    </section>
  )
}
