/** 図のテスト。見本のページ(diagram.html)を、playwright.config.ts の 3 つの大きさで見る */
import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { readCorpus } from '../src/shared/corpus'
import { coordinationAt } from '../src/shared/describe'
import { ancestorsOf, childrenOf, wordIndexes } from '../src/shared/tree'

const entries = ['data/patterns.txt', 'test/shared/structures.txt', 'e2e/rare.txt'].flatMap((f) =>
  readCorpus(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')),
)

function load(id: string) {
  const entry = entries.find((e) => e.id === id)
  const reading = entry?.readings[0]
  if (!entry || !reading) throw new Error(`${id} がない`)
  const { tokens, body } = entry
  const { brackets } = reading
  /** 外側の段から順に並べた括弧 */
  const levels = brackets
    .map((b) => ({ ...b, depth: ancestorsOf(brackets, b).length }))
    .sort((a, b) => a.depth - b.depth)
  const inside = (b: { id: number }) => childrenOf(brackets, b.id).map((c) => `b${c.id}`)
  /** かかり先の語。並んだ語句の全体にかかるときは、その全部 */
  const goalOf = ({ target }: { target: number | '主節' | null }) => {
    if (typeof target !== 'number') return []
    const whole = coordinationAt(tokens, reading, target)
    return wordIndexes(tokens, whole?.from ?? target, whole?.to ?? target).map((i) => `w${i}`)
  }
  return { levels, inside, goalOf, lines: body.split('\n').length }
}

async function open(page: Page, query: string) {
  page.on('pageerror', (error) => {
    throw error
  })
  await page.goto(`http://localhost:5199/e2e/diagram.html?id=${query}`)
  await expect(page.locator('.dg')).toBeVisible()
}

const item = (page: Page, key: string) => page.locator(`[data-key="${key}"]`)

/** スマホでは指で、PC ではマウスで押す */
const press = (page: Page, key: string) =>
  test.info().project.use.hasTouch ? item(page, key).tap() : item(page, key).click()

const pressed = (page: Page) =>
  page
    .locator('.dg [aria-pressed="true"]')
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.key))

for (const id of ['P01', 'tag', 'P12', 'relative', 'long']) {
  test.describe(id, () => {
    const { levels, inside, goalOf } = load(id)
    const deep = levels.filter((b) => b.depth >= 2 && inside(b).length > 0)

    test('文は 1 行のまま、図の中だけが横に動く', async ({ page }) => {
      await open(page, id)
      for (const key of ['', ...deep.map((b) => `b${b.id}`)]) {
        if (key) await press(page, key)
        const rows = await page
          .locator('.dg-text')
          .evaluateAll((els) => els.map((el) => [el.getBoundingClientRect().top, el.clientHeight]))
        expect(new Set(rows.map(String)).size).toBe(1)
        expect(
          await page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement
            return scrollWidth - clientWidth
          }),
        ).toBeLessThanOrEqual(0)
        await page.locator('.dg').evaluate((dg) => dg.scrollTo(dg.scrollWidth, 0))
        await expect(page.locator('.dg-face').last()).toBeInViewport({ ratio: 0.99 })
      }
    })

    test('札は重ならず、括弧からはみ出さず、横に動かしても見える', async ({ page }) => {
      await open(page, id)
      for (const at of [0, 0.25, 0.5, 0.75, 1])
        expect(await page.locator('.dg').evaluate(labelProblems, at)).toEqual([])
      for (const b of deep) await press(page, `b${b.id}`)
      await expect(page.locator('.dg-bracket')).toHaveCount(levels.length)
      for (const at of [0, 0.25, 0.5, 0.75, 1])
        expect(await page.locator('.dg').evaluate(labelProblems, at)).toEqual([])
    })

    test('矢印キーだけで、どの括弧にも行ける', async ({ page }) => {
      await open(page, id)
      const visited = new Set<string>()
      const type = async (key: string) => {
        await page.keyboard.press(key)
        const now = await page.evaluate(focused)
        expect(now, `${key} のあと`).toMatchObject({ pressed: 'true', visible: true, moved: 0 })
        visited.add(now.key)
        return now.key
      }
      // 語ごとに、いちばん内側の括弧まで下りて、上がって戻り、右の語へ進む
      let word = await type('Tab')
      for (let last = ''; word !== last; word = await type('ArrowRight')) {
        last = word
        let at = word
        for (let from = ''; at !== from; at = await type('ArrowDown')) from = at
        while (at.startsWith('b')) at = await type('ArrowUp')
        while (at !== word) at = await type('ArrowLeft')
      }
      expect([...visited].filter((key) => key.startsWith('b')).sort()).toEqual(
        levels.map((b) => `b${b.id}`).sort(),
      )
    })

    test('括弧を押すと選ばれ、かかり先が同じ色になり、内側が開く', async ({ page }) => {
      await open(page, id)
      for (const b of levels) {
        const key = `b${b.id}`
        if (b.depth >= 2) for (const c of inside(b)) await expect(item(page, c)).toHaveCount(0)
        await press(page, key)
        expect(await pressed(page)).toEqual([key])
        expect(await page.evaluate(wordsLike, key)).toEqual(goalOf(b))
        for (const c of inside(b)) await expect(item(page, c)).toHaveCount(1)
        // もう一度押すと選択が外れ、開いた括弧は開いたまま
        await press(page, key)
        expect(await pressed(page)).toEqual([])
        for (const c of inside(b)) await expect(item(page, c)).toHaveCount(1)
      }
    })
  })
}

test('読み上げの名前', async ({ page }) => {
  await open(page, 'P01')
  await expect(page.getByRole('figure')).toHaveAccessibleName(
    'A storm hit the town, leaving many people without power.',
  )
  await expect(item(page, 'b4')).toHaveAccessibleName(
    '修飾語、分詞構文、結果、leaving から power まで',
  )
  await expect(item(page, 'w4')).toHaveAccessibleName('town 町を')
  await expect(page.locator('.dg-text').first()).toHaveAttribute('lang', 'en')
})

test('Tab で止まるのは 1 か所だけで、Escape で選択を外せる', async ({ page }) => {
  await open(page, 'P01')
  // 図の外にいるあいだは、矢印キーを使わない
  await page.keyboard.press('ArrowDown')
  expect(await pressed(page)).toEqual([])
  await page.keyboard.press('Tab')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  expect(await pressed(page)).toEqual(['b7'])
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  expect(await pressed(page)).toEqual(['w10'])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Home')
  expect(await pressed(page)).toEqual(['b5'])
  await expect(page.locator('.dg [tabindex="0"]')).toHaveCount(1)

  await page.keyboard.press('Escape')
  expect(await pressed(page)).toEqual([])
  await expect(item(page, 'b5')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('.dg :focus')).toHaveCount(0)
  await page.keyboard.press('Shift+Tab')
  await expect(item(page, 'b5')).toBeFocused()
})

test('分けた縮約形は、くっついて 1 語に見える', async ({ page }) => {
  for (const [id, parts] of [
    ['tag', ['did', 'n’t']],
    ['quote', ['I', '’m']],
    ['triple', ['should', 'n’t', '’ve']],
  ] as const) {
    await open(page, id)
    const gaps = await page.locator('.dg').evaluate(gapsBetween, parts)
    for (const gap of gaps) expect(Math.abs(gap)).toBeLessThan(0.5)
    expect(await page.locator('.dg').evaluate(labelProblems, 0)).toEqual([])
  }
})

test('並んだ語句にかかるときは、全部の語を塗る', async ({ page }) => {
  const { levels, goalOf } = load('whole')
  await open(page, 'whole')
  const both = levels.find((b) => b.from === 16)
  if (!both) throw new Error('both tired の括弧がない')
  await press(page, `b${both.id}`)
  expect(goalOf(both)).toHaveLength(15)
  expect(await page.evaluate(wordsLike, `b${both.id}`)).toEqual(goalOf(both))
})

test('形容詞は、選ぶとかかり先の名詞を塗る', async ({ page }) => {
  await open(page, 'P01')
  // many
  await press(page, 'w7')
  expect(await page.evaluate(wordsLike, 'w7')).toEqual(['w7', 'w8'])
})

test('離れたつながりは、同じ番号と、選んだときの塗りで示す', async ({ page }) => {
  await open(page, 'tag')
  await expect(page.locator('.dg-no')).toHaveText(['1', '1'])
  await press(page, 'b2')
  await expect(item(page, 'b4')).toHaveAttribute('data-tint', 'true')
  await expect(page.locator('.dg-no[data-active]')).toHaveCount(2)
  // 番号の付いた括弧がないときは、語に付ける
  await open(page, 'P07')
  await expect(item(page, 'w3').locator('.dg-no')).toHaveText('1')
})

test('読み 1 と違う括弧は線が太く、読み直し中は括弧だけが薄い', async ({ page }) => {
  await open(page, 'telescope&reading=2&faded=1')
  const lines = await page.locator('.dg-bracket').evaluateAll((els) =>
    els.map((el) => {
      const { borderBottomWidth, opacity } = getComputedStyle(el, '::before')
      return [(el as HTMLElement).dataset.key, borderBottomWidth, opacity]
    }),
  )
  expect(lines).toEqual([
    ['b1', '2px', '0.35'],
    ['b2', '2px', '0.35'],
    ['b3', '4px', '0.35'],
    ['b4', '4px', '0.35'],
  ])
  await expect(page.locator('.dg-text').first()).toHaveCSS('opacity', '1')
})

test('解析が 1 行ずつ届いても、語の行と選択は動かない', async ({ page }) => {
  const { lines } = load('relative')
  await open(page, 'relative#0')
  await expect(page.locator('.dg-bracket')).toHaveCount(0)
  await press(page, 'w5')
  const top = await item(page, 'w0').boundingBox()
  for (let n = 1; n <= lines; n++) {
    await page.evaluate((hash) => {
      location.hash = hash
    }, `${n}`)
    await expect(page.locator('.dg-gloss:not(:empty)')).toHaveCount(n - 1)
    expect(await pressed(page)).toEqual(['w5'])
    await expect(item(page, 'w5')).toBeFocused()
    const now = await item(page, 'w0').boundingBox()
    expect([now?.x, now?.y, now?.height]).toEqual([top?.x, top?.y, top?.height])
    expect(await page.locator('.dg').evaluate(labelProblems, 0)).toEqual([])
  }
})

for (const colorScheme of ['light', 'dark'] as const)
  test(`文字の読みやすさ(${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    for (const [query, key] of [
      ['P01', 'b7'],
      ['tag', 'b2'],
      ['P01', 'b4'],
      ['telescope&reading=2&faded=1', 'b3'],
    ] as const) {
      await open(page, query)
      await press(page, key)
      expect(await page.locator('.dg').evaluate(lowestContrast)).toBeGreaterThanOrEqual(4.5)
    }
  })

test('ページ全体のボタンの見た目が、図に混ざらない', async ({ page }) => {
  await open(page, 'P01')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowDown')
  if (!test.info().project.use.hasTouch) await item(page, 'w1').hover()
  const before = await page.locator('.dg').evaluate(looks)
  for (const file of ['app.css', 'theme.css'])
    await page.addStyleTag({ path: `src/client/${file}` })
  expect(await page.locator('.dg').evaluate(looks)).toEqual(before)
})

// ---------------------------------------------------------------------------
// ページの中で動かす関数
// ---------------------------------------------------------------------------

/** 札の重なり、括弧からのはみ出し、画面の外への隠れを探す。at は横の位置で、0 が左端、1 が右端 */
function labelProblems(dg: Element, at: number): string[] {
  dg.scrollLeft = at * (dg.scrollWidth - dg.clientWidth)
  const view = dg.getBoundingClientRect()
  const problems: string[] = []
  const rows = new Map<string, { name: string; left: number; right: number }[]>()
  const textOf = (el: Element) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect()
  }
  const add = (row: string, name: string, { left, right }: DOMRect) =>
    rows.set(row, [...(rows.get(row) ?? []), { name, left, right }])

  for (const word of dg.querySelectorAll('.dg-text')) add('語', word.textContent, textOf(word))
  for (const gloss of dg.querySelectorAll('.dg-gloss')) {
    if (gloss.textContent) add('意味', gloss.textContent, textOf(gloss))
  }
  for (const bracket of dg.querySelectorAll<HTMLElement>('.dg-bracket')) {
    const cell = bracket.getBoundingClientRect()
    const label = textOf(bracket.querySelector('.dg-label') as Element)
    const name = `${bracket.dataset.key} ${bracket.textContent}`
    add(bracket.style.gridRow, name, label)
    if (label.left < cell.left || label.right > cell.right || label.bottom > cell.bottom)
      problems.push(`${name} が括弧からはみ出す`)
    const visible = Math.min(cell.right, view.right) - Math.max(cell.left, view.left)
    if (visible > label.width + 24 && (label.left < view.left || label.right > view.right))
      problems.push(`${name} が見えない`)
  }
  for (const row of rows.values()) {
    row.sort((a, b) => a.left - b.left)
    row.forEach((a, n) => {
      const b = row[n + 1]
      if (b && a.right > b.left + 0.5) problems.push(`${a.name} と ${b.name} が重なる`)
    })
  }
  return problems
}

/** フォーカスのあるものと、それが見えているか。画面より長い括弧は、画面いっぱいに見えていればよい */
function focused() {
  const el = document.activeElement as HTMLElement
  const view = (el.closest('.dg') ?? el).getBoundingClientRect()
  const at = el.getBoundingClientRect()
  const visible =
    at.width <= view.width
      ? at.left >= view.left && at.right <= view.right
      : at.left < view.left + 13 && at.right > view.right - 13
  return { key: el.dataset.key ?? '', pressed: el.ariaPressed, visible, moved: scrollX + scrollY }
}

/** key と同じ色で塗られている語 */
function wordsLike(key: string) {
  const fill = (el: Element | null, part?: string) =>
    el && getComputedStyle(el, part).backgroundColor
  const el = document.querySelector(`[data-key="${key}"]`)
  const color =
    fill(el) === 'rgba(0, 0, 0, 0)' ? fill(el?.firstElementChild ?? null, '::before') : fill(el)
  return [...document.querySelectorAll<HTMLElement>('.dg-word')]
    .filter((w) => [fill(w, '::before'), fill(w.firstElementChild, '::before')].includes(color))
    .map((w) => w.dataset.key)
}

/** 縮約形の切れ目のすき間。語と意味の両方を測る */
function gapsBetween(dg: Element, parts: readonly string[]): number[] {
  const words = [...dg.querySelectorAll('.dg-word')]
  const start = words.findIndex((w) => w.getAttribute('data-join') === 'next')
  const edges = (el: Element | undefined, find: string) => {
    const walker = document.createTreeWalker(el as Element, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      if (walker.currentNode.textContent !== find) continue
      const range = document.createRange()
      range.selectNodeContents(walker.currentNode)
      return range.getBoundingClientRect()
    }
    throw new Error(`${find} がない`)
  }
  return parts.slice(1).map((part, n) => {
    const left = edges(words[start + n], parts[n] ?? '')
    return edges(words[start + n + 1], part).left - left.right
  })
}

/** 図の中の文字と背景の明るさの比の、いちばん低いもの */
function lowestContrast(dg: Element): number {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!canvas) throw new Error('canvas が使えない')
  /** 下から順に色を重ねて、明るさを出す */
  const light = (colors: string[]) => {
    for (const color of colors) {
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
    }
    const [r = 0, g = 0, b = 0] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    )
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const fills = (el: Element | null): string[] =>
    el
      ? [
          ...fills(el.parentElement),
          getComputedStyle(el).backgroundColor,
          getComputedStyle(el, '::before').backgroundColor,
        ]
      : ['white']
  return Math.min(
    ...[...dg.querySelectorAll('.dg-text, .dg-gloss, .dg-main, .dg-sub, .dg-no')].map((el) => {
      const back = light(fills(el))
      const text = light([...fills(el), getComputedStyle(el).color])
      return (Math.max(back, text) + 0.05) / (Math.min(back, text) + 0.05)
    }),
  )
}

/** 図の中の、すべての見た目の値。変数は、使った結果だけを見る */
function looks(dg: Element): string[] {
  return [dg, ...dg.querySelectorAll('*')].flatMap((el, n) =>
    ['', '::before'].flatMap((part) => {
      const style = getComputedStyle(el, part)
      return [...style]
        .filter((name) => !name.startsWith('--'))
        .map((name) => `${n} ${el.className}${part} ${name}: ${style.getPropertyValue(name)}`)
    }),
  )
}
