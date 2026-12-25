import type { Func, Kind, LinkType, PatternId, PatternNo, Pos, Role } from './grammar'

/** 語。コードが分ける。glue は前の語と空白なしでつながる印(don’t の n’t、句読点) */
export type Token = { i: number; text: string; glue: boolean }

/** 括弧。範囲は語の番号で、両端を含む */
export type Bracket = {
  /** 1 から始まる、届いた順の番号 */
  id: number
  /** いちばん外側なら null */
  parent: number | null
  from: number
  to: number
  kind: Kind
  role: Role | null
  func: Func | null
  /** かかり先。句にかかるときは中心の語 */
  target: number | '主節' | null
  /** 副詞的なら意味(結果、目的)、動詞なら時制と態 */
  sense: string | null
  /** 文型。動詞のまとまりだけが持つ */
  pattern: PatternNo | null
  /** 目的語が括弧の外にあるときの語(a book to read の book) */
  objectAt: number | null
}

/** target は、名詞句などの中にある形容詞と副詞だけが持つ */
export type Word = { i: number; pos: Pos; gloss: string; target: number | null }

/** 離れた範囲どうしを結ぶ */
export type Link = { type: LinkType; parts: [number, number][] }

/** meaning は、この文での意味。解説と一緒に届くまでは空 */
export type Hit = { id: PatternId | '熟語'; from: number; to: number; meaning: string }

export type Reading = { brackets: Bracket[]; words: Word[]; links: Link[]; hits: Hit[] }

export type Analysis = {
  /** 規則の版 */
  version: string
  tokens: Token[]
  readings: Reading[]
  /** 読みが分かれる理由 */
  why: string | null
}

/** 検査で見つかったこと。check は「9 つの検査」の番号 */
export type Issue = { check: number; message: string }

/**
 * 解説の対象。b3 は括弧 3、w3 は語 3、p1 は 1 つ目の典型構文。
 * 読み 1 と違うところは、読み 2 の番号で 2b3 のように書く
 */
export type NoteKey = `${'' | '2'}${'b' | 'w' | 'p'}${number}`

/** 解説。訳は押されるまで画面に出さない */
export type Notes = { notes: Partial<Record<NoteKey, string>>; translation: string | null }
