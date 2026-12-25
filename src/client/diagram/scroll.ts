/** 図の横の位置。動かすのは図の中だけで、ページは動かさない */

const leftIn = (box: HTMLElement, el: Element): number =>
  el.getBoundingClientRect().left - box.getBoundingClientRect().left

/**
 * 見えている中でいちばん左の語の位置を覚える。描き直したあとに返した関数を呼ぶと、
 * 括弧が開いて列が広がっていても、その語を同じ場所に戻す
 */
export function holdView(box: HTMLElement | null): () => void {
  for (const word of box?.querySelectorAll('.dg-word') ?? []) {
    if (!box) break
    const left = leftIn(box, word)
    if (left < 0) continue
    return () => {
      const by = leftIn(box, word) - left
      if (by !== 0) box.scrollBy({ left: by, behavior: 'instant' })
    }
  }
  return () => {}
}

/** el が見えるところまで動かす。画面より長い括弧は、画面いっぱいに見えていれば動かさない */
export function reveal(box: HTMLElement, el: HTMLElement) {
  const room = box.clientWidth - el.offsetWidth
  const edge = room > 0 ? Math.min(12, room / 2) : 12
  const left = leftIn(box, el) - edge
  const right = left + edge - room + edge
  const by =
    room > 0 ? (left < 0 ? left : Math.max(right, 0)) : left > 0 ? left : Math.min(right, 0)
  // 動かさないときも呼び、続けて押されたときの前の動きを止める
  box.scrollTo({ left: box.scrollLeft + by })
}
