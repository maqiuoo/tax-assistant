import { it, expect } from 'vitest'
import { parseValue, preferred, sensitive } from './state'
it.each(['450万', '４５０万円', '450만', '4.5 million', '4,500,000'])('parses %s', (s) =>
  expect(parseValue(s, 'yen')).toBe(4500000),
)
it.each(['约400万', '-1', '1,23', '0.5', '٤', '1万200', '四百多万'])('rejects %s', (s) =>
  expect(() => parseValue(s, 'yen')).toThrow(),
)
it('detects ID formats', () => {
  expect(sensitive('AB １２３４５６７８ CD')).toBe(true)
  expect(sensitive('１２３４-５６７８-９０１２')).toBe(true)
})
it('uses language preferences', () => expect(preferred('ko-KR')).toBe('ko'))
it('normalizes Japanese dates', () => expect(parseValue('令和元年5月', 'month')).toBe('2019-05'))
