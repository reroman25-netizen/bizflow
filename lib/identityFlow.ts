import { safeTarget } from "./identityDestination";
type Flow = {
  kind: "signup" | "google" | "google-link" | "recovery" | "mail";
  target: string;
  actor?: string;
  email?: string;
  expires: number;
};
const key = "tiyin:identity:flow";
export function begin(input: Omit<Flow, "expires">) {
  if (!safeTarget(input.target)) throw Error();
  const allowed = [
    "https://id.tiyin.kz",
    "https://tiyin.kz",
    "https://www.tiyin.kz",
    "https://app.tiyin.kz",
  ];
  if (
    !allowed.includes(location.origin) &&
    !["localhost", "127.0.0.1"].includes(location.hostname)
  )
    throw Error();
  localStorage.setItem(
    key,
    JSON.stringify({ ...input, expires: Date.now() + 3600000 }),
  );
  return location.origin + "/auth/callback";
}
export function takeFlow(): Flow {
  const raw = localStorage.getItem(key);
  if (!raw) throw Error();
  localStorage.removeItem(key);
  const f = JSON.parse(raw);
  if (
    !safeTarget(f.target) ||
    !Number.isFinite(f.expires) ||
    f.expires < Date.now() ||
    !["signup", "recovery", "google", "google-link", "mail"].includes(f.kind)
  )
    throw Error();
  return f;
}
export const personal = (email?: string) =>
  !!email && !email.toLowerCase().endsWith("@telegram.tiyin.kz");
export const googleReady =
  process.env.NEXT_PUBLIC_TIYIN_PROVIDERS?.split(",").includes("google") &&
  process.env.NEXT_PUBLIC_TIYIN_GOOGLE_VERIFIED === "1";
export const googleLinkReady =
  googleReady &&
  process.env.NEXT_PUBLIC_TIYIN_PROVIDERS?.split(",").includes("google-link");
export const preview =
  process.env.NEXT_PUBLIC_SUPABASE_URL === "https://identity.invalid" &&
  typeof location !== "undefined" &&
  !["app.tiyin.kz", "tiyin.kz", "id.tiyin.kz"].includes(location.hostname);
