// Navigation intent only. Business access is always checked against the Auth UUID.
export function isConsumerLogin(hostname: string, from: string | null) {
  return hostname === "app.tiyin.kz" || from === "consumer";
}

export function identityDestination(
  consumer: boolean,
  mode: "client" | "business",
) {
  return consumer ? "/consumer/home" : mode === "business" ? "/dashboard" : "/";
}
