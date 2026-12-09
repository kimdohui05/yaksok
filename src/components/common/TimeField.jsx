import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon'
import styles from './Picker.module.css'

const AMPM = [{ value: 'am', label: '오전' }, { value: 'pm', label: '오후' }]
const HOURS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))                       // 1 ~ 12
const MINUTES = Array.from({ length: 12 }, (_, i) => ({ value: i * 5, label: String(i * 5).padStart(2, '0') }))  // 5분 단위

// 빠른 선택 (누르면 휠이 그 시간으로 이동)
const PRESETS = [
  { label: '아침', time: '08:00' },
  { label: '점심', time: '12:30' },
  { label: '저녁', time: '18:30' },
]

// 휠 한 칸 높이(px). Picker.module.css 의 --wheel-item 과 같은 값
const ITEM_H = 44

// 분은 5분 단위로 맞춤 (예전에 1분 단위로 저장한 시간도 가까운 5분으로 보여줌)
const roundMinute = (m) => Math.min(55, Math.round(m / 5) * 5)

// 24시간 → { ampm, hour(1~12), minute(5분 단위) }
const fromHM = (h, m) => ({ ampm: h < 12 ? 'am' : 'pm', hour: h % 12 === 0 ? 12 : h % 12, minute: roundMinute(m) })

// "13:05" → { ampm: 'pm', hour: 1, minute: 5 }, 값이 없으면 현재 시각
const parse = (str) => {
  if (!str) {
    const now = new Date()
    return fromHM(now.getHours(), now.getMinutes())
  }
  const [h, m] = str.split(':').map(Number)
  return fromHM(h, m)
}

const toStr = ({ ampm, hour, minute }) => {
  const h24 = (hour % 12) + (ampm === 'pm' ? 12 : 0)
  return `${String(h24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

// "13:05" → "오후 1:05" (저장된 값 그대로 표시)
const formatTimeLabel = (str) => {
  if (!str) return ''
  const [h, m] = str.split(':').map(Number)
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}`
}

// 위아래로 굴려서 고르는 휠 한 줄 (스크롤 스냅)
// - 마우스 휠·터치로 굴리면: 멈췄을 때 가운데 칸이 선택값
// - 마우스로 잡고 끌기(드래그)도 가능
// - 빠른 선택처럼 코드로 굴릴 때는 지나가는 중간 칸을 선택값으로 쓰지 않고, 멈추면 정확한 칸에 맞춤
function Wheel({ items, value, onChange, label }) {
  const ref = useRef(null)
  const emittedRef = useRef(value)   // 마지막으로 정해진 값 (이 값이 바깥에서 다시 오면 스크롤하지 않음)
  const autoRef = useRef(false)      // 코드로 굴리는 중
  const settleTimer = useRef(null)
  const dragRef = useRef(null)       // 마우스 드래그 상태 { y, top, moved }
  const index = Math.max(0, items.findIndex(it => it.value === value))
  const [centerIdx, setCenterIdx] = useState(index) // 굴리는 동안 가운데 칸 강조용

  const clampIdx = (i) => Math.min(items.length - 1, Math.max(0, i))
  const indexAt = () => clampIdx(Math.round((ref.current?.scrollTop || 0) / ITEM_H))

  const emit = (i) => {
    const next = items[i].value
    if (next !== emittedRef.current) {
      emittedRef.current = next
      onChange(next)
    }
  }

  // 스크롤이 멈췄을 때 (마지막 스크롤 후 120ms)
  const settle = () => {
    const el = ref.current
    if (!el || dragRef.current) return
    const i = indexAt()
    if (autoRef.current) {
      // 코드로 굴린 경우: 목표 칸에서 벗어났으면 바로 맞춤 (값은 이미 정해져 있음)
      autoRef.current = false
      const target = clampIdx(items.findIndex(it => it.value === emittedRef.current))
      if (Math.abs(el.scrollTop - target * ITEM_H) > 1) el.scrollTop = target * ITEM_H
      setCenterIdx(target)
      return
    }
    // 사용자가 굴린 경우: 가운데 칸을 선택값으로
    emit(i)
    if (Math.abs(el.scrollTop - i * ITEM_H) > 1) el.scrollTop = i * ITEM_H
  }

  const scheduleSettle = () => {
    clearTimeout(settleTimer.current)
    settleTimer.current = setTimeout(settle, 120)
  }

  // 코드로 i번째 칸까지 굴리기
  const scrollToIndex = (i, smooth = true) => {
    const el = ref.current
    if (!el) return
    setCenterIdx(i)
    if (Math.abs(el.scrollTop - i * ITEM_H) <= 1) return // 이미 그 자리
    autoRef.current = true
    el.scrollTo({ top: i * ITEM_H, behavior: smooth ? 'smooth' : 'auto' })
    scheduleSettle() // 스크롤 이벤트가 안 와도 상태가 풀리도록
  }

  // 처음 열 때: 애니메이션 없이 바로 그 위치로
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = index * ITEM_H
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => clearTimeout(settleTimer.current), [])

  // 바깥에서 값이 바뀌면 (빠른 선택 등) 그 위치로 부드럽게 이동
  useEffect(() => {
    if (value === emittedRef.current) return
    emittedRef.current = value
    scrollToIndex(index)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, index])

  const handleScroll = () => {
    if (!autoRef.current) setCenterIdx(indexAt())
    scheduleSettle()
  }

  // 칸을 클릭하면 그 칸 선택
  const select = (i) => {
    if (dragRef.current?.moved) return
    emit(i)
    scrollToIndex(i)
  }

  // ── 마우스 드래그 (터치는 브라우저 기본 스크롤 사용) ──
  const onPointerDown = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    autoRef.current = false
    dragRef.current = { y: e.clientY, top: ref.current.scrollTop, moved: false, id: e.pointerId }
  }
  const onPointerMove = (e) => {
    const d = dragRef.current
    if (!d) return
    const dy = e.clientY - d.y
    if (!d.moved && Math.abs(dy) > 4) {
      d.moved = true
      ref.current.setPointerCapture(d.id)
      ref.current.style.scrollSnapType = 'none' // 끄는 동안은 칸에 붙지 않게
    }
    if (d.moved) {
      ref.current.scrollTop = d.top - dy
      setCenterIdx(indexAt())
    }
  }
  const onPointerUp = () => {
    const d = dragRef.current
    if (!d) return
    if (d.moved) {
      ref.current.style.scrollSnapType = ''
      const i = indexAt()
      emit(i)
      scrollToIndex(i)
      // 끌기가 끝난 직후의 클릭은 무시
      setTimeout(() => { dragRef.current = null }, 0)
    } else {
      dragRef.current = null
    }
  }

  return (
    <div
      ref={ref}
      className={styles.wheel}
      onScroll={handleScroll}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      role="listbox"
      aria-label={label}
    >
      {items.map((it, i) => (
        <div
          key={it.value}
          role="option"
          aria-selected={it.value === value}
          className={`${styles.wheelItem} ${i === centerIdx ? styles.wheelItemActive : ''}`}
          onClick={() => select(i)}
        >
          {it.label}
        </div>
      ))}
    </div>
  )
}

// 앱 디자인에 맞춘 시간 선택: 빠른 선택(아침/점심/저녁) + 휠(오전/오후 · 시 · 분 5분 단위)
// value / onChange 는 'HH:mm' 문자열, error 면 빨간 테두리 (예: 저장할 때 빈 칸)
export default function TimeField({ value, onChange, placeholder = '시간 선택', error = false }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => parse(value))

  const openSheet = () => {
    setDraft(parse(value))
    setOpen(true)
  }

  const confirm = () => {
    onChange(toStr(draft))
    setOpen(false)
  }

  const set = (key) => (v) => setDraft(d => ({ ...d, [key]: v }))
  const draftStr = toStr(draft)

  return (
    <>
      <button type="button" className={`${styles.field} ${error ? styles.fieldError : ''}`} onClick={openSheet}>
        <span className={value ? styles.fieldValue : styles.fieldPlaceholder}>
          {value ? formatTimeLabel(value) : placeholder}
        </span>
        <Icon name="clock" size={18} className={styles.fieldIcon} />
      </button>

      {open && createPortal(
        <div className={styles.overlay} onClick={() => setOpen(false)}>
          <div className={styles.sheet} onClick={e => e.stopPropagation()}>
            <div className={styles.handle} />
            <div className={styles.timePreview}>{formatTimeLabel(draftStr)}</div>

            <div className={styles.presetRow}>
              {PRESETS.map(p => (
                <button
                  type="button"
                  key={p.label}
                  className={`${styles.presetBtn} ${draftStr === p.time ? styles.presetActive : ''}`}
                  onClick={() => setDraft(parse(p.time))}
                >
                  <span className={styles.presetLabel}>{p.label}</span>
                  <span className={styles.presetTime}>{formatTimeLabel(p.time).split(' ')[1]}</span>
                </button>
              ))}
            </div>

            <div className={styles.wheelBox}>
              <div className={styles.wheelHighlight} />
              <Wheel items={AMPM} value={draft.ampm} onChange={set('ampm')} label="오전/오후" />
              <Wheel items={HOURS} value={draft.hour} onChange={set('hour')} label="시" />
              <Wheel items={MINUTES} value={draft.minute} onChange={set('minute')} label="분" />
            </div>

            <button type="button" className={styles.confirmBtn} onClick={confirm}>확인</button>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}
