/** サイト全体のテスト。モデルの代わりに、dev/server.ts が正しい解析を返す */
import { readFileSync } from 'node:fs'
import { test as base, expect, type Page } from '@playwright/test'
import { readCorpus } from '../src/shared/corpus'

/** どの画面でも、コンソールに失敗が出ず、ページが横にはみ出さないことを確かめる */
const test = base.extend<{ page: Page }>({
  baseURL: 'http://localhost:8788',
  page: async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => {
      // 上限や期限切れの返事(4xx)は、画面に出しているので数えない
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource'))
        errors.push(m.text())
    })
    await use(page)
    expect(errors).toEqual([])
    expect(
      await page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement
        return scrollWidth - clientWidth
      }),
    ).toBeLessThanOrEqual(0)
  },
})

const LONG = readCorpus(
  readFileSync(new URL('../test/shared/structures.txt', import.meta.url), 'utf8'),
).find((e) => e.id === 'long')?.sentence as string

/** 解析は保存して使い回すので、届くまでのようすは、最初に頼んだ 1 回しか見られない */
const onlyOnce = () =>
  test.skip(test.info().project.name !== 'landscape', '届くまでのようすは、1 つの大きさで見る')

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const explanation = (page: Page) => page.locator('.explanation')

async function ask(page: Page, text: string) {
  await page.getByRole('textbox', { name: '英文' }).fill(text)
  await button(page, '解析する').click()
}

/** サーバーに解析を頼んだ回数を数える */
function countRequests(page: Page): () => number {
  let count = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/analyze')) count++
  })
  return () => count
}

test('何も入れていない: 入力欄と例文 4 つがあり、例文はモデルを呼ばずに開く', async ({ page }) => {
  const requests = countRequests(page)
  await page.goto('/')
  await expect(page.getByText('個人情報は入れないでください')).toBeVisible()
  await expect(page.locator('.list li')).toHaveCount(4)

  await button(page, 'A storm hit the town, leaving many people without power.').click()
  await expect(heading(page)).toHaveText('第 3 文型 + 分詞構文(結果)')
  await expect(page).toHaveURL('/?example=P01')
  await button(page, '補語、前置詞句、without から power まで').click()
  await expect(explanation(page)).toContainText('C′ の前置詞句。形容詞的で、people にかかる。')
  await expect(explanation(page)).toContainText('「人々が電気なしである」という関係になるので')
  await expect(explanation(page)).toBeInViewport({ ratio: 1 })

  await button(page, 'やさしい言い方').click()
  await expect(explanation(page).locator('.easy li')).toHaveCount(2)
  await button(page, '訳を見る').click()
  await expect(page.locator('.panel')).toHaveText('嵐が町を襲い、多くの人が停電に見舞われた。')
  await expect(page.locator('.panel')).toBeInViewport({ ratio: 1 })

  await button(page, '同じ構文の例文').click()
  await expect(page.locator('.examples li')).toHaveCount(3)
  await button(page, /^The bridge collapsed/).click()
  await expect(heading(page)).toHaveText('第 1 文型 + 分詞構文(結果)')
  expect(requests()).toBe(0)
})

test('解析中: 入れた文をすぐ出し、括弧と意味のあとに解説が届く', async ({ page }) => {
  onlyOnce()
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/notes/*', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/')
  await ask(page, 'She was listening with her eyes closed.')
  await expect(heading(page)).toHaveText('解析中…')
  await expect(page.locator('.dg-word')).toHaveCount(7)
  await expect(heading(page)).toHaveText('第 1 文型')
  await expect(page.locator('.dg-gloss').first()).toHaveText('彼女は')

  // 解説がまだ届いていないあいだも、決まった部分は読める
  await button(page, /付帯状況/).click()
  await expect(explanation(page)).toContainText('listening にかかる。')
  await expect(explanation(page)).toContainText('準備中…')
  // 典型構文も、この文での意味が届くまでは、いつもの意味を出す
  await expect(page.locator('.card')).toContainText('付帯状況「O が〜の状態で」')
  release()
  await expect(explanation(page)).toContainText('with + 名詞 + 状態の形。')
  await expect(page.locator('.card')).toContainText('目を閉じた状態で')
})

test('読み直し中: 検査に落ちたら薄くして、作り直した結果に置き換える', async ({ page }) => {
  onlyOnce()
  await page.goto('/')
  await ask(page, LONG)
  await expect(heading(page)).toHaveText('読み直し中…')
  await expect(page.locator('.dg')).toHaveAttribute('data-faded')
  await expect(page.locator('.dg-bracket').first()).toBeVisible()
  await expect(heading(page)).toContainText('文型')
  await expect(page.locator('.dg')).not.toHaveAttribute('data-faded')
})

test('解説だけ失敗: 括弧は残り、「もう一度」で作り直せる', async ({ page }) => {
  onlyOnce()
  await page.goto('/')
  await ask(page, 'No sooner had I sat down than the phone rang.')
  await button(page, /^修飾語、副詞節/).click()
  await expect(explanation(page)).toContainText('そう読む理由を作れませんでした。')
  await expect(page.locator('.dg-bracket').first()).toBeVisible()
  await button(page, 'もう一度').click()
  await expect(explanation(page)).toContainText('「座るとすぐに鳴った」となる')
})

test('解析できない: 理由と、次にできることを言う', async ({ page }) => {
  await page.goto('/')
  const alert = page.getByRole('alert')
  await button(page, '解析する').click()
  await expect(alert).toHaveText('英文を 1 文入れてください。')
  await ask(page, 'これは日本語です。')
  await expect(alert).toHaveText('英文ではないようです。英語の文を入れてください。')
  await ask(page, `${'very '.repeat(60)}long.`)
  await expect(alert).toContainText('長すぎます(61 語)。')

  await ask(page, 'Colorless green ideas sleep furiously.')
  await expect(heading(page)).toHaveText('解析できませんでした')
  await expect(alert).toContainText('つづりを確かめるか、短く区切って')
  await expect(page.locator('.dg-bracket')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: '英文' })).toHaveValue(
    'Colorless green ideas sleep furiously.',
  )
  await expect(button(page, 'もう一度')).toBeVisible()

  await ask(page, 'The line is very busy.')
  await expect(alert).toContainText('AI が混んでいます。')
})

test('上限に達した: 戻る時刻を言い、例文と履歴は開ける', async ({ page }) => {
  await page.goto('/')
  await ask(page, 'I was too tired to cook.')
  await expect(button(page, '共有')).toBeVisible()

  for (const [code, text] of [
    ['limit_you', '1 日に新しく解析できる数に達しました。'],
    ['limit_day', '今日はサイト全体の上限に達しました。'],
    ['limit_month', '今月はサイト全体の上限に達しました。'],
  ]) {
    await page.route('**/api/analyze', (route) =>
      route.fulfill({
        status: 429,
        body: `${JSON.stringify({ type: 'error', code, resetAt: '2027-02-03T00:00:00.000Z' })}\n`,
      }),
    )
    await ask(page, 'Something new.')
    await expect(page.getByRole('alert')).toContainText(`${text}2 月 3 日の朝 9 時に戻ります。`)
    await expect(button(page, 'もう一度')).toHaveCount(0)
  }

  await page.goto('/')
  await button(page, 'My hobby is reading.').click()
  await expect(heading(page)).toHaveText('第 2 文型')
  await page.goto('/')
  await button(page, /^I was too tired/).click()
  await expect(button(page, '共有')).toBeVisible()
})

test('読みが 2 つある文: 切り替えると、違う括弧が太くなる', async ({ page }) => {
  await page.goto('/?example=telescope')
  await expect(page.locator('.why')).toContainText('saw(見た手段)にも the man(持ち物)にも')
  await expect(button(page, '読み 1')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.dg-bracket')).toHaveCount(4)
  await button(page, '読み 2').click()
  await expect(page.locator('.dg-bracket[data-changed]')).toHaveCount(2)
  await expect(page.locator('.dg-gloss').nth(4)).toHaveText('〜を持った')
  await button(page, '前置詞句、with から telescope まで').click()
  await expect(explanation(page)).toContainText('望遠鏡を持った男の人')
})

test('共有: リンクを知っている人が開け、消すと開けなくなる', async ({ page, browser }) => {
  await page.goto('/')
  await ask(page, 'It is important to sleep well.')
  await button(page, '共有').click()
  const url = await page.getByRole('textbox', { name: '共有リンク' }).inputValue()
  expect(url).toMatch(/\/s\/[\w-]{12}$/)
  await expect(page.locator('.panel')).toBeInViewport({ ratio: 1 })

  const visitor = await browser.newContext()
  const other = await visitor.newPage()
  const errors: string[] = []
  other.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await other.goto(url)
  await expect(heading(other)).toHaveText('第 2 文型')
  await expect(other).toHaveTitle('It is important to sleep well. — 読み筋')
  await button(other, /^主語、不定詞句/).click()
  await expect(explanation(other)).toContainText('本当の主語。')
  expect(errors).toEqual([])

  // 自分の端末では、開き直しても消せる
  await page.reload()
  await button(page, '共有').click()
  await button(page, '共有をやめて、リンクを消す').click()
  await expect(page.locator('.panel')).toHaveCount(0)
  await other.reload()
  await expect(heading(other)).toHaveText('開けませんでした')
  await expect(other.getByRole('alert')).toHaveText('この結果は、消されたか、期限が過ぎています。')
  await visitor.close()
})

test('間違いを知らせる', async ({ page }) => {
  await page.goto('/')
  await ask(page, 'He was kind enough to show me the way.')
  await button(page, '間違いを知らせる').click()
  await expect(button(page, '送る')).toBeDisabled()
  await page.getByRole('textbox', { name: 'どこが違いますか' }).fill('the way は「方法」では')
  await button(page, '送る').click()
  await expect(page.getByRole('status')).toHaveText('受け取りました。直す参考にします。')
})

test('履歴: 開いた文が残り、モデルを呼ばずに開き、消せる', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '履歴' })).toHaveCount(0)
  await ask(page, 'If I had time, I would join you.')
  await expect(button(page, '共有')).toBeVisible()
  await page.getByRole('link', { name: '読み筋' }).click()
  const requests = countRequests(page)
  await button(page, 'If I had time, I would join you.').first().click()
  await expect(heading(page)).toHaveText('第 3 文型 + 副詞節(条件)')
  expect(requests()).toBe(0)
  await page.getByRole('link', { name: '読み筋' }).click()
  await button(page, '履歴から消す: If I had time, I would join you.').click()
  await expect(page.getByRole('heading', { name: '履歴' })).toHaveCount(0)
})

test('戻る・進む・再読み込みで、同じ文が開く', async ({ page }) => {
  await page.goto('/')
  await button(page, 'My hobby is reading.').click()
  await expect(heading(page)).toHaveText('第 2 文型')
  await ask(page, 'I saw him cross the street.')
  await expect(heading(page)).toHaveText('第 5 文型')
  await expect(button(page, '共有')).toBeVisible()
  await page.reload()
  await expect(heading(page)).toHaveText('第 5 文型')
  await page.goBack()
  await expect(heading(page)).toHaveText('第 2 文型')
  await page.goBack()
  await expect(page.locator('.list li').first()).toBeVisible()
  await page.goForward()
  await expect(heading(page)).toHaveText('第 2 文型')
})

test('2 文以上なら、読む文を選ぶ', async ({ page }) => {
  await page.goto('/')
  await ask(page, 'My hobby is reading. I saw the man with a telescope. Mr. Smith agrees!')
  await expect(page.locator('.list li')).toHaveCount(3)
  await button(page, 'My hobby is reading.').click()
  await expect(heading(page)).toHaveText('第 2 文型')
  await expect(button(page, 'My hobby is reading.')).toBeDisabled()
  await button(page, /telescope/).click()
  await expect(button(page, '読み 2')).toBeVisible()
})

test('Enter だけでは送らず、Ctrl + Enter で送る', async ({ page }) => {
  await page.goto('/')
  const box = page.getByRole('textbox', { name: '英文' })
  await box.fill('My hobby is reading.')
  await box.press('Enter')
  await expect(heading(page)).toHaveText('読み筋')
  await box.fill('My hobby is reading.')
  await box.press('Control+Enter')
  await expect(heading(page)).toHaveText('第 2 文型')
})

test('このサイトの読み方: 原則と規則があり、例文を開ける', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: '読み方' }).click()
  await expect(heading(page)).toHaveText('このサイトの読み方')
  await expect(page.locator('#principles > ol > li')).toHaveCount(5)
  await expect(page.locator('#rules > ol > li')).toHaveCount(9)
  await expect(page.locator('.pattern-list > li')).toHaveCount(24)
  await page.getByRole('link', { name: 'She was listening with her eyes closed.' }).click()
  await expect(page.locator('.card h2')).toContainText('P03')
})
