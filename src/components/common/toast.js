// 잠시 보였다가 사라지는 알림 (alert 대신 사용)
// 사용: showToast('로그인 되었습니다!')
// 화면 전환(navigate) 직후에도 유지되도록 App 에 있는 <ToastHost /> 가 표시를 맡는다.
const listeners = new Set()

export const DEFAULT_TOAST_MS = 2500

// 글이 길면 읽을 시간이 필요해서 조금 더 오래 보여줌 (최대 6초)
const durationFor = (message) =>
  Math.min(6000, Math.max(DEFAULT_TOAST_MS, 1200 + String(message).length * 70))

// 알림 띄우기. type: 'success'(초록, 기본) | 'error'(빨강)
export function showToast(message, { type = 'success', duration } = {}) {
  listeners.forEach(fn => fn({
    id: Date.now() + Math.random(),
    message,
    type,
    duration: duration ?? durationFor(message),
  }))
}

// ToastHost 가 알림을 받기 위해 등록 (해제 함수를 돌려줌)
export function subscribeToast(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
