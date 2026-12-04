import { useState, useEffect } from 'react'
import { subscribeToast } from './toast'
import styles from './ToastHost.module.css'

// 알림을 화면 위쪽에 보여주고, 정해진 시간이 지나면 사라지게 함. App 에 한 번만 둔다.
export default function ToastHost() {
  const [toast, setToast] = useState(null)

  useEffect(() => subscribeToast(setToast), [])

  // 새 알림이 오면 타이머를 다시 시작 (이전 알림은 바로 교체)
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), toast.duration)
    return () => clearTimeout(timer)
  }, [toast])

  if (!toast) return null
  return (
    <div className={styles.wrap} aria-live="polite">
      <div
        key={toast.id}
        className={`${styles.toast} ${toast.type === 'error' ? styles.error : styles.success}`}
        role="status"
      >
        {toast.message}
      </div>
    </div>
  )
}
