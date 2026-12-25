/** Workers と Bun は、.txt を文字列として読み込む */
declare module '*.txt' {
  const text: string
  export default text
}
