import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shiftMinutes, shiftError, weekKey, calculate, totals, migrate } from './pay.js'

const job = { id: 'a', name: '카페', wage: 10000 }
const shift = (date, start, end, extra = {}) =>
  ({ id: date + start, jobId: 'a', date, start, end, breakMin: 0, nightBreakMin: 0, holiday: false, wage: 10000, ...extra })
const pay = (shifts, absent = [], month = '2026-12') =>
  totals(calculate({ jobs: [job], shifts, absent }), date => date.startsWith(month))

// 2026-12-07(월) ~ 12-13(일)
const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']

test('주는 월요일에 시작한다', () => {
  assert.equal(weekKey('2026-12-07'), '2026-12-07')
  assert.equal(weekKey('2026-12-13'), '2026-12-07')
  assert.equal(weekKey('2027-01-01'), '2026-12-28')
})

test('자정을 넘긴 근무와 야간시간, 야간 휴게를 계산한다', () => {
  assert.deepEqual(shiftMinutes(shift(days[0], '18:00', '02:00', { breakMin: 60, nightBreakMin: 30 })), { worked: 420, night: 210 })
  assert.deepEqual(shiftMinutes(shift(days[0], '05:00', '09:00')), { worked: 240, night: 60 })
  assert.deepEqual(shiftMinutes(shift(days[0], '23:00', '22:30')), { worked: 1410, night: 450 })
})

test('잘못된 입력을 거른다', () => {
  assert.equal(shiftError(shift(days[0], '09:00', '18:00', { breakMin: 60 })), '')
  assert.ok(shiftError(shift(days[0], '09:00', '09:00')))
  assert.ok(shiftError(shift(days[0], '09:00', '10:00', { breakMin: 60 })))
  assert.ok(shiftError(shift(days[0], '09:00', '18:00', { breakMin: -1 })))
  assert.ok(shiftError(shift(days[0], '18:00', '23:00', { breakMin: 30, nightBreakMin: 40 })))
  assert.ok(shiftError(shift(days[0], '21:00', '02:00', { breakMin: 90 })))
  assert.ok(shiftError(shift(days[0], '09:00', '18:00', { wage: 0 })))
  assert.ok(shiftError(shift('', '09:00', '18:00')))
})

test('시간이 겹치는 근무를 막는다', () => {
  const night = shift(days[0], '20:00', '07:00')
  assert.ok(shiftError({ ...night, id: 'new' }, [night]))
  assert.ok(shiftError(shift(days[1], '06:59', '09:00', { jobId: 'b' }), [night]))
  assert.equal(shiftError(shift(days[1], '07:00', '09:00'), [night]), '')
  assert.equal(shiftError(shift(days[0], '09:00', '20:00'), [night]), '')
  assert.equal(shiftError({ ...night, end: '06:00' }, [night]), '')
})

test('하루 8시간 초과분에 연장수당 50%를 더한다', () => {
  const r = pay([shift(days[0], '09:00', '19:00')])
  assert.equal(r.base, 100000)
  assert.equal(r.overtime, 10000)
})

test('같은 날 나눠 일해도 합쳐서 8시간을 넘으면 연장이다', () => {
  const r = pay([shift(days[0], '08:00', '13:00'), shift(days[0], '14:00', '19:00')])
  assert.equal(r.overtime, 10000)
})

test('주 40시간 초과분은 하루 8시간 이하여도 연장이다', () => {
  assert.equal(pay(days.map(d => shift(d, '09:00', '17:00'))).overtime, 40000)
})

test('일 연장과 주 연장을 중복 계산하지 않는다', () => {
  assert.equal(pay(days.slice(0, 5).map(d => shift(d, '09:00', '19:00'))).overtime, 50000)
})

test('휴일근무는 8시간까지 50%, 초과분은 100%를 더한다', () => {
  const r = pay([shift('2026-12-25', '09:00', '19:00', { holiday: true })])
  assert.equal(r.holiday, 60000)
  assert.equal(r.overtime, 0)
})

test('야간수당은 연장수당과 함께 더해진다', () => {
  const r = pay([shift(days[0], '14:00', '00:00')])
  assert.equal(r.overtime, 10000)
  assert.equal(r.night, 10000)
})

test('주휴수당은 기록한 시간이 주 15시간 이상이면 붙고 40시간이 상한이다', () => {
  const week = (n, end) => days.slice(0, n).map(d => shift(d, '09:00', end))
  assert.equal(pay(week(3, '13:59')).weekly, 0)
  assert.equal(pay(week(3, '14:00')).weekly, 30000)
  assert.equal(pay(week(4, '14:00')).weekly, 40000)
  assert.equal(pay(week(6, '18:00')).weekly, 80000)
})

test('결근한 주는 주휴수당이 없다', () => {
  assert.equal(pay(days.slice(0, 3).map(d => shift(d, '09:00', '14:00')), ['a|' + days[0]]).weekly, 0)
})

test('월을 걸친 주는 근무는 날짜별로, 주휴수당은 일요일이 속한 달에 넣는다', () => {
  const s = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map(d => shift(d, '09:00', '17:00'))
  const dec = pay(s), jan = pay(s, [], '2027-01')
  assert.deepEqual([dec.base, dec.overtime, dec.weekly], [320000, 0, 0])
  assert.deepEqual([jan.base, jan.overtime, jan.weekly], [160000, 40000, 80000])
})

test('시급이 바뀌어도 지난 근무는 기록된 시급으로 계산한다', () => {
  assert.equal(pay([shift(days[0], '09:00', '10:00', { wage: 9000 })]).base, 9000)
})

test('소득세 3%와 지방소득세 0.3%를 10원 미만 버림으로 공제한다', () => {
  const r = pay([shift(days[0], '09:00', '10:00', { wage: 12345 })])
  assert.deepEqual([r.gross, r.incomeTax, r.localTax, r.net], [12345, 370, 30, 11945])
})

test('주 수익은 월을 걸쳐도 월~일 전체와 주휴수당을 합친다', () => {
  const shifts = ['2026-12-31', '2027-01-01'].map(d => shift(d, '09:00', '17:00'))
  const week = totals(calculate({ jobs: [job], shifts, absent: [] }), d => weekKey(d) === '2026-12-28')
  assert.equal(week.gross, 80000 * 2 + 32000)
})

test('연장과 주휴는 근무지별로 따로 계산하고 공제도 근무지별로 한다', () => {
  const jobs = [job, { ...job, id: 'b', name: '편의점' }]
  const shifts = [shift(days[0], '08:00', '14:00'), shift(days[0], '15:00', '21:00', { jobId: 'b', wage: 12345 })]
  const r = totals(calculate({ jobs, shifts, absent: [] }), d => d.startsWith('2026-12'))
  assert.equal(r.overtime, 0)
  assert.equal(r.weekly, 0)
  assert.deepEqual(r.byJob.map(j => [j.job.id, j.gross]), [['a', 60000], ['b', 74070]])
  assert.equal(r.incomeTax, 1800 + 2220)
  assert.equal(r.net, r.gross - r.incomeTax - r.localTax)
})

test('근무지가 하나뿐이던 예전 기록을 잃지 않고 옮긴다', () => {
  const { jobId, ...old } = shift(days[0], '09:00', '14:00')
  const next = migrate({ shifts: [old], absent: [days[0]], settings: { wage: 10000, weeklyHours: 20, fivePlus: true } })
  assert.equal(next.jobs.length, 1)
  assert.equal(next.jobs[0].wage, 10000)
  assert.equal(next.shifts[0].jobId, next.jobs[0].id)
  assert.deepEqual(next.absent, [`${next.jobs[0].id}|${days[0]}`])
  assert.equal(migrate(next), next)
  assert.deepEqual(migrate(null), { jobs: [], shifts: [], absent: [] })
  assert.deepEqual(migrate({ shifts: [], absent: [], settings: null }).jobs, [])
})
