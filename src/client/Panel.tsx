import type { ReactNode } from 'react'

/** 動きを減らす設定なら、すべらせずに動かす */
export const scrolling = (): ScrollBehavior =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'

/** 結果の下のボタンで開く欄。開いたときに、画面の外なら見えるところまで動かす */
export function Panel({ children }: { children: ReactNode }): ReactNode {
  return (
    <div
      className="panel"
      ref={(el) => {
        el?.scrollIntoView({ block: 'nearest', behavior: scrolling() })
      }}
    >
      {children}
    </div>
  )
}
