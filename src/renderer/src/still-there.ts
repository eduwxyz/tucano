import { useState } from 'react'

// Who a list has chosen, when people can leave it while it's open: the one picked by hand, for as long as
// they are on it, or else the first. So what shows there is always what is sent ('' with no one on it).
export function useStillThere(ids: readonly string[]): { chosen: string; pick: (id: string) => void } {
  const [picked, setPicked] = useState<string>()
  return { chosen: ids.find((id) => id === picked) ?? ids[0] ?? '', pick: setPicked }
}
