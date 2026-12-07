import { str, id, num, integer, bool, obj, choice, nullable, object, snake } from './validation.js';

const status = choice('draft', 'published', 'archived');
const latitude = nullable(num(-90, 90));
const longitude = nullable(num(-180, 180));
const asset = nullable(str(1024));
export const timestamp = str(64, { format: 'date-time' });
export const resources = {
  markets: {
    table: 'markets', required: ['name', 'city', 'latitude', 'longitude', 'timezone'], archive: true,
    fields: { name: str(), city: str(), area: nullable(str()), latitude: num(-90, 90), longitude: num(-180, 180), timezone: str(100), coverImageKey: asset, status },
  },
  categories: { table: 'categories', required: ['code', 'name'], fields: { code: str(80), name: str(120) } },
  roads: {
    table: 'roads', required: ['name', 'location'],
    fields: { name: str(), location: str(500), marketId: nullable(id()), latitude, longitude },
  },
  shops: {
    table: 'shops', required: ['name'], archive: true,
    fields: { name: str(), gstNumber: nullable(str(30)), ownerName: nullable(str(120)), ownerUserId: nullable(id()), roadId: nullable(id()), shopNo: nullable(str(80)), orderInMap: nullable(integer()), openingHours: nullable(obj), latitude, longitude, description: nullable(str(10000)), address: nullable(str(1000)), phone: nullable(str(40)), priceLevel: nullable(integer(1,4)), coverImageKey: asset, avatarImageKey: asset, buildingModelKey: asset, status },
    columns: { openingHours: 'opening_hours_json' },
  },
  products: {
    table: 'shop_products', required: ['shopId', 'name', 'priceMinor', 'currency'], archive: 'is_active',
    fields: { shopId: id(), name: str(), quantityAvailable: nullable(integer()), priceMinor: integer(), salePriceMinor: nullable(integer()), currency: str(3, { pattern: '^[A-Z]{3}$' }), categoryId: nullable(id()), subtitle: nullable(str(500)), imageKey: asset, badges: { type: 'array', items: str(80), maxItems: 20 }, isActive: bool },
    columns: { badges: 'badges_json' },
  },
  'shop-images': {
    table: 'shop_images', required: ['shopId'], immutable: true,
    fields: { shopId: id(), frontImageKey: asset, frontImageVersions: obj, otherImages: { type: 'array', items: str(1024), maxItems: 50 } },
    columns: { frontImageVersions: 'front_image_versions_json', otherImages: 'other_images_json' },
  },
  'rush-observations': {
    table: 'rush_observations', required: ['level', 'sourceKind', 'sourceLabel', 'observedAt'], immutable: true,
    fields: { marketId: nullable(id()), shopId: nullable(id()), level: choice('low','mild','busy'), sourceKind: choice('manual','estimate','sensor','partner'), sourceLabel: str(), observedAt: timestamp, expiresAt: nullable(timestamp) },
  },
  'market-scenes': {
    table: 'market_scenes', required: ['marketId', 'revision', 'renderMode', 'manifest'], immutable: true,
    fields: { marketId: id(), revision: integer(1, 2147483647), renderMode: choice('street_view','panorama','stylized','custom_3d'), layoutKey: asset, manifest: obj },
    columns: { manifest: 'manifest_json' },
  },
};
export const resourceSchema = (resource, patch = false) => object(resource.fields, patch ? [] : resource.required);
export function resourceResponse(resource) {
  const properties={id:id(),...resource.fields};
  for(const key of ['priceMinor','salePriceMinor','quantityAvailable']) if(properties[key]) properties[key]={type:'string',pattern:'^[0-9]+$',nullable:Boolean(properties[key].nullable)};
  if(resource.table==='shop_products') properties.discountMinor={type:'string',pattern:'^[0-9]+$'};
  return {type:'object',properties};
}
export const column = (resource, key) => resource.columns?.[key] || snake(key);
export const dbValue = (resource, key, value) => value !== null && ['object','array'].includes(resource.fields[key].type) ? JSON.stringify(value) : value;
export const profileSchema = object({ displayName: str(120), dateOfBirth: nullable(str(10, { format: 'date' })), avatarKey: asset, locationLabel: nullable(str()), locale: nullable(str(30)), timezone: nullable(str(100)), pushEnabled: bool, privacy: obj });
export const addressSchema = object({ label: nullable(str(80)), addressLine1: str(500), addressLine2: nullable(str(500)), city: str(120), region: nullable(str(120)), postalCode: nullable(str(30)), countryCode: str(2, { pattern: '^[A-Z]{2}$' }), isDefault: bool }, ['addressLine1','city','countryCode']);
export const collectionSchema = object({ name: str(120) }, ['name']);
export const placeSchema = object({ marketId: id(), shopId: id() });
