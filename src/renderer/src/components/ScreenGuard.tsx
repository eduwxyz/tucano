// Around the main area's screen. When one can't be drawn (the network lost its file, or a mistake of ours),
// this says so in its place and the rest of the app goes on: with nothing to catch it, React takes the whole
// page away and leaves a blank window.
import { Component, type ReactNode } from 'react'
import { L } from '../../../shared/lang'

interface Props {
  screen: unknown // which one it is: going to another gives that one its own chance
  children: ReactNode
}

interface State {
  screen: unknown
  failed: boolean
}

export class ScreenGuard extends Component<Props, State> {
  override state: State = { screen: this.props.screen, failed: false }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true }
  }

  static getDerivedStateFromProps({ screen }: Props, before: State): State | null {
    return screen === before.screen ? null : { screen, failed: false }
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children
    // The page is loaded again, not the screen alone: React keeps the failure of a file that didn't come.
    return (
      <div className="screen-failed" role="alert">
        <p>{L('ui.screenGuard.failed')}</p>
        <button className="btn btn--primary btn--sm" onClick={() => location.reload()}>
          {L('ui.screenGuard.reload')}
        </button>
      </div>
    )
  }
}
