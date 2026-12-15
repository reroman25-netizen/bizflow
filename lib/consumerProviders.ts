// Enable each integration only after its callback and credentials are verified.
const enabled = (process.env.NEXT_PUBLIC_TIYIN_PROVIDERS || "").split(",");
export const consumerTelegram = enabled.includes("telegram");
export const consumerGoogle = enabled.includes("google");
export const consumerGoogleLink =
  consumerGoogle && enabled.includes("google-link");
