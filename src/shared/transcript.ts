import type { Segment } from './types.ts'

export const summaryWindowMs = 120_000
export const transcriptText = (segment:Segment) => segment.corrected ?? segment.raw

export function needsChineseTranslation(value:string) {
  if (!/[a-z]{2}/i.test(value)) return false
  return !/\p{Script=Han}/u.test(value) || /\b[a-z]{2,}(?:[ ,]+[a-z]{2,}){2}/i.test(value)
}
