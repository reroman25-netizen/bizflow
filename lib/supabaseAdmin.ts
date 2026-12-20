import { createClient, SupabaseClient } from "@supabase/supabase-js";

export function getSupabaseAdmin(fetcher?: typeof fetch): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Не заданы переменные NEXT_PUBLIC_SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY"
    );
  }

  // Keep public object URLs canonical when server requests use a private gateway.
  const internal = process.env.SUPABASE_INTERNAL_URL;
  if (internal && !fetcher) {
    const prefix = url.replace(/\/$/, "") + "/";
    fetcher = (input, init) => {
      const target = input.toString();
      if (!target.startsWith(prefix)) throw Error("Unexpected Supabase destination");
      return fetch(internal.replace(/\/$/, "") + "/" + target.slice(prefix.length), {
        ...init, redirect: "error",
      });
    };
  }
  return createClient(url, serviceKey, {
    ...(fetcher ? { global: { fetch: fetcher } } : {}),
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function verifyAdminRequest(authHeader: string | null) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false as const, error: "Требуется авторизация" };
  }
  const token = authHeader.slice(7).trim();
  const admin = getSupabaseAdmin();
  const { data: userData, error } = await admin.auth.getUser(token);
  if (error || !userData?.user || userData.user.is_anonymous) {
    return { ok: false as const, error: "Недействительная сессия" };
  }

  const user = userData.user;
  const envAdminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const userEmail = (user.email || "").trim().toLowerCase();

  let isAdmin = Boolean(user.email_confirmed_at && envAdminEmail && userEmail && userEmail === envAdminEmail);

  if (!isAdmin) {
    const { data: profile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();
    if (profile?.role === "admin") {
      isAdmin = true;
    }
  }

  if (!isAdmin) {
    return { ok: false as const, error: "Доступ разрешен только супер-администратору" };
  }

  return { ok: true as const, user, admin };
}

export async function verifyBusinessOwnerRequest(authHeader: string | null) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false as const, error: "Требуется авторизация" };
  }
  const token = authHeader.slice(7).trim();
  const admin = getSupabaseAdmin();
  const { data: userData, error } = await admin.auth.getUser(token);
  if (error || !userData?.user || userData.user.is_anonymous) {
    return { ok: false as const, error: "Недействительная сессия" };
  }

  const { data: business } = await admin
    .from("businesses")
    .select("*")
    .eq("owner_id", userData.user.id)
    .maybeSingle();

  if (!business) {
    return { ok: false as const, error: "Бизнес не найден" };
  }

  return { ok: true as const, user: userData.user, business, admin };
}
