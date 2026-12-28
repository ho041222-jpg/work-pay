import { calculate, totals, migrate, rawMinutes, shiftError, addDays, weekKey, absentKey } from './pay.js'

const KEY = 'work-pay'
const COLORS = 6
const $ = id => document.getElementById(id)
const today = () => new Date().toLocaleDateString('sv')
const won = n => Math.round(n).toLocaleString('ko-KR') + '원'
const hours = min => `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}`
const short = date => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`
const korean = date => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`
const weekday = date => '일월화수목금토'[new Date(date).getUTCDay()]
const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
const sumTotals = rows => rows.reduce((n, r) => n + r.total, 0)
const sumAmounts = weekly => weekly.reduce((n, w) => n + w.amount, 0)
const dot = job => `<i class="dot c${job.color}"></i>`

// 달력 칸에 들어가는 짧은 금액: 8.8만, 128만
function compact(n) {
  if (n < 10000) return Math.round(n).toLocaleString('ko-KR')
  const man = n / 10000
  return (man < 100 ? Math.floor(man * 10) / 10 : Math.floor(man)) + '만'
}

let state
try {
  state = migrate(JSON.parse(localStorage.getItem(KEY)))
  calculate(state)
} catch (error) {
  // 빈 상태로 시작하면 다음 저장 때 기존 기록을 덮어쓰므로 여기서 멈춘다.
  document.body.innerHTML = '<p class="fatal" role="alert">저장된 기록을 읽지 못했어요.<br>기록을 지키기 위해 화면을 멈췄습니다. 앱을 지우지 말고, 완전히 닫았다가 다시 열어 주세요.</p>'
  throw error
}
let currentDay = today()
let selected = currentDay
let month = selected.slice(0, 7)
let detail = 'month'
let editingShift = null
let editingJob = null

function save(next) {
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    alert('저장하지 못했습니다. 휴대폰 저장공간이나 브라우저 설정을 확인해 주세요.')
    return false
  }
  state = next
  render()
  return true
}

const line = (name, amount, cls = '') => `<li class="line ${cls}"><span>${name}</span><b>${won(amount)}</b></li>`

const weeklyOn = (calc, date) => calc.weekly.filter(w => w.date === date && !w.absent)

function calendarHtml(calc) {
  const first = weekKey(`${month}-01`)
  const cells = []
  for (let week = first; week.slice(0, 7) <= month; week = addDays(week, 7)) {
    for (let i = 0; i < 7; i++) {
      const date = addDays(week, i)
      const rows = calc.rows.filter(r => r.shift.date === date)
      const weekly = weeklyOn(calc, date)
      const amount = sumTotals(rows) + sumAmounts(weekly)
      const jobs = new Set([...rows, ...weekly].map(r => r.job))
      const color = jobs.size === 1 ? `c${[...jobs][0].color}` : ''
      const cls = `date${date.startsWith(month) ? '' : ' out'}${date === today() ? ' today' : ''}`
      cells.push(`<button class="${cls}" data-date="${date}" aria-pressed="${date === selected}" aria-label="${korean(date)} ${weekday(date)}요일${amount ? `, ${won(amount)}` : ''}">
        <span>${Number(date.slice(8))}</span>${amount ? `<small class="${color}">${compact(amount)}</small>` : ''}</button>`)
    }
    const { gross } = totals(calc, d => weekKey(d) === week)
    cells.push(`<div class="sum" aria-label="주 합계 ${won(gross)}">${gross ? compact(gross) : ''}</div>`)
  }
  return [...'월화수목금토일주'].map(d => `<div class="dow" aria-hidden="true">${d}</div>`).join('') + cells.join('')
}

function dayHtml(calc) {
  const rows = calc.rows.filter(r => r.shift.date === selected).sort((a, b) => a.shift.start.localeCompare(b.shift.start))
  const items = rows.map(r => {
    const s = r.shift
    const tags = [r.overtime && '연장', r.night && '야간', s.holiday && '휴일']
      .filter(Boolean).map(name => `<em class="tag">${name}</em>`).join('')
    return `<li><button class="line" data-shift="${s.id}">${dot(r.job)}<span>${esc(r.job.name)}${tags}<small>${s.start}–${s.end} · ${hours(r.worked)}</small></span><b>${won(r.total)}</b></button></li>`
  }).join('')
  const weekly = weeklyOn(calc, selected)
  const weeklyItems = weekly.map(w => `<li class="line">${dot(w.job)}<span>주휴수당<small>${esc(w.job.name)}</small></span><b>${won(w.amount)}</b></li>`).join('')
  const list = items + weeklyItems || '<li class="line empty">이날은 기록이 없어요</li>'
  const amount = sumTotals(rows) + sumAmounts(weekly)
  return `<div class="title"><h2>${korean(selected)} ${weekday(selected)}요일</h2>${amount ? `<b>${won(amount)}</b>` : ''}</div><ul class="group">${list}</ul>`
}

function detailHtml(t, weekly) {
  const jobs = t.byJob.length > 1 ? t.byJob.filter(j => j.gross).map(j =>
    `<li class="line">${dot(j.job)}<span>${esc(j.job.name)}<small>${hours(j.worked)}</small></span><b>${won(j.gross)}</b></li>`).join('') : ''
  const switches = weekly.map(w =>
    `<li><label class="line">${dot(w.job)}<span>주휴수당 ${won(w.amount)}<small>${esc(w.job.name)} · 결근한 주는 끄세요</small></span>
      <input type="checkbox" class="switch" data-absent="${absentKey(w.job.id, w.week)}" ${w.absent ? '' : 'checked'}></label></li>`).join('')
  const parts = [['기본급', t.base], ['주휴수당', t.weekly], ['연장수당', t.overtime], ['야간수당', t.night], ['휴일수당', t.holiday]]
    .filter(([, n]) => n).map(([name, n]) => line(name, n)).join('')
  return `<div class="net"><span>실수령액</span><strong>${won(t.net)}</strong><span>${hours(t.worked)} 근무</span></div>
    <ul class="group">${jobs}</ul><ul class="group">${switches}</ul>
    <ul class="group">${parts}${line('세전 합계', t.gross, 'total')}${line('공제 1%', -t.deduction)}</ul>`
}

function render() {
  const calc = calculate(state)
  const week = weekKey(selected)
  const m = totals(calc, d => d.startsWith(month))
  const w = totals(calc, d => weekKey(d) === week)
  $('month').textContent = `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`
  $('monthLabel').textContent = `${Number(month.slice(5))}월 실수령`
  $('monthNet').textContent = won(m.net)
  $('monthGross').textContent = `세전 ${won(m.gross)}`
  const weekName = week === weekKey(today()) ? '이번 주' : `${short(week)}–${short(addDays(week, 6))}`
  $('weekLabel').textContent = `${weekName} 실수령`
  $('weekNet').textContent = won(w.net)
  $('weekGross').textContent = `세전 ${won(w.gross)}`
  $('calendar').innerHTML = calendarHtml(calc)
  $('day').innerHTML = dayHtml(calc)
  $('detailTitle').textContent = `${detail === 'week' ? weekName : `${Number(month.slice(5))}월`} 내역`
  $('detail').innerHTML = detail === 'week' ? detailHtml(w, calc.weekly.filter(x => x.week === week)) : detailHtml(m, [])
  $('jobList').innerHTML = state.jobs.map(j =>
    `<li><button class="line" data-job="${j.id}">${dot(j)}<span>${esc(j.name)}<small>시급 ${won(j.wage)}</small></span></button></li>`).join('')
}

function select(date) {
  selected = date
  month = date.slice(0, 7)
  render()
}

function moveMonth(n) {
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n)).toISOString().slice(0, 10)
  select(today().startsWith(first.slice(0, 7)) ? today() : first)
}

function openDetail(name) {
  detail = name
  render()
  $('detailDialog').showModal()
}

// 앱을 켜 둔 채 날이 바뀌면, 오늘을 보고 있던 경우에만 새 오늘로 옮긴다.
function syncToday() {
  if (currentDay === today()) return
  const wasToday = selected === currentDay
  currentDay = today()
  if (wasToday) select(currentDay)
  else render()
}

function toggleNightBreak() {
  const { start, end } = $('shiftForm').elements
  $('nightBreak').hidden = !(start.value && end.value && rawMinutes({ start: start.value, end: end.value }).night)
}

function readShift() {
  const f = $('shiftForm').elements
  return {
    id: editingShift ?? crypto.randomUUID(), jobId: f.jobId.value, date: f.date.value, start: f.start.value, end: f.end.value,
    breakMin: Number(f.breakMin.value), nightBreakMin: $('nightBreak').hidden ? 0 : Number(f.nightBreakMin.value),
    wage: Number(f.wage.value), holiday: f.holiday.checked,
  }
}

function openShift(id) {
  editingShift = id
  const last = state.shifts.at(-1) ?? { jobId: state.jobs[0].id, start: '09:00', end: '18:00', breakMin: 60, nightBreakMin: 0 }
  const s = id ? state.shifts.find(x => x.id === id)
    : { ...last, date: selected, holiday: false, wage: state.jobs.find(j => j.id === last.jobId).wage }
  $('jobChips').innerHTML = '<legend hidden>근무지</legend>' + state.jobs.map(j =>
    `<label><input type="radio" name="jobId" value="${j.id}" ${j.id === s.jobId ? 'checked' : ''}>${dot(j)}${esc(j.name)}</label>`).join('')
  const f = $('shiftForm').elements
  for (const name of ['date', 'start', 'end', 'breakMin', 'nightBreakMin', 'wage']) f[name].value = s[name]
  f.holiday.checked = s.holiday
  $('shiftTitle').textContent = id ? '근무 수정' : '근무 추가'
  $('removeShift').hidden = !id
  $('shiftError').textContent = ''
  toggleNightBreak()
  $('shiftDialog').showModal()
}

function openJob(id) {
  editingJob = id
  const job = state.jobs.find(j => j.id === id)
  const f = $('jobForm').elements
  for (const name of ['name', 'wage']) f[name].value = job?.[name] ?? ''
  $('jobTitle').textContent = id ? '근무지 수정' : '근무지 추가'
  $('removeJob').hidden = !id
  $('jobError').textContent = ''
  $('jobDialog').showModal()
}

$('prev').onclick = () => moveMonth(-1)
$('next').onclick = () => moveMonth(1)
$('openMonth').onclick = () => openDetail('month')
$('openWeek').onclick = () => openDetail('week')
$('openJobs').onclick = () => $('jobsDialog').showModal()
$('add').onclick = () => {
  syncToday()
  state.jobs.length ? openShift(null) : openJob(null)
}
$('addJob').onclick = () => openJob(null)
$('calendar').onclick = e => {
  const cell = e.target.closest('[data-date]')
  if (!cell) return
  select(cell.dataset.date)
  document.querySelector(`[data-date="${selected}"]`).focus({ preventScroll: true })
}
$('day').onclick = e => {
  const row = e.target.closest('[data-shift]')
  if (row) openShift(row.dataset.shift)
}
$('jobList').onclick = e => {
  const row = e.target.closest('[data-job]')
  if (row) openJob(row.dataset.job)
}
$('detail').onchange = e => {
  const { absent } = e.target.dataset
  const others = state.absent.filter(k => k !== absent)
  if (!save({ ...state, absent: e.target.checked ? others : [...others, absent] })) render()
}
$('jobChips').onchange = e => {
  $('shiftForm').elements.wage.value = state.jobs.find(j => j.id === e.target.value).wage
}
$('shiftForm').oninput = toggleNightBreak
$('shiftForm').onsubmit = e => {
  e.preventDefault()
  const s = readShift()
  $('shiftError').textContent = shiftError(s, state.shifts)
  if ($('shiftError').textContent) return
  if (!save({ ...state, shifts: [...state.shifts.filter(x => x.id !== s.id), s] })) return
  select(s.date)
  $('shiftDialog').close()
}
$('removeShift').onclick = () => {
  if (!confirm('이 근무를 삭제할까요?')) return
  if (save({ ...state, shifts: state.shifts.filter(x => x.id !== editingShift) })) $('shiftDialog').close()
}
$('jobForm').onsubmit = e => {
  e.preventDefault()
  const f = e.target.elements
  const old = state.jobs.find(j => j.id === editingJob)
  const job = {
    id: editingJob ?? crypto.randomUUID(), name: f.name.value.trim(), color: old?.color ?? ((state.jobs.at(-1)?.color ?? -1) + 1) % COLORS,
    wage: Number(f.wage.value),
  }
  const ok = job.name && job.wage > 0
  $('jobError').textContent = ok ? '' : '이름과 시급을 입력해 주세요.'
  if (ok && save({ ...state, jobs: old ? state.jobs.map(j => j === old ? job : j) : [...state.jobs, job] })) $('jobDialog').close()
}
$('removeJob').onclick = () => {
  const count = state.shifts.filter(s => s.jobId === editingJob).length
  if (!confirm(count ? `이 근무지와 근무 기록 ${count}개를 모두 삭제할까요? 되돌릴 수 없습니다.` : '이 근무지를 삭제할까요?')) return
  const next = {
    jobs: state.jobs.filter(j => j.id !== editingJob),
    shifts: state.shifts.filter(s => s.jobId !== editingJob),
    absent: state.absent.filter(k => !k.startsWith(absentKey(editingJob, ''))),
  }
  if (save(next)) $('jobDialog').close()
}
for (const b of document.querySelectorAll('.close')) b.onclick = () => b.closest('dialog').close()
// iOS Safari는 viewport의 확대 금지를 무시하므로 두 손가락 제스처도 막는다.
document.addEventListener('gesturestart', e => e.preventDefault())
document.addEventListener('visibilitychange', syncToday)

render()
if (!state.jobs.length) openJob(null)
navigator.serviceWorker?.register('sw.js')
