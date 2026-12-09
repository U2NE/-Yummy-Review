import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ToastProvider } from './components/feedback'
import { SessionProvider } from './lib/session'
import Home from './pages/Home'
import RestaurantPage from './pages/Restaurant'
import MenuPage from './pages/Menu'
import Compare from './pages/Compare'
import Login from './pages/Login'
import Write from './pages/Write'
import Owner from './pages/Owner'
import Admin from './pages/Admin'
import { isLive } from './api'
import { ErrorBox } from './components/feedback'

export default function App() {
  const unavailable = <div className="wrap page"><ErrorBox error={new Error('이 화면은 현재 사용할 수 없어요.')} /></div>
  return (
    <SessionProvider>
      <ToastProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="restaurants/:id" element={<RestaurantPage />} />
            <Route path="menus/:id" element={<MenuPage />} />
            <Route path="compare/:menuId" element={<Compare />} />
            <Route path="login" element={isLive ? unavailable : <Login />} />
            <Route path="write" element={isLive ? unavailable : <Write />} />
            <Route path="write/:menuId" element={isLive ? unavailable : <Write />} />
            <Route path="reviews/:reviewId/edit" element={isLive ? unavailable : <Write />} />
            <Route path="owner" element={isLive ? unavailable : <Owner />} />
            <Route path="admin" element={isLive ? unavailable : <Admin />} />
            <Route path="*" element={<Home />} />
          </Route>
        </Routes>
      </ToastProvider>
    </SessionProvider>
  )
}
