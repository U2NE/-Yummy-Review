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
import { hasLiveAuth, hasLiveReviewMedia, hasLiveReviews } from './api/reviews'
import { AccountProvider, RequireMember } from './lib/account'
import AccountLogin from './pages/AccountLogin'
import AccountPassword from './pages/AccountPassword'
import PrivateProfile from './pages/PrivateProfile'
import MyReviews from './pages/MyReviews'
import MyReviewRevisions from './pages/MyReviewRevisions'
import MyDrafts from './pages/MyDrafts'
import LiveOwner from './pages/LiveOwner'
import { hasLiveManagement } from './api/management'
import { hasLiveModeration } from './api/moderation'
import { LiveAdmin, MyReports } from './pages/LiveReports'
import AdminSeasons from './pages/AdminSeasons'
import AdminMenuTypes from './pages/AdminMenuTypes'
import NewRestaurantReview from './pages/RestaurantReviewForm'
import { AdminRestaurantEdit, AdminRestaurantRequests, AdminRestaurants, ManagedRestaurantEdit, MyRestaurantRequests, NewRestaurantRequest } from './pages/RestaurantRequests'
import { AdminCorrections, MyCorrections } from './pages/LiveCorrections'
import { AdminMenuContributions, MenuContribution } from './pages/MenuContribution'
import { AdminOwnerRequests, MyOwnerRequests, NewOwnerRequest } from './pages/OwnerRequests'
import AdminRatingHolds from './pages/AdminRatingHolds'
import { AdminCategorySuggestions, MyCategorySuggestions } from './pages/CategorySuggestions'
import { AdminAccountAppeals, AdminReviewAppeals, MyAccountAppeals, MyReviewAppeals } from './pages/ReviewAppeals'
import { AdminAccountActions, MyAccountActions } from './pages/AccountActions'
import AdminReportStats from './pages/AdminReportStats'
import AdminUsers from './pages/AdminUsers'
import AdminMerge from './pages/AdminMerge'
import AdminAudit from './pages/AdminAudit'

export default function App() {
  const unavailable = <div className="wrap page"><ErrorBox error={new Error('이 화면은 현재 사용할 수 없어요.')} /></div>
  const write = hasLiveReviews ? <RequireMember><Write /></RequireMember> : isLive ? unavailable : <Write />
  const edit = hasLiveReviews ? <RequireMember school><Write /></RequireMember> : write
  return (
    <SessionProvider>
      <AccountProvider>
      <ToastProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="search" element={<Home showSearchTabs />} />
            <Route path="restaurants/:id" element={<RestaurantPage />} />
            <Route path="restaurants/:id/ownership-request" element={hasLiveManagement ? <RequireMember><NewOwnerRequest /></RequireMember> : unavailable} />
            <Route path="menus/:id" element={<MenuPage />} />
            <Route path="compare/:menuId" element={<Compare />} />
            <Route path="login" element={hasLiveAuth ? <AccountLogin /> : isLive ? unavailable : <Login />} />
            <Route path="signup" element={hasLiveAuth ? <AccountLogin signingUp /> : unavailable} />
            <Route path="reset-password" element={hasLiveAuth ? <AccountPassword /> : unavailable} />
            <Route path="account/password" element={hasLiveAuth ? <AccountPassword update /> : unavailable} />
            <Route path="write" element={write} />
            <Route path="write/add-menu" element={hasLiveReviewMedia ? <RequireMember school><MenuContribution /></RequireMember> : unavailable} />
            <Route path="write/:menuId" element={write} />
            <Route path="write/restaurant/:restaurantId" element={hasLiveReviews ? <RequireMember><NewRestaurantReview /></RequireMember> : unavailable} />
            <Route path="reviews/:reviewId/edit" element={edit} />
            <Route path="me/reviews" element={hasLiveReviews ? <RequireMember><MyReviews /></RequireMember> : unavailable} />
            <Route path="me/reviews/:id/revisions" element={hasLiveReviews ? <RequireMember><MyReviewRevisions /></RequireMember> : unavailable} />
            <Route path="account/profile" element={hasLiveReviews ? <RequireMember><PrivateProfile /></RequireMember> : unavailable} />
            <Route path="me/drafts" element={hasLiveReviews ? <RequireMember><MyDrafts /></RequireMember> : unavailable} />
            <Route path="me/corrections" element={hasLiveReviewMedia ? <RequireMember><MyCorrections /></RequireMember> : unavailable} />
            <Route path="restaurant-requests/new" element={hasLiveReviews ? <RequireMember school><NewRestaurantRequest /></RequireMember> : unavailable} />
            <Route path="me/restaurant-requests" element={hasLiveReviews ? <RequireMember><MyRestaurantRequests /></RequireMember> : unavailable} />
            <Route path="me/owner-requests" element={hasLiveManagement ? <RequireMember><MyOwnerRequests /></RequireMember> : unavailable} />
            <Route path="me/category-suggestions" element={hasLiveManagement ? <RequireMember><MyCategorySuggestions /></RequireMember> : unavailable} />
            <Route path="me/reports" element={hasLiveModeration ? <RequireMember><MyReports /></RequireMember> : unavailable} />
            <Route path="me/appeals" element={hasLiveModeration ? <RequireMember><MyReviewAppeals /></RequireMember> : unavailable} />
            <Route path="me/account-actions" element={hasLiveModeration ? <RequireMember><MyAccountActions /></RequireMember> : unavailable} />
            <Route path="me/account-appeals" element={hasLiveModeration ? <RequireMember><MyAccountAppeals /></RequireMember> : unavailable} />
            <Route path="owner" element={hasLiveManagement ? <RequireMember><LiveOwner /></RequireMember> : isLive ? unavailable : <Owner />} />
            <Route path="owner/:id/info" element={hasLiveManagement ? <RequireMember><ManagedRestaurantEdit /></RequireMember> : unavailable} />
            <Route path="admin" element={hasLiveModeration ? <RequireMember><LiveAdmin /></RequireMember> : isLive ? unavailable : <Admin />} />
            <Route path="admin/rating-holds" element={hasLiveModeration ? <RequireMember><AdminRatingHolds /></RequireMember> : unavailable} />
            <Route path="admin/appeals" element={hasLiveModeration ? <RequireMember><AdminReviewAppeals /></RequireMember> : unavailable} />
            <Route path="admin/account-actions" element={hasLiveModeration ? <RequireMember><AdminAccountActions /></RequireMember> : unavailable} />
            <Route path="admin/users" element={hasLiveModeration ? <RequireMember><AdminUsers /></RequireMember> : unavailable} />
            <Route path="admin/audit" element={hasLiveModeration ? <RequireMember><AdminAudit /></RequireMember> : unavailable} />
            <Route path="admin/merges" element={hasLiveManagement ? <RequireMember><AdminMerge /></RequireMember> : unavailable} />
            <Route path="admin/account-appeals" element={hasLiveModeration ? <RequireMember><AdminAccountAppeals /></RequireMember> : unavailable} />
            <Route path="admin/stats" element={hasLiveModeration ? <RequireMember><AdminReportStats /></RequireMember> : unavailable} />
            <Route path="admin/service-seasons" element={hasLiveManagement ? <RequireMember><AdminSeasons /></RequireMember> : unavailable} />
            <Route path="admin/categories/menu-types" element={hasLiveManagement ? <RequireMember><AdminMenuTypes /></RequireMember> : unavailable} />
            <Route path="admin/categories/locations" element={hasLiveManagement ? <RequireMember><AdminMenuTypes kind="locations" /></RequireMember> : unavailable} />
            <Route path="admin/categories/foods" element={hasLiveManagement ? <RequireMember><AdminMenuTypes kind="foods" /></RequireMember> : unavailable} />
            <Route path="admin/categories/tags" element={hasLiveManagement ? <RequireMember><AdminMenuTypes kind="tags" /></RequireMember> : unavailable} />
            <Route path="admin/restaurant-requests" element={hasLiveReviews ? <RequireMember><AdminRestaurantRequests /></RequireMember> : unavailable} />
            <Route path="admin/restaurants" element={hasLiveManagement ? <RequireMember><AdminRestaurants /></RequireMember> : unavailable} />
            <Route path="admin/restaurants/new" element={hasLiveManagement ? <RequireMember><AdminRestaurantEdit /></RequireMember> : unavailable} />
            <Route path="admin/restaurants/:id/edit" element={hasLiveManagement ? <RequireMember><AdminRestaurantEdit /></RequireMember> : unavailable} />
            <Route path="admin/owner-requests" element={hasLiveManagement ? <RequireMember><AdminOwnerRequests /></RequireMember> : unavailable} />
            <Route path="admin/category-suggestions" element={hasLiveManagement ? <RequireMember><AdminCategorySuggestions /></RequireMember> : unavailable} />
            <Route path="admin/corrections" element={hasLiveManagement && hasLiveReviewMedia ? <RequireMember><AdminCorrections /></RequireMember> : unavailable} />
            <Route path="admin/menu-contributions" element={hasLiveReviewMedia ? <RequireMember><AdminMenuContributions /></RequireMember> : unavailable} />
            <Route path="*" element={<Home />} />
          </Route>
        </Routes>
      </ToastProvider>
      </AccountProvider>
    </SessionProvider>
  )
}
