import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import client from '../../../api/client'
import { getErrorMessage } from '../../../api/errorMessage'
import { checkInteractions } from '../utils/durCheck'
import { listMedications, updateMedication, deleteMedication, isLoggedIn } from '../api/medicationStore'
import BottomTab from '../../../components/common/BottomTab'
import Icon from '../../../components/common/Icon'
import DateField from '../../../components/common/DateField'
import TimeField from '../../../components/common/TimeField'
import { CATEGORIES, getCategory, setCategory, categoryStyle, findInteractions } from '../categories'
import styles from './MedicineListPage.module.css'
import { showToast } from '../../../components/common/toast'

// localStorage에서 처방 정보 불러오기
const getPrescInfo = () => {
  try {
    const startDates = JSON.parse(localStorage.getItem('medStartDates') || '{}')
    const prescDays = JSON.parse(localStorage.getItem('medPrescDays') || '{}')
    const byName = JSON.parse(localStorage.getItem('medPrescByName') || '{}')
    return { startDates, prescDays, byName }
  } catch { return { startDates: {}, prescDays: {}, byName: {} } }
}

// 처방 시작일 + 처방일수로 남은 일수 계산
const calcRemaining = (startDate, days) => {
  if (!startDate || !days) return null
  const start = new Date(startDate)
  const end = new Date(start)
  end.setDate(end.getDate() + Number(days) - 1)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diff = Math.ceil((end - today) / (1000 * 60 * 60 * 24))
  return diff
}

export default function MedicineListPage() {
  const navigate = useNavigate()
  const [medicines, setMedicines] = useState([])
  const [loading, setLoading] = useState(true)
  const [aiModal, setAiModal] = useState(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [aiText, setAiText] = useState('')
  const [drugInfo, setDrugInfo] = useState(null)
  // Gemini 약 정보 요약 (GET /api/drugs/summary): { efficacy, foods, foodBasis, notice } / 못 찾으면 null
  const [summary, setSummary] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryError, setSummaryError] = useState('')
  const summaryReqId = useRef(0) // 모달을 닫거나 다른 약을 누른 뒤 늦게 온 응답은 버림
  const [showDetail, setShowDetail] = useState(false) // "자세한 설명 보기" 펼침 여부 (공공데이터 풀 설명)
  // e약은요 정보가 없을 때 대신 보여줄 병용금기 목록: [{ name, reason }]
  const [tabooList, setTabooList] = useState([])
  // 등록된 내 약 중 병용금기인 약: [{ name, reasons }]
  const [myTaboo, setMyTaboo] = useState([])
  const [editModal, setEditModal] = useState(null)
  const [editForm, setEditForm] = useState({ medicineName: '', alarmTime: '', startDate: '', days: '', category: '' })
  const [menuId, setMenuId] = useState(null)
  const [showWarning, setShowWarning] = useState(false)
  const [editSaving, setEditSaving] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [prescInfo, setPrescInfo] = useState({ startDates: {}, prescDays: {}, byName: {} })

  const fetchMedicines = useCallback(async () => {
    try {
      setLoading(true)
      setMedicines(await listMedications())
    } catch (err) {
      console.error('약 목록 불러오기 실패', err)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchMedicines()
    setPrescInfo(getPrescInfo())
  }, [fetchMedicines])

  const handleDelete = async (id) => {
    setMenuId(null)
    if (!window.confirm('이 약을 삭제하시겠습니까?')) return
    setDeletingId(id)
    try {
      await deleteMedication(id)
      setMedicines(prev => prev.filter(m => m.id !== id))
      // localStorage에서도 처방 정보 삭제
      try {
        const startDates = JSON.parse(localStorage.getItem('medStartDates') || '{}')
        const prescDays = JSON.parse(localStorage.getItem('medPrescDays') || '{}')
        delete startDates[String(id)]
        delete prescDays[String(id)]
        localStorage.setItem('medStartDates', JSON.stringify(startDates))
        localStorage.setItem('medPrescDays', JSON.stringify(prescDays))
        setPrescInfo(getPrescInfo())
      } catch {}
    } catch (err) {
      showToast(getErrorMessage(err, '삭제에 실패했습니다. 다시 시도해주세요.'))
    } finally {
      setDeletingId(null)
    }
  }

  // Gemini 요약은 오래 걸릴 수 있어서 기존 약 정보와 따로 불러온다 (요약이 늦어도 약 정보는 바로 보임)
  // 로그인한 사용자만 사용 가능. 실패해도 기존 약 정보 화면은 그대로 둔다.
  const loadSummary = async (name) => {
    const reqId = ++summaryReqId.current
    setSummary(null)
    setSummaryError('')
    if (!isLoggedIn()) {
      setSummaryLoading(false)
      return
    }
    setSummaryLoading(true)
    try {
      // 서버가 AI 재시도를 하면 10초(기본 제한)를 넘을 수 있어서 이 요청만 60초까지 기다림
      const res = await client.get('/api/drugs/summary', { params: { itemName: name }, timeout: 60000 })
      if (reqId !== summaryReqId.current) return
      // found=false: 공공데이터에 약 정보가 없어 요약하지 않은 것 → 요약 영역을 보여주지 않음
      setSummary(res.data?.found ? res.data : null)
    } catch (err) {
      if (reqId !== summaryReqId.current) return
      console.error('AI 요약 실패', err)
      setSummaryError(getErrorMessage(err, 'AI 요약을 불러오지 못했습니다.'))
    } finally {
      if (reqId === summaryReqId.current) setSummaryLoading(false)
    }
  }

  const closeAiModal = () => {
    summaryReqId.current++
    setSummaryLoading(false)
    setShowDetail(false)
    setAiModal(null)
  }

  // 모달 구성: AI 요약을 먼저 보여주고, 공공데이터 풀 설명(또는 병용금기)은 "자세한 설명 보기"를 눌러야 펼침.
  // AI 요약을 보여줄 수 없을 때(비로그인·요약 실패·약 정보 없음)는 접어 둘 이유가 없어서 바로 펼쳐 보여줌.
  const hasDetail = !!drugInfo || tabooList.length > 0
  const aiSummaryShown = summaryLoading || !!summary
  const detailOpen = !aiSummaryShown || showDetail

  const handleAiClick = async (medicine) => {
    setAiModal(medicine)
    setShowDetail(false)
    setAiLoading(true)
    setAiText('')
    setDrugInfo(null)
    setTabooList([])
    setMyTaboo([])
    loadSummary(medicine.medicineName)
    // 내 약과의 병용금기 확인 (실패하면 빈 배열)
    const myTabooPromise = checkInteractions(medicine.medicineName, medicines)
    try {
      // 백엔드 DUR 품목정보 API (e약은요) 조회
      const search = async (name) => {
        const res = await client.get('/api/dur/info', { params: { itemName: name } })
        return Array.isArray(res.data) ? res.data : []
      }
      let list = await search(medicine.medicineName)
      // 결과가 없으면 용량/단위 등 숫자 이후를 뺀 이름으로 재검색 (예: 타이레놀정500mg → 타이레놀정)
      if (list.length === 0) {
        const short = medicine.medicineName.replace(/[\d(].*$/, '').trim()
        if (short && short !== medicine.medicineName) list = await search(short)
      }
      if (list.length > 0) {
        setDrugInfo(list[0])
      } else {
        // 전문의약품 등 e약은요에 없는 약 → DUR 병용금기 정보로 대체
        const res = await client.get('/api/dur/check', { params: { itemName: medicine.medicineName } })
        const seen = new Set()
        const taboo = (Array.isArray(res.data) ? res.data : [])
          .map(t => ({ name: t.MIXTURE_ITEM_NAME, reason: t.PROHBT_CONTENT?.trim() }))
          .filter(t => t.name && !seen.has(t.name) && seen.add(t.name))
        if (taboo.length > 0) {
          setTabooList(taboo)
        } else {
          setAiText(`${medicine.medicineName}에 대한 품목정보를 찾지 못했습니다. 반드시 의사 또는 약사와 상담하세요.`)
        }
      }
    } catch (err) {
      console.error('품목정보 조회 실패', err)
      const status = err?.response?.status
      setAiText(`약 정보를 불러오지 못했습니다.${status ? ` (오류 ${status})` : ''} 서버(/api/dur/info) 상태를 확인해주세요.`)
    } finally {
      setMyTaboo(await myTabooPromise)
      setAiLoading(false)
    }
  }

  const formatTime = (alarmTime) => {
    if (!alarmTime) return ''
    // Jackson이 LocalTime을 배열로 직렬화할 수 있음 [H, m, s]
    if (Array.isArray(alarmTime)) {
      const h = String(alarmTime[0]).padStart(2, '0')
      const m = String(alarmTime[1]).padStart(2, '0')
      return `${h}:${m}`
    }
    return String(alarmTime).substring(0, 5)
  }

  // 처방일수 뱃지 렌더
  const renderPrescBadge = (m) => {
    const { startDates, prescDays, byName } = prescInfo
    const key = String(m.id)
    // id 기준 → 없으면 약 이름 기준으로 조회
    const nameInfo = byName[m.medicineName] || {}
    const days = prescDays[key] || nameInfo.days
    const startDate = startDates[key] || nameInfo.startDate
    if (!days) return null

    const remaining = calcRemaining(startDate, days)

    if (remaining === null) {
      // 시작일 없이 처방일수만 있는 경우
      return <div className={styles.prescBadge}>처방 {days}일분</div>
    }
    if (remaining < 0) {
      return <div className={`${styles.prescBadge} ${styles.prescExpired}`}>처방 {days}일분 · 처방 만료</div>
    }
    if (remaining <= 3) {
      return <div className={`${styles.prescBadge} ${styles.prescWarning}`}>처방 {days}일분 · 잔여 {remaining}일</div>
    }
    return <div className={styles.prescBadge}>처방 {days}일분 · 잔여 {remaining}일</div>
  }

  // 수정 모달 열기
  const openEdit = (m) => {
    const key = String(m.id)
    const nameInfo = prescInfo.byName[m.medicineName] || {}
    setMenuId(null)
    setEditModal(m)
    setEditForm({
      category: getCategory(m.medicineName),
      medicineName: m.medicineName,
      alarmTime: formatTime(m.alarmTime),
      startDate: prescInfo.startDates[key] || nameInfo.startDate || '',
      days: prescInfo.prescDays[key] || nameInfo.days || '',
    })
  }

  // 수정 저장
  const handleEditSave = async () => {
    // '필요 시' 약(원래 시간 없음)은 시간을 비워 둔 채 저장 가능, 시간을 고르면 일반 약이 됨
    // 시간 있는 약은 시간 필수 (서버가 수정 때 빈 시간을 '기존 값 유지'로 처리해서 '필요 시'로 바꿀 수 없음)
    const asNeeded = !editModal.alarmTime
    if (!editForm.medicineName.trim() || (!asNeeded && !editForm.alarmTime)) {
      showToast(asNeeded ? '약 이름을 입력해주세요.' : '약 이름과 복용 시간을 입력해주세요.')
      return
    }
    // 중복 확인: 내 약 목록의 다른 기록과 "같은 이름 + 같은 시간"이면 저장하지 않음 ('필요 시' 약끼리도 포함)
    // 시간을 비워 두면 서버는 기존 시간을 유지하므로, 비교도 기존 시간으로 함
    const newName = editForm.medicineName.trim()
    const newTime = editForm.alarmTime || formatTime(editModal.alarmTime)
    const duplicate = medicines.some(m =>
      m.id !== editModal.id &&
      (m.medicineName || '').trim() === newName &&
      formatTime(m.alarmTime) === newTime
    )
    if (duplicate) {
      showToast('이미 같은 시간에 등록된 약이에요.')
      return
    }
    setEditSaving(true)
    try {
      const days = Number(editForm.days)
      const updated = await updateMedication(editModal.id, {
        medicineName: editForm.medicineName.trim(),
        alarmTime: editForm.alarmTime ? editForm.alarmTime + ':00' : undefined,
        // 서버는 이 기간에만 알림을 보냄 (비워 두면 기존 값 유지)
        startDate: editForm.startDate || undefined,
        days: days >= 1 && days <= 365 ? days : undefined,
      })
      setMedicines(prev => prev.map(m => m.id === editModal.id ? { ...m, ...updated } : m))

      // 처방 시작일 / 처방일수 localStorage 갱신
      const startDates = JSON.parse(localStorage.getItem('medStartDates') || '{}')
      const prescDays = JSON.parse(localStorage.getItem('medPrescDays') || '{}')
      const byName = JSON.parse(localStorage.getItem('medPrescByName') || '{}')
      const key = String(editModal.id)
      if (editForm.startDate) startDates[key] = editForm.startDate; else delete startDates[key]
      if (editForm.days) prescDays[key] = String(editForm.days); else delete prescDays[key]
      byName[editForm.medicineName.trim()] = {
        startDate: editForm.startDate || '',
        days: editForm.days ? String(editForm.days) : '',
      }
      localStorage.setItem('medStartDates', JSON.stringify(startDates))
      localStorage.setItem('medPrescDays', JSON.stringify(prescDays))
      localStorage.setItem('medPrescByName', JSON.stringify(byName))
      setCategory(editForm.medicineName.trim(), editForm.category)
      setPrescInfo(getPrescInfo())
      setEditModal(null)
    } catch (err) {
      console.error('약 수정 실패', err)
      showToast(getErrorMessage(err, '수정에 실패했습니다. 다시 시도해주세요.'))
    } finally {
      setEditSaving(false)
    }
  }

  const interactions = findInteractions(medicines.map(m => m.medicineName))
  const interactionFor = (name) => interactions.find(w => w.meds.includes(name))

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>내 약 목록</h1>
          {medicines.length > 0 && <span className={styles.countChip}>{medicines.length}개</span>}
        </div>
        <button className={styles.addBtn} onClick={() => navigate('/medicine/add')} aria-label="약 추가">
          <Icon name="plus" size={20} strokeWidth={2.4} />
        </button>
      </header>

      <div className={styles.list}>
        {/* 병용 주의 배너 */}
        {interactions.length > 0 && (
          <div className={styles.warnBanner}>
            <div className={styles.warnTitle}>
              <Icon name="warning" size={16} /> 병용 주의 {interactions.length}건
            </div>
            {interactions.map(w => (
              <div key={w.meds.join()} className={styles.warnText}>
                {showWarning ? w.message : `${w.meds.join(' + ')}: 함께 복용하면 위장 출혈 위험이 커질 수 있어요`}
              </div>
            ))}
            <button className={styles.warnMore} onClick={() => setShowWarning(v => !v)}>
              {showWarning ? '접기' : '자세히 보기 ›'}
            </button>
          </div>
        )}

        {loading ? (
          <div className={styles.empty}>
            <div className={styles.spinner} />
            <p>불러오는 중...</p>
          </div>
        ) : medicines.length === 0 ? (
          <div className={styles.empty}>
            <span className={styles.emptyIcon}><Icon name="pill" size={22} /></span>
            <p>등록된 약이 없습니다</p>
            <button className={styles.emptyBtn} onClick={() => navigate('/medicine/add')}>
              <Icon name="plus" size={16} /> 약 추가하기
            </button>
          </div>
        ) : (
          medicines.map(m => {
            const category = getCategory(m.medicineName)
            return (
              <div key={m.id} className={styles.card}>
                <div className={styles.cardTop}>
                  <span className={styles.pillIcon}><Icon name="pill" size={20} /></span>
                  <div className={styles.info}>
                    <div className={styles.name}>{m.medicineName}</div>
                    <div className={styles.metaRow}>
                      <span className={styles.categoryChip} style={categoryStyle(category)}>{category}</span>
                      {m.alarmTime ? (
                        <span className={styles.time}>
                          <Icon name="clock" size={12} /> {formatTime(m.alarmTime)}
                        </span>
                      ) : (
                        // 시간 없이 저장된 약 = '필요 시' 복용 약 (알림 없음)
                        <span className={styles.time}>필요 시 복용</span>
                      )}
                    </div>
                  </div>
                  <div className={styles.menuWrap}>
                    <button
                      className={`${styles.menuBtn} ${menuId === m.id ? styles.menuBtnActive : ''}`}
                      onClick={() => setMenuId(menuId === m.id ? null : m.id)}
                      aria-label="더보기"
                    >
                      <Icon name="dots" size={18} />
                    </button>
                    {menuId === m.id && (
                      <>
                        <div className={styles.menuBackdrop} onClick={() => setMenuId(null)} />
                        <div className={styles.menu}>
                          <button onClick={() => openEdit(m)}>
                            <Icon name="pencil" size={15} /> 수정
                          </button>
                          <button
                            className={styles.menuDanger}
                            onClick={() => handleDelete(m.id)}
                            disabled={deletingId === m.id}
                          >
                            <Icon name="trash" size={15} /> {deletingId === m.id ? '삭제 중...' : '삭제'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* 처방일수 뱃지 */}
                {renderPrescBadge(m)}

                <button className={styles.aiBtn} onClick={() => handleAiClick(m)}>
                  <Icon name="magic" size={16} /> AI 복약 설명
                </button>
              </div>
            )
          })
        )}
      </div>

      <div className={styles.disclaimer}>
        본 서비스는 의학적 소견을 대체하지 않습니다.<br />반드시 의사 또는 약사와 상담하세요.
      </div>

      <div style={{ height: '80px' }} />
      <BottomTab />

      {/* AI 복약 설명 시트 */}
      {aiModal && (
        <div className={styles.modalOverlay} onClick={closeAiModal}>
          <div className={styles.modal} onClick={e => e.stopPropagation()}>
            <div className={styles.modalHandle} />
            <div className={styles.aiHeader}>
              <h2>{aiModal.medicineName}</h2>
              <span className={styles.aiChip}><Icon name="magic" size={13} /> AI 설명</span>
            </div>
            <div className={styles.modalBody}>
              {aiLoading ? (
                <div className={styles.aiLoading}>
                  <div className={styles.spinner} />
                  <span>AI가 분석 중입니다...</span>
                </div>
              ) : (<>
              {myTaboo.length > 0 && (
                <div className={styles.aiWarn}>
                  <div className={styles.aiWarnTitle}>복용 중인 약과 함께 먹으면 안 돼요</div>
                  {myTaboo.map(t => (
                    <div key={t.name} className={styles.aiWarnText}>
                      • {t.name}{t.reasons.length > 0 && ` — ${t.reasons.join(', ')}`}
                    </div>
                  ))}
                </div>
              )}
              {(summaryLoading || summary || summaryError) && (
                <div className={styles.aiSummary}>
                  <div className={styles.aiSummaryHead}>AI 요약</div>
                  {summaryLoading ? (
                    <div className={styles.aiSummaryLoading}>
                      <div className={styles.spinnerSmall} />
                      <span>AI가 요약하는 중이에요...</span>
                    </div>
                  ) : summaryError ? (
                    <p className={styles.aiSummaryError}>{summaryError}</p>
                  ) : (
                    <>
                      {summary.efficacy && (
                        <div className={styles.infoSection}>
                          <div className={styles.infoLabel}>이럴 때 먹는 약이에요</div>
                          <p className={styles.aiText}>{summary.efficacy}</p>
                        </div>
                      )}
                      {summary.foods?.length > 0 && (
                        <div className={styles.infoSection}>
                          <div className={styles.infoLabel}>같이 먹으면 안 되는 음식</div>
                          <div className={styles.foodList}>
                            {summary.foods.map(f => (
                              <span key={f} className={styles.foodChip}>{f}</span>
                            ))}
                          </div>
                        </div>
                      )}
                      {summary.notice && <p className={styles.infoCompany}>{summary.notice}</p>}
                    </>
                  )}
                </div>
              )}
              {hasDetail && aiSummaryShown && (
                <button
                  type="button"
                  className={styles.detailToggle}
                  onClick={() => setShowDetail(v => !v)}
                  aria-expanded={showDetail}
                >
                  <span>{showDetail ? '자세한 설명 접기' : '자세한 설명 보기'}</span>
                  <span className={`${styles.detailArrow} ${showDetail ? styles.detailArrowOpen : ''}`}>▾</span>
                </button>
              )}
              {detailOpen && (drugInfo ? (
                <div className={styles.aiSections}>
                  {[
                    ['효능', drugInfo.efficacy],
                    ['복용 팁', drugInfo.usage],
                    ['사용 전 알아야 할 내용', drugInfo.warning],
                    ['주의사항', drugInfo.precaution],
                    ['상호작용', drugInfo.interaction],
                    ['부작용', drugInfo.sideEffect],
                    ['보관법', drugInfo.storage],
                  ].filter(([, v]) => v).map(([label, v]) => (
                    <div key={label} className={styles.infoSection}>
                      <div className={styles.infoLabel}>{label}</div>
                      <p className={styles.aiText}>{v}</p>
                    </div>
                  ))}
                </div>
              ) : tabooList.length > 0 ? (
                <div className={styles.aiSections}>
                  <p className={styles.infoCompany}>약 설명 정보가 없는 약이라 병용금기 정보를 대신 보여드려요.</p>
                  <div className={styles.infoSection}>
                    <div className={styles.infoLabel}>같이 복용하면 안 되는 약 ({tabooList.length}건)</div>
                    {tabooList.map(t => (
                      <div key={t.name} className={styles.tabooItem}>
                        <span className={styles.tabooName}>{t.name}</span>
                        {t.reason && <span className={styles.tabooReason}>{t.reason}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className={styles.aiText}>{aiText}</p>
              ))}
              </>)}

              {/* DUR 결과가 없을 때만 앱 내 기본 규칙(소염진통제 중복) 경고 */}
              {!aiLoading && myTaboo.length === 0 && interactionFor(aiModal.medicineName) && (
                <div className={styles.aiWarn}>
                  <div className={styles.aiWarnTitle}>같이 먹으면 주의해요</div>
                  <div className={styles.aiWarnText}>{interactionFor(aiModal.medicineName).message} 복용 간격은 약사와 상담하세요.</div>
                </div>
              )}

              <div className={styles.modalDisclaimer}>
                AI가 만든 참고용 설명이에요. 정확한 복용 방법은 의사 또는 약사와 상담하세요.
              </div>
              <button className={styles.saveBtn} onClick={closeAiModal}>확인</button>
            </div>
          </div>
        </div>
      )}
      {/* 약 수정 모달 */}
      {editModal && (
        <div className={styles.modalOverlay} onClick={() => setEditModal(null)}>
          <div className={styles.modal} onClick={e => e.stopPropagation()}>
            <div className={styles.modalHandle} />
            <div className={styles.modalHeader}>
              <h2>약 정보 수정</h2>
              <button onClick={() => setEditModal(null)} aria-label="닫기"><Icon name="close" size={20} /></button>
            </div>
            <div className={styles.modalBody}>
              <label className={styles.editField}>
                <span>약 이름</span>
                <input
                  type="text"
                  value={editForm.medicineName}
                  maxLength={50}
                  onChange={e => setEditForm({ ...editForm, medicineName: e.target.value })}
                />
              </label>
              <label className={styles.editField}>
                <span>카테고리</span>
                <select
                  value={editForm.category}
                  onChange={e => setEditForm({ ...editForm, category: e.target.value })}
                >
                  {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.key}</option>)}
                </select>
              </label>
              <div className={styles.editField}>
                <span>복용 시간{!editModal.alarmTime && ' (필요 시 복용 약은 비워 두세요)'}</span>
                <TimeField
                  value={editForm.alarmTime}
                  onChange={val => setEditForm(f => ({ ...f, alarmTime: val }))}
                  placeholder={editModal.alarmTime ? '시간 선택' : '필요 시 (알림 없음)'}
                />
              </div>
              <div className={styles.editField}>
                <span>처방 시작일</span>
                <DateField
                  value={editForm.startDate}
                  onChange={val => setEditForm(f => ({ ...f, startDate: val }))}
                />
              </div>
              <label className={styles.editField}>
                <span>처방일수 (일)</span>
                <input
                  type="number"
                  min="1"
                  value={editForm.days}
                  onChange={e => setEditForm({ ...editForm, days: e.target.value })}
                />
              </label>
              <button className={styles.saveBtn} onClick={handleEditSave} disabled={editSaving}>
                {editSaving ? '저장 중...' : '저장'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}