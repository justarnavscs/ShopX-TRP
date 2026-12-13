/* SPDX-License-Identifier: MIT OR Apache-2.0 */
export const BRANDING_KEY = 'shopx-branding-v1';
export const NAME_LIMIT = 40;
export const BRAND_ICONS = Object.freeze({
  parcel: Object.freeze({label:'Parcel', path:'M4 8.5 12 4l8 4.5v8L12 21l-8-4.5zM4 8.5l8 4.5 8-4.5M12 13v8M8 6.2l8 4.5'}),
  storefront: Object.freeze({label:'Storefront', path:'M4 11v9h16v-9M9 20v-5h6v5M3 10l2-6h14l2 6M3 10c0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0 0 3 4.5 3 4.5 0'}),
  basket: Object.freeze({label:'Basket', path:'M3 10h18l-2 9H5zm4 0 3-6m7 6-3-6M9 13v3m6-3v3'}),
  tag: Object.freeze({label:'Price tag', path:'M20 4v7l-8 9-8-8 9-8zm-4 4h.01'})
});
export const DEFAULT_BRANDING = Object.freeze({name:'ShopX TRP',icon:'parcel'});

export function validateBranding(name, icon) {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed || trimmed.length > NAME_LIMIT || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(trimmed)) {
    throw new Error('Enter a display name of up to 40 characters on one line.');
  }
  if (typeof icon !== 'string' || !Object.hasOwn(BRAND_ICONS, icon)) throw new Error('Choose one of the available icons.');
  return {name:trimmed,icon};
}

export function restoreBranding(raw) {
  try {
    if (typeof raw === 'string' && raw.length <= 512) {
      const {name,icon} = JSON.parse(raw);
      return validateBranding(name,icon);
    }
  } catch {}
  return DEFAULT_BRANDING;
}

export function brandingIconMarkup(icon) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+iconPath(icon)+'"/></svg>';
}

export function brandingIconFile(icon) {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#0b5142"/><g transform="translate(3 3) scale(.75)" fill="none" stroke="#fff" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+iconPath(icon)+'"/></g></svg>\n';
}

function iconPath(icon) {
  return BRAND_ICONS[typeof icon === 'string' && Object.hasOwn(BRAND_ICONS,icon) ? icon : DEFAULT_BRANDING.icon].path;
}
