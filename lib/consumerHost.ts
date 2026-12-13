// Never construct a return URL from arbitrary Host or forwarded headers.
export function consumerOrigin(req: Request) {
  return req.headers.get("host") === "app.tiyin.kz"
    ? "https://app.tiyin.kz"
    : null;
}
