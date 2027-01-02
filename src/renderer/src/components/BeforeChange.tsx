// Tells when what is around it is about to be drawn again, with the page still as the person sees it. An effect comes
// too late for that: the page has changed by then.
import { Component } from 'react'

interface Props {
  onChange: () => void
}

export class BeforeChange extends Component<Props> {
  override getSnapshotBeforeUpdate(): null {
    this.props.onChange()
    return null
  }

  override componentDidUpdate(): void {
    // Nothing is left to do by then.
  }

  override render(): null {
    return null
  }
}
