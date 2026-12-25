const DAY_LIMIT = 8 * 60
const WEEK_LIMIT = 40 * 60
const WEEKLY_PAY_MIN = 15 * 60
const DAY_MS = 86400000
// 22:00~06:00을 근무 시작일 0시부터 센 분 단위 구간 (자정을 넘는 근무 포함)
const NIGHT = [[0, 360], [1320, 1800], [2760, 2880]]

const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
const sum = (list, f) => list.reduce((total, x) => total + f(x), 0)

export const addDays = (date, n) => new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10)
export const weekKey = date => addDays(date, -((new Date(date).getUTCDay() + 6) % 7))

export function rawMinutes({ start, end }) {
  const from = toMin(start)
  const to = toMin(end) + (end < start ? 1440 : 0)
  return { total: to - from, night: sum(NIGHT, ([a, b]) => Math.max(0, Math.min(to, b) - Math.max(from, a))) }
}

export function shiftMinutes(s) {
  const { total, night } = rawMinutes(s)
  return { worked: total - s.breakMin, night: night - s.nightBreakMin }
}

function overlaps(a, b) {
  const start = s => Date.parse(s.date) / 60000 + toMin(s.start)
  return start(a) < start(b) + rawMinutes(b).total && start(b) < start(a) + rawMinutes(a).total
}

export function shiftError(s, shifts = []) {
  if (!s.date || !s.start || !s.end) return '날짜와 시간을 입력해 주세요.'
  if (!(s.wage > 0)) return '시급을 입력해 주세요.'
  if (!(s.breakMin >= 0 && s.nightBreakMin >= 0)) return '휴게시간은 0분 이상이어야 합니다.'
  const { total, night } = rawMinutes(s)
  if (total === 0) return '출근과 퇴근 시간이 같습니다.'
  if (s.breakMin >= total) return '휴게시간이 근무시간보다 깁니다.'
  if (s.nightBreakMin > Math.min(night, s.breakMin)) return '야간 휴게시간이 너무 깁니다.'
  if (s.breakMin - s.nightBreakMin > total - night) return '야간에 쉰 시간을 야간 휴게시간에 입력해 주세요.'
  const other = shifts.find(x => x.id !== s.id && overlaps(x, s))
  if (other) return `이미 기록한 근무(${Number(other.date.slice(5, 7))}월 ${Number(other.date.slice(8))}일 ${other.start}–${other.end})와 시간이 겹칩니다.`
  return ''
}

// 한 주의 근무를 시간순으로 돌며 일 8시간·주 40시간 초과분을 한 번만 연장으로 센다.
function payWeek(shifts) {
  const dayUsed = {}
  let weekUsed = 0
  return [...shifts].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(s => {
    const { worked, night } = shiftMinutes(s)
    const key = s.date + (s.holiday ? 'H' : '')
    const dayLeft = DAY_LIMIT - (dayUsed[key] ?? 0)
    const regular = Math.min(worked, dayLeft, s.holiday ? Infinity : WEEK_LIMIT - weekUsed)
    dayUsed[key] = (dayUsed[key] ?? 0) + regular
    if (!s.holiday) weekUsed += regular
    const over = worked - regular
    const won = minutes => minutes * s.wage / 60
    const premium = minutes => won(minutes) * 0.5
    const base = won(worked), nightPay = premium(night)
    const overtime = s.holiday ? 0 : premium(over)
    const holiday = s.holiday ? premium(worked + over) : 0
    return { shift: s, worked, base, night: nightPay, overtime, holiday, total: base + nightPay + overtime + holiday }
  })
}

export const absentKey = (jobId, week) => `${jobId}|${week}`

// 사업장이 다르면 연장·주휴도 따로 따지므로 근무지별로 계산한다.
export function calculate({ jobs, shifts, absent }) {
  const weeks = jobs.flatMap(job => {
    const own = shifts.filter(s => s.jobId === job.id)
    return Object.entries(Object.groupBy(own, s => weekKey(s.date))).map(([week, list]) => ({ job, week, rows: payWeek(list) }))
  })
  const worked = rows => sum(rows, r => r.worked)
  return {
    jobs,
    rows: weeks.flatMap(w => w.rows.map(r => ({ ...r, job: w.job }))),
    // 주휴수당은 주의 마지막 날(일요일)에 생긴 것으로 본다.
    // shortcut: 계약시간 대신 기록한 시간으로 판단한다, 계약시간과 자주 다르면 근무지에 계약시간을 되살린다.
    weekly: weeks.filter(w => worked(w.rows) >= WEEKLY_PAY_MIN).map(({ job, week, rows }) => ({
      job, week, date: addDays(week, 6), absent: absent.includes(absentKey(job.id, week)),
      amount: Math.min(worked(rows), WEEK_LIMIT) / 5 / 60 * rows.at(-1).shift.wage,
    })),
  }
}

export function totals({ jobs, rows, weekly }, inPeriod) {
  const byJob = jobs.map(job => {
    const own = rows.filter(r => r.job === job && inPeriod(r.shift.date))
    const total = name => Math.round(sum(own, r => r[name]))
    const parts = {
      base: total('base'), overtime: total('overtime'), night: total('night'), holiday: total('holiday'),
      weekly: Math.round(sum(weekly.filter(w => w.job === job && !w.absent && inPeriod(w.date)), w => w.amount)),
    }
    const gross = sum(Object.values(parts), n => n)
    const incomeTax = Math.floor(gross * 3 / 1000) * 10
    const localTax = Math.floor(incomeTax / 100) * 10
    return { job, worked: sum(own, r => r.worked), ...parts, gross, incomeTax, localTax, net: gross - incomeTax - localTax }
  })
  const names = ['worked', 'base', 'overtime', 'night', 'holiday', 'weekly', 'gross', 'incomeTax', 'localTax', 'net']
  return { ...Object.fromEntries(names.map(n => [n, sum(byJob, j => j[n])])), byJob }
}

// 근무지가 하나뿐이던 첫 버전의 저장 데이터를 옮긴다.
export function migrate(saved) {
  if (saved?.jobs) return saved
  if (!saved?.settings) return { jobs: [], shifts: [], absent: [] }
  const job = { id: 'job-1', name: '근무지 1', color: 0, wage: saved.settings.wage }
  return {
    jobs: [job],
    shifts: saved.shifts.map(s => ({ ...s, jobId: job.id })),
    absent: saved.absent.map(week => absentKey(job.id, week)),
  }
}
