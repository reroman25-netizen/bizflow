/** Paths shared by server metadata and the storefront install UI. */
export function storefrontPwaPaths(slug: string, businessId: string) {
  const root = `/${encodeURIComponent(slug)}`;
  const launchPath = `${root}/pwa`;
  return { scope: `${root}/`, launchPath, startUrl: `${launchPath}?business=${encodeURIComponent(businessId)}` };
}

/** Legacy unscoped values are intentionally ignored. */
export function storefrontPhoneKey(businessId: string) {
  return `tiyin_client_phone_${businessId}`;
}
