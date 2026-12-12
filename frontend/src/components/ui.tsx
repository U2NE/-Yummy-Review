import { Link } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { MenuListItem, RatingSummary } from '../types'
import type { RestaurantResult } from '../api/types'
import { money, score1, starString, walkLabel } from '../lib/format'

export function Breadcrumbs({ items }: { items: Array<{ label: string; to?: string }> }) {
  return (
    <div className="breadcrumbs">
      <Link to="/">메뉴 탐색</Link>
      {items.map((it, i) => (
        <span key={i} style={{ display: 'contents' }}>
          <span>›</span>
          {it.to && i < items.length - 1 ? <Link to={it.to}>{it.label}</Link> : <b>{it.label}</b>}
        </span>
      ))}
    </div>
  )
}

export function PageHeading({ eyebrow, title, sub, actions }: { eyebrow: string; title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow coral">{eyebrow}</div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions}
    </div>
  )
}

/** R-01: 평균이 없으면(3명 미만) 인원만 보여 준다. */
export function RatingText({ rating }: { rating: RatingSummary }) {
  if (rating.average == null) return <small>평가 {rating.raters}명 · 평점 집계 전</small>
  return (
    <>
      <span className="stars">{starString(rating.average)}</span> <b>{score1(rating.average)}</b>{' '}
      <small>({rating.raters}명)</small>
    </>
  )
}

export function CatalogPhoto({ src, alt, hasInstagramPhoto }: { src?: string; alt: string; hasInstagramPhoto?: boolean }) {
  if (!src || src === '/favicon.svg') {
    return <span className="photo-placeholder">{hasInstagramPhoto ? '상세에서 사진 보기 ↗' : '사진 미등록'}</span>
  }
  return <img src={src} alt={alt} loading="lazy" />
}

export function InstagramPhoto({ postCode, title }: { postCode: string; title: string }) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(postCode)) return null
  const postUrl = `https://www.instagram.com/p/${postCode}/`
  return (
    <figure className="instagram-photo">
      <iframe title={`${title} 사진`} src={`${postUrl}embed/`} loading="lazy" />
      <figcaption>
        <a className="inline-link" href={postUrl} target="_blank" rel="noreferrer">Instagram 원본 사진과 설명 ↗</a>
      </figcaption>
    </figure>
  )
}

export function MenuCard({ item }: { item: MenuListItem }) {
  const { menu, restaurant, rating, categoryName } = item
  return (
    <Link className="menu-card" to={`/menus/${menu.id}`}>
      <div className="cover">
        <CatalogPhoto src={menu.image} alt={menu.name} hasInstagramPhoto={Boolean(menu.instagramPostCode)} />
        <div className="cover-tags">
          {menu.recommended && <span className="tag coral">추천 메뉴</span>}
          {menu.unverified && <span className="tag yellow">확인 전</span>}
          <span className="tag">{categoryName}</span>
        </div>
      </div>
      <div className="card-body">
        <div className="place-line">
          ⌖ {[restaurant.name, walkLabel(restaurant)].filter(Boolean).join(' · ')}
        </div>
        <div className="card-title">
          <h3>{menu.name}</h3>
          <b>{money(menu.priceKrw)}</b>
        </div>
        <p>{menu.description}</p>
        <div className="card-bottom">
          <span>
            {rating.average != null ? <RatingText rating={rating} /> : <small>평가 {rating.raters}명 · 첫 리뷰를 기다려요</small>}
          </span>
          <span className="more">자세히 보기 ↗</span>
        </div>
      </div>
    </Link>
  )
}

export function RestaurantCard({ item }: { item: RestaurantResult }) {
  const { restaurant, menuPhoto, locationName, categoryNames } = item
  const cover = restaurant.images[0]
  return (
    <Link className="menu-card" to={`/restaurants/${restaurant.id}`}>
      <div className="cover">
        <CatalogPhoto src={cover ?? menuPhoto} alt={cover ? restaurant.photoCaption ?? `${restaurant.name} 사진` : `${restaurant.name} 메뉴 사진`}
          hasInstagramPhoto={Boolean(restaurant.instagramPostCode)} />
        <div className="cover-tags">{categoryNames.map((name) => <span key={name} className="tag">{name}</span>)}</div>
      </div>
      <div className="card-body">
        <div className="place-line">⌖ {[locationName, walkLabel(restaurant)].filter(Boolean).join(' · ')}</div>
        <div className="card-title"><h3>{restaurant.name}</h3></div>
        {restaurant.address && <p>{restaurant.address}</p>}
        <div className="card-bottom"><span className="more">가게 메뉴 보기 ↗</span></div>
      </div>
    </Link>
  )
}

export function UserIcon({ name }: { name: string }) {
  return <span className="user-icon">{name.slice(0, 1)}</span>
}
