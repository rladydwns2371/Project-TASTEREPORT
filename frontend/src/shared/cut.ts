/** Cuts between whole characters. `slice` can leave half an emoji, which the server cannot read. */
export function cut(text: string, limit: number): string {
  return [...text].slice(0, limit).join('')
}
