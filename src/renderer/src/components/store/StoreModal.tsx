// The store's windows: the app's Modal (which fades out before it goes) inside the store's look.
import type { ComponentProps, ReactNode } from 'react'
import { Modal } from '../Modal'

export function StoreModal(props: Omit<ComponentProps<typeof Modal>, 'usage'>): ReactNode {
  return <div className="lj-dialog"><Modal usage="store" {...props} /></div>
}
