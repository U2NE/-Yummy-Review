import type { Menu, Restaurant } from '../types'
import credits from '../assets/catalog-photo-examples.json'

interface PhotoCredit {
  name: string
  generated?: false
  title: string
  author: string
  source: string
  license: string
  licenseUrl?: string
}

interface GeneratedPhoto {
  name: string
  generated: true
}

const photos = credits as Record<string, PhotoCredit | GeneratedPhoto>

function exampleFor(key: string, name: string) {
  const credit = photos[key]
  if (credit?.name !== name) return
  return { ...credit, src: `${import.meta.env.BASE_URL}catalog-examples/${key}.webp` }
}

export function menuPhotoExample(menu: Pick<Menu, 'id' | 'name' | 'image' | 'instagramPostCode'>) {
  if ((menu.image && menu.image !== '/favicon.svg') || menu.instagramPostCode) return
  return exampleFor(String(menu.id), menu.name)
}

export function restaurantPhotoExample(restaurant: Pick<Restaurant, 'id' | 'name' | 'images' | 'instagramPostCode'>, menuPhoto?: string) {
  if (restaurant.images.length || restaurant.instagramPostCode || menuPhoto) return
  return exampleFor(`store-${restaurant.id}`, restaurant.name)
}

export type CatalogPhotoExample = NonNullable<ReturnType<typeof exampleFor>>
