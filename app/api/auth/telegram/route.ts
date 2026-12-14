import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { consume, acceptOnce } from "@/lib/telegramLinkStore";

export const dynamic = "force-dynamic";

interface TelegramUserPayload {
  id: number | string;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date?: number | string;
  hash?: string;
}

interface VerifiedTelegramUser {
  id: string;
  fullName: string;
  username: string;
}

const MAX_AUTH_AGE_SECONDS = 300;

function timingSafeHexEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length || bufA.length === 0) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function verifyWebAppInitData(
  initData: string,
  botToken: string,
): { ok: true; user: VerifiedTelegramUser } | { ok: false; error: string } {
  const params = new URLSearchParams(initData);
  if (new Set(params.keys()).size !== Array.from(params.keys()).length)
    return { ok: false, error: "Откройте Telegram заново." };
  const hash = params.get("hash") || "";
  if (!hash) {
    return { ok: false, error: "Отсутствует подпись Telegram Mini App." };
  }

  const authDate = Number(params.get("auth_date") || "0");
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(authDate) ||
    !authDate ||
    Math.abs(nowSec - authDate) > MAX_AUTH_AGE_SECONDS
  ) {
    return {
      ok: false,
      error: "Сессия Telegram устарела. Откройте приложение заново.",
    };
  }

  const entries: string[] = [];
  params.forEach((value, key) => {
    if (key !== "hash") {
      entries.push(`${key}=${value}`);
    }
  });
  entries.sort();
  const dataCheckString = entries.join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();
  const computedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (!timingSafeHexEqual(computedHash, hash)) {
    return { ok: false, error: "Неверная подпись Telegram Mini App." };
  }

  const rawUser = params.get("user");
  if (!rawUser) {
    return { ok: false, error: "Не удалось получить данные профиля Telegram." };
  }

  try {
    const parsed = JSON.parse(rawUser) as TelegramUserPayload;
    if (!parsed.id) {
      return { ok: false, error: "Некорректный Telegram ID." };
    }
    const fullName = [parsed.first_name, parsed.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();
    return {
      ok: true,
      user: {
        id: String(parsed.id),
        fullName: fullName || parsed.username || `Пользователь ${parsed.id}`,
        username: String(parsed.username || "").trim(),
      },
    };
  } catch {
    return { ok: false, error: "Ошибка разбора данных Telegram." };
  }
}

function verifyWidgetData(
  widgetData: TelegramUserPayload,
  botToken: string,
): { ok: true; user: VerifiedTelegramUser } | { ok: false; error: string } {
  const hash = String(widgetData.hash || "");
  if (!hash || !widgetData.id) {
    return { ok: false, error: "Неполные данные авторизации Telegram." };
  }

  const authDate = Number(widgetData.auth_date || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(authDate) ||
    !authDate ||
    Math.abs(nowSec - authDate) > MAX_AUTH_AGE_SECONDS
  ) {
    return { ok: false, error: "Запрос входа устарел. Попробуйте ещё раз." };
  }

  const allowedKeys = [
    "auth_date",
    "first_name",
    "id",
    "last_name",
    "photo_url",
    "username",
  ] as const;

  const entries: string[] = [];
  for (const key of allowedKeys) {
    const val = widgetData[key];
    if (val !== undefined && val !== null && String(val) !== "") {
      entries.push(`${key}=${String(val)}`);
    }
  }
  entries.sort();
  const dataCheckString = entries.join("\n");

  const secretKey = crypto.createHash("sha256").update(botToken).digest();
  const computedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  if (!timingSafeHexEqual(computedHash, hash)) {
    return { ok: false, error: "Подпись Telegram не прошла проверку." };
  }

  const fullName = [widgetData.first_name, widgetData.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  return {
    ok: true,
    user: {
      id: String(widgetData.id),
      fullName:
        fullName || widgetData.username || `Пользователь ${widgetData.id}`,
      username: String(widgetData.username || "").trim(),
    },
  };
}

async function attachTelegramToUser(
  admin: SupabaseClient,
  targetUserId: string,
  tgUser: VerifiedTelegramUser,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  // The unique Telegram index arbitrates concurrent links. Never merge identities here.
  const { data: linked, error } = await admin
    .from("profiles")
    .update({ telegram_id: tgUser.id, telegram_username: tgUser.username })
    .eq("id", targetUserId)
    .or(`telegram_id.is.null,telegram_id.eq.${tgUser.id}`)
    .select("id")
    .maybeSingle();
  if (error || !linked) {
    return {
      ok: false,
      status: 409,
      error: "Проверьте текущую привязку Telegram в профиле TIYIN.",
    };
  }

  return { ok: true };
}

export async function POST(req: NextRequest) {
  try {
    const botToken = (process.env.TELEGRAM_AUTH_BOT_TOKEN || "").trim();

    if (!botToken) {
      return NextResponse.json(
        { error: "Вход через Telegram пока недоступен." },
        { status: 500 },
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { error: "Вход временно недоступен." },
        { status: 500 },
      );
    }

    const body = await req.json();
    if (body.action === "link_by_code")
      return NextResponse.json(
        { error: "Запросите новый код." },
        { status: 400 },
      );
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const action = body.action === "link" ? "link" : "login";
    const roleMode = "client";
    const allowCreate = body.allowCreate === true && body.consent === true;
    let subject: string | null = null;
    if (action === "link") {
      const token = req.headers
        .get("authorization")
        ?.match(/^Bearer (.+)$/)?.[1];
      if (token) {
        const { data, error } = await admin.auth.getUser(token);
        if (!error && data.user && !data.user.is_anonymous)
          subject = data.user.id;
      }
      if (!subject)
        return NextResponse.json(
          { error: "Войдите повторно." },
          { status: 401 },
        );
    }
    let tgUser: VerifiedTelegramUser;
    let signature = "";
    if (body.mode === "bot") {
      const id = await consume(
        admin,
        subject ? "link" : allowCreate ? "register" : "login",
        subject,
        String(body.id),
        req.cookies.get("__Host-tiyin-id")?.value || "",
        String(body.code),
      );
      if (!id)
        return NextResponse.json(
          { error: "Код не подходит или истёк. Повторите запрос." },
          { status: 401 },
        );
      tgUser = { id, username: "", fullName: "Пользователь Telegram" };
    } else {
      const raw = String(body.initData || "");
      const mini = body.mode === "webapp";
      const verified = mini
        ? verifyWebAppInitData(raw, botToken)
        : verifyWidgetData(body.widgetData || {}, botToken);
      if (!verified.ok)
        return NextResponse.json({ error: verified.error }, { status: 401 });
      tgUser = verified.user;
      signature = mini
        ? new URLSearchParams(raw).get("hash") || ""
        : String(body.widgetData?.hash || "");
    }
    if (!/^[1-9][0-9]{0,19}$/.test(tgUser.id))
      return NextResponse.json(
        { error: "Некорректный Telegram ID" },
        { status: 401 },
      );
    const expired = () =>
      NextResponse.json(
        { error: "Откройте Telegram заново или получите код у бота." },
        { status: 409 },
      );
    if (subject) {
      if (body.mode !== "bot" && !(await acceptOnce(admin, signature)))
        return expired();
      const result = await attachTelegramToUser(admin, subject, tgUser);
      return result.ok
        ? NextResponse.json({ ok: true, telegram_id: tgUser.id })
        : NextResponse.json({ error: result.error }, { status: result.status });
    }

    const { data: existingProfile, error: profileError } = await admin
      .from("profiles")
      .select("id, email, role, full_name")
      .eq("telegram_id", tgUser.id)
      .maybeSingle();

    // Notification channel ownership is not an authentication factor.
    if (profileError)
      return NextResponse.json(
        { error: "Не удалось проверить профиль." },
        { status: 503 },
      );

    // Если Telegram ещё не привязан и запрошен безопасный режим без молчаливого создания дубля
    if (!existingProfile && !allowCreate) {
      return NextResponse.json({
        ok: true,
        needs_choice: true,
        telegram_id: tgUser.id,
        telegram_username: tgUser.username,
        full_name: tgUser.fullName,
      });
    }

    if (body.mode !== "bot" && !(await acceptOnce(admin, signature)))
      return expired();
    let targetUserId = existingProfile?.id || "";
    let targetEmail = "";
    let targetRole: string = existingProfile?.role || roleMode;

    if (targetUserId) {
      // Only Auth can supply the current mailbox for this UUID.
      const { data: authUserData } =
        await admin.auth.admin.getUserById(targetUserId);
      if (authUserData?.user?.email) {
        if (authUserData.user.id !== targetUserId) return expired();
        targetEmail = authUserData.user.email;
      }
    } else {
      const syntheticEmail = `tg_${tgUser.id}@telegram.tiyin.kz`;

      // Пытаемся создать нового пользователя в Supabase Auth
      const { data: created, error: createErr } =
        await admin.auth.admin.createUser({
          email: syntheticEmail,
          email_confirm: true,
          user_metadata: {
            full_name: tgUser.fullName,
            telegram_id: tgUser.id,
            telegram_username: tgUser.username,
          },
        });

      if (createErr || !created.user) {
        return NextResponse.json(
          {
            error:
              "Не удалось создать профиль. Войдите через существующий аккаунт.",
          },
          { status: 409 },
        );
      }
      targetUserId = created.user.id;
      targetEmail = created.user.email || syntheticEmail;
      const { error: writeError } = await admin.from("profiles").upsert({
        id: targetUserId,
        email: targetEmail,
        full_name: tgUser.fullName,
        role: roleMode,
        telegram_id: tgUser.id,
        telegram_username: tgUser.username,
      });

      if (writeError)
        return NextResponse.json(
          { error: "Не удалось сохранить профиль." },
          { status: 409 },
        );
      targetRole = roleMode;
    }

    if (!targetEmail)
      return NextResponse.json(
        { error: "Нет подтверждённого аккаунта." },
        { status: 403 },
      );
    // Генерируем одноразовый magiclink-токен, чтобы браузер получил полноценную сессию Supabase
    const { data: linkData, error: linkErr } =
      await admin.auth.admin.generateLink({
        type: "magiclink",
        email: targetEmail,
      });

    if (
      linkErr ||
      linkData?.user?.id !== targetUserId ||
      !linkData?.properties?.hashed_token
    ) {
      return NextResponse.json(
        { error: "Не удалось создать сессию входа." },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        token_hash: linkData.properties.hashed_token,
        role: targetRole,
        telegram_id: tgUser.id,
        telegram_username: tgUser.username,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    return NextResponse.json(
      { error: "Не удалось войти через Telegram." },
      { status: 500 },
    );
  }
}
