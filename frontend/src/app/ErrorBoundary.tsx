import { Component, type ReactNode } from 'react'
import styles from './ErrorBoundary.module.css'

type State = { hasFailed: boolean }

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasFailed: false }

  static getDerivedStateFromError(): State {
    return { hasFailed: true }
  }

  render() {
    if (!this.state.hasFailed) return this.props.children
    return (
      <main className={styles.page}>
        <h1>화면을 그리다가 멈췄어요</h1>
        <p>답변은 이 탭에 그대로 남아 있어요. 새로고침하면 이어서 할 수 있어요.</p>
        <button className="button button-primary" onClick={() => window.location.reload()} type="button">
          새로고침
        </button>
      </main>
    )
  }
}
