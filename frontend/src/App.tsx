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

export default function App() {
  return (
    <SessionProvider>
      <ToastProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="restaurants/:id" element={<RestaurantPage />} />
            <Route path="menus/:id" element={<MenuPage />} />
            <Route path="compare/:menuId" element={<Compare />} />
            <Route path="login" element={<Login />} />
            <Route path="write" element={<Write />} />
            <Route path="write/:menuId" element={<Write />} />
            <Route path="reviews/:reviewId/edit" element={<Write />} />
            <Route path="owner" element={<Owner />} />
            <Route path="admin" element={<Admin />} />
            <Route path="*" element={<Home />} />
          </Route>
        </Routes>
      </ToastProvider>
    </SessionProvider>
  )
}
