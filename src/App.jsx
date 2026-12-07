import { BrowserRouter } from 'react-router-dom'
import Router from './router/index.jsx'
import ToastHost from './components/common/ToastHost'

export default function App() {
  return (
    <BrowserRouter>
      <div className="app-container">
        <ToastHost />
        <Router />
      </div>
    </BrowserRouter>
  )
}