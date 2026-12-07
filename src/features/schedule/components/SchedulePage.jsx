import { useState, useEffect } from 'react'
import { listMedications } from '../../medicine/api/medicationStore'
import { loadDoneCached, fetchDone, setDone } from '../../medicine/api/doseStore'
import BottomTab from '../../../components/common/BottomTab'
import Icon from '../../../components/common/Icon'
import styles from './SchedulePage.module.css'
import { showToast } from '../../../components/common/toast'

const DAYS = ['일', '월', '화', '수', '목', '금', '토']

// Jackson이 LocalTime을 배열 [H, m, s] 또는 문자열 "HH:mm:ss"로 직렬화할 수 있음
const formatTime = (alarmTime) => {
  if (!alarmTime) return null
  if (Array.isArray(alarmTime)) {
    const [h, m] = alarmTime
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  }
  // "HH:mm:ss" → "HH:mm"
  return String(alarmTime).slice(0, 5)
}


export default function SchedulePage() {
  const today = new Date()
  const [currentMonth, setCurrentMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1))
  const [selectedDate, setSelectedDate] = useState(today)
  const [showCalendar, setShowCalendar] = useState(false)
  const [showYearMonth, setShowYearMonth] = useState(false)
  const [tempYear, setTempYear] = useState(today.getFullYear())
  const [tempMonth, setTempMonth] = useState(today.getMonth())

  // 실제 약 데이터
  const [medicines, setMedicines] = useState([])
  const [loading, setLoading] = useState(true)

  // 복약 완료 상태 (날짜별, 서버 기준 — 캐시로 먼저 그림)
  const [doneSet, setDoneSet] = useState(() => loadDoneCached(today))

  // API에서 약 목록 불러오기
  useEffect(() => {
    listMedications()
      .then(data => setMedicines(data || []))
      .catch(() => setMedicines([]))
      .finally(() => setLoading(false))
  }, [])

  // 선택 날짜 변경 시 완료 상태 업데이트 (응답이 늦게 와도 다른 날짜 값으로 덮어쓰지 않음)
  useEffect(() => {
    let current = true
    setDoneSet(loadDoneCached(selectedDate))
    fetchDone(selectedDate).then(set => { if (current) setDoneSet(set) }).catch(() => {})
    return () => { current = false }
  }, [selectedDate])

  // localStorage에서 약별 처방 정보(시작일/처방일수) 불러오기
  const getPrescInfo = () => {
    try {
      return {
        startDates: JSON.parse(localStorage.getItem('medStartDates') || '{}'),
        prescDays: JSON.parse(localStorage.getItem('medPrescDays') || '{}'),
        byName: JSON.parse(localStorage.getItem('medPrescByName') || '{}'),
      }
    } catch { return { startDates: {}, prescDays: {}, byName: {} } }
  }

  // 선택 날짜를 "YYYY-MM-DD" 문자열로 변환
  const toDateStr = (date) => {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  // 처방 시작일 + 처방일수 → 마지막 복용일("YYYY-MM-DD") 계산 (시작일 포함)
  const calcEndStr = (startStr, days) => {
    const [y, m, d] = startStr.split('-').map(Number)
    const end = new Date(y, m - 1, d + Number(days) - 1)
    return toDateStr(end)
  }

  // 처방일수 / 오늘 기준 잔여일수 라벨 (예: "7일분 · 잔여 3일")
  const getPrescLabel = (startDate, days) => {
    if (!days) return null
    if (!startDate) return { text: `${days}일분`, level: 'normal' }
    const remaining = Math.ceil(
      (new Date(calcEndStr(startDate, days)) - new Date(toDateStr(new Date()))) / (1000 * 60 * 60 * 24)
    )
    if (remaining < 0) return { text: `${days}일분 · 만료`, level: 'expired' }
    if (remaining <= 3) return { text: `${days}일분 · 잔여 ${remaining}일`, level: 'warning' }
    return { text: `${days}일분 · 잔여 ${remaining}일`, level: 'normal' }
  }

  // 약 데이터를 시간대별로 그룹핑 (처방 시작일 ~ 처방 종료일 사이의 날짜에만 표시)
  const buildSchedule = () => {
    const map = {}
    const { startDates, prescDays, byName } = getPrescInfo()
    const selectedStr = toDateStr(selectedDate)

    medicines.forEach(med => {
      // id 기준 → 없으면 약 이름 기준으로 처방 정보 조회
      const nameInfo = byName[med.medicineName] || {}
      const startDate = startDates[String(med.id)] || nameInfo.startDate
      const days = prescDays[String(med.id)] || nameInfo.days

      // 시작일 이전 날짜에는 표시하지 않음
      if (startDate && selectedStr < startDate) return
      // 처방일수가 있으면 마지막 복용일 이후 날짜에도 표시하지 않음
      if (startDate && days && selectedStr > calcEndStr(startDate, days)) return

      const timeKey = formatTime(med.alarmTime)
      if (!timeKey) return
      if (!map[timeKey]) map[timeKey] = []
      map[timeKey].push({ id: med.id, name: med.medicineName, presc: getPrescLabel(startDate, days) })
    })
    // 시간 순 정렬
    return Object.fromEntries(
      Object.entries(map).sort(([a], [b]) => a.localeCompare(b))
    )
  }

  const schedule = buildSchedule()

  // 복약 완료 토글 (서버 저장, 실패하면 되돌림)
  const toggleDone = async (medId) => {
    const key = String(medId)
    const done = !doneSet.has(key)
    const date = selectedDate
    const next = new Set(doneSet)
    if (done) next.add(key)
    else next.delete(key)
    setDoneSet(next)
    try {
      await setDone(medId, done, date)
    } catch {
      setDoneSet(loadDoneCached(date))
      showToast('복용 기록을 저장하지 못했어요. 잠시 후 다시 시도해주세요.')
    }
  }

  const weekDates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(selectedDate)
    d.setDate(selectedDate.getDate() - selectedDate.getDay() + i)
    return d
  })

  const getCalendarDates = () => {
    const year = currentMonth.getFullYear()
    const month = currentMonth.getMonth()
    const firstDay = new Date(year, month, 1).getDay()
    const lastDate = new Date(year, month + 1, 0).getDate()
    const dates = []
    for (let i = 0; i < firstDay; i++) dates.push(null)
    for (let i = 1; i <= lastDate; i++) dates.push(new Date(year, month, i))
    return dates
  }

  const prevMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1))
  const nextMonth = () => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1))

  // 이전 주(-1) / 다음 주(+1): 같은 요일의 7일 전·후 날짜를 선택해서 주간 막대가 한 주씩 넘어감
  const moveWeek = (dir) => {
    const next = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + dir * 7)
    setSelectedDate(next)
    setCurrentMonth(new Date(next.getFullYear(), next.getMonth(), 1)) // 달력 팝업을 열었을 때 같은 달이 보이도록
  }

  const handleDateSelect = (date) => {
    if (!date) return
    setSelectedDate(date)
    setShowCalendar(false)
    setShowYearMonth(false)
  }

  const handleYearMonthConfirm = () => {
    setCurrentMonth(new Date(tempYear, tempMonth, 1))
    setShowYearMonth(false)
  }

  const calendarDates = getCalendarDates()
  const hasSchedule = Object.keys(schedule).length > 0

  // 완료 개수 / 상태 계산 (오늘 기준: 지난 시간 = 놓침, 이후 = 예정)
  const allItems = Object.entries(schedule).flatMap(([time, meds]) => meds.map(m => ({ ...m, time })))
  const doneCount = allItems.filter(m => doneSet.has(String(m.id))).length
  const selectedStr = toDateStr(selectedDate)
  const todayStr = toDateStr(today)
  const nowStr = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`
  const statusOf = (m, time) => {
    if (doneSet.has(String(m.id))) return 'done'
    if (selectedStr < todayStr || (selectedStr === todayStr && time < nowStr)) return 'missed'
    return 'upcoming'
  }
  const nextItem = selectedStr === todayStr
    ? allItems.find(m => !doneSet.has(String(m.id)) && m.time >= nowStr)
    : null

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <h1 className={styles.title}>일정 관리</h1>
        <button
          className={styles.monthLabel}
          onClick={() => {
            setShowCalendar(true)
            setShowYearMonth(false)
            setTempYear(currentMonth.getFullYear())
            setTempMonth(currentMonth.getMonth())
          }}
        >
          {selectedDate.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long' })}
          <Icon name="chevronDown" size={14} />
        </button>
      </header>

      {/* 주간 캘린더 */}
      <div className={styles.weekWrap}>
        <div className={styles.weekRow}>
          <button type="button" className={styles.weekArrow} onClick={() => moveWeek(-1)} aria-label="이전 주">
            <Icon name="back" size={18} />
          </button>
          {weekDates.map((d, i) => {
            const isToday = d.toDateString() === today.toDateString()
            const isSelected = d.toDateString() === selectedDate.toDateString()
            return (
              <div
                key={i}
                className={`${styles.dayItem} ${isSelected ? styles.selectedDay : ''} ${isToday && !isSelected ? styles.todayDay : ''}`}
                onClick={() => setSelectedDate(new Date(d))}
              >
                <div className={styles.dayLabel}>{DAYS[d.getDay()]}</div>
                <div className={styles.dayNum}>{d.getDate()}</div>
                {isToday && <div className={styles.todayDot} />}
              </div>
            )
          })}
          <button type="button" className={styles.weekArrow} onClick={() => moveWeek(1)} aria-label="다음 주">
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </div>

      {/* 선택된 날짜 표시 */}
      <div className={styles.selectedDateLabel}>
        {selectedDate.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}
        {allItems.length > 0 && (
          <span className={styles.doneChip}>{doneCount} / {allItems.length} 완료</span>
        )}
      </div>

      {/* 시간대별 일정 */}
      <div className={styles.scheduleList}>
        {loading ? (
          <div className={styles.emptyMsg}>불러오는 중...</div>
        ) : !hasSchedule ? (
          <div className={styles.emptyMsg}>
            <div className={styles.emptyIcon}><Icon name="pill" size={22} /></div>
            <div>등록된 약이 없어요</div>
            <div className={styles.emptyDesc}>약 탭에서 복용 중인 약을 추가해보세요</div>
          </div>
        ) : (
          Object.entries(schedule).map(([time, meds]) => (
            <div key={time} className={styles.timeBlock}>
              <div className={styles.timeLabel}>{time}</div>
              <div className={styles.medList}>
                {meds.map((m) => {
                  const status = statusOf(m, time)
                  const isNext = nextItem && nextItem.id === m.id
                  return (
                    <div
                      key={m.id}
                      className={`${styles.medItem} ${status === 'done' ? styles.done : ''} ${isNext ? styles.nextItem : ''}`}
                      onClick={() => toggleDone(m.id)}
                    >
                      <span className={styles.medName}>
                        {m.name}
                        {m.presc && (
                          <span style={{
                            display: 'flex', alignItems: 'center', gap: 3, marginTop: 2, fontSize: 11, fontWeight: 600,
                            color: m.presc.level === 'expired' ? 'var(--danger)'
                              : m.presc.level === 'warning' ? '#C98A1A' : 'var(--text-sub)',
                          }}>
                            {m.presc.text}
                            {m.presc.level === 'warning' && <Icon name="warning" size={12} />}
                          </span>
                        )}
                      </span>
                      {status === 'done' && (
                        <span className={styles.checkCircle}><Icon name="check" size={13} strokeWidth={3} /></span>
                      )}
                      {status === 'missed' && <span className={styles.missedTag}>놓침</span>}
                      {status === 'upcoming' && <span className={styles.pendingTag}>예정</span>}
                    </div>
                  )
                })}
              </div>
            </div>
          ))
        )}
      </div>

      <div className={styles.disclaimer}>
        본 서비스는 의학적 소견을 대체하지 않습니다. 반드시 의사 또는 약사와 상담하세요.
      </div>

      <div style={{ height: '80px' }} />
      <BottomTab />

      {/* 캘린더 모달 */}
      {showCalendar && (
        <div className={styles.modalOverlay} onClick={() => { setShowCalendar(false); setShowYearMonth(false) }}>
          <div className={styles.calendarModal} onClick={e => e.stopPropagation()}>
            <div className={styles.calendarHandle} />

            <div className={styles.calendarHeader}>
              <button className={styles.monthBtn} onClick={prevMonth}>‹</button>
              <button
                className={styles.calendarTitle}
                onClick={() => {
                  setShowYearMonth(!showYearMonth)
                  setTempYear(currentMonth.getFullYear())
                  setTempMonth(currentMonth.getMonth())
                }}
              >
                {currentMonth.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long' })}
              </button>
              <button className={styles.monthBtn} onClick={nextMonth}>›</button>
            </div>

            {/* 년도/월 선택 */}
            {showYearMonth && (
              <div className={styles.ymPicker}>
                <div className={styles.ymRow}>
                  <button className={styles.ymBtn} onClick={() => setTempYear(tempYear - 1)}>‹</button>
                  <span className={styles.ymLabel}>{tempYear}년</span>
                  <button className={styles.ymBtn} onClick={() => setTempYear(tempYear + 1)}>›</button>
                </div>
                <div className={styles.monthGrid}>
                  {Array.from({ length: 12 }, (_, i) => (
                    <button
                      key={i}
                      className={`${styles.monthChip} ${tempMonth === i ? styles.monthChipActive : ''}`}
                      onClick={() => setTempMonth(i)}
                    >
                      {i + 1}월
                    </button>
                  ))}
                </div>
                <button className={styles.ymConfirmBtn} onClick={handleYearMonthConfirm}>
                  확인
                </button>
              </div>
            )}

            {/* 요일 헤더 */}
            <div className={styles.calDayRow}>
              {DAYS.map(d => (
                <div key={d} className={styles.calDayLabel}>{d}</div>
              ))}
            </div>

            {/* 날짜 그리드 */}
            <div className={styles.calGrid}>
              {calendarDates.map((date, i) => {
                if (!date) return <div key={i} />
                const isToday = date.toDateString() === today.toDateString()
                const isSelected = date.toDateString() === selectedDate.toDateString()
                return (
                  <div
                    key={i}
                    className={`${styles.calDate} ${isToday ? styles.calToday : ''} ${isSelected ? styles.calSelected : ''}`}
                    onClick={() => handleDateSelect(date)}
                  >
                    {date.getDate()}
                  </div>
                )
              })}
            </div>

            <button className={styles.todayBtn} onClick={() => handleDateSelect(new Date(today))}>
              오늘로 이동
            </button>
          </div>
        </div>
      )}
    </div>
  )
}