import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export const dynamic = "force-dynamic";

const MAX_FILE_SIZE_BYTES = 104857600; // 100 МБ

function sanitizeSegment(raw: string): string {
  return (raw || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
}

function resolveExtension(fileName: string, contentType: string): string {
  const fromName = (fileName.split(".").pop() || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (fromName && fromName.length <= 5) {
    return fromName;
  }
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
  if (ct.includes("png")) return "png";
  if (ct.includes("webp")) return "webp";
  if (ct.includes("heic")) return "heic";
  if (ct.includes("mp4")) return "mp4";
  if (ct.includes("quicktime") || ct.includes("mov")) return "mov";
  if (ct.includes("webm")) return "webm";
  return "bin";
}

async function ensureMediaBucket(admin: ReturnType<typeof getSupabaseAdmin>): Promise<string> {
  const { data: buckets } = await admin.storage.listBuckets();
  const list = Array.isArray(buckets) ? buckets : [];

  const preferred =
    list.find((b) => b.name === "business-media") ||
    list.find((b) => b.name === "media") ||
    list.find((b) => b.public);

  const bucketName = preferred?.name || "business-media";

  if (preferred) {
    await admin.storage
      .updateBucket(bucketName, {
        public: true,
        fileSizeLimit: MAX_FILE_SIZE_BYTES,
        allowedMimeTypes: null,
      })
      .catch(() => {});
  } else {
    await admin.storage
      .createBucket(bucketName, {
        public: true,
        fileSizeLimit: MAX_FILE_SIZE_BYTES,
        allowedMimeTypes: null,
      })
      .catch(() => {});
  }

  return bucketName;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      businessId?: string;
      folder?: string;
      fileName?: string;
      contentType?: string;
      fileSize?: number;
    };

    const businessId = sanitizeSegment(body.businessId || "");
    const folder = sanitizeSegment(body.folder || "general") || "general";
    const fileName = String(body.fileName || "file.jpg");
    const contentType = String(body.contentType || "application/octet-stream");
    const fileSize = Number(body.fileSize || 0);

    if (!businessId) {
      return NextResponse.json(
        { ok: false, error: "Не указан ID компании (businessId)." },
        { status: 400 }
      );
    }

    if (fileSize > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { ok: false, error: "Файл слишком большой. Максимальный размер — 100 МБ." },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();

    // Проверяем, что компания существует
    const { data: biz } = await admin
      .from("businesses")
      .select("id")
      .eq("id", businessId)
      .maybeSingle();

    if (!biz) {
      return NextResponse.json(
        { ok: false, error: "Компания не найдена." },
        { status: 404 }
      );
    }

    const bucketName = await ensureMediaBucket(admin);
    const ext = resolveExtension(fileName, contentType);
    const uniqueId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const objectPath = `${businessId}/${folder}/${uniqueId}.${ext}`;

    const { data: signedData, error: signedErr } = await admin.storage
      .from(bucketName)
      .createSignedUploadUrl(objectPath);

    if (signedErr || !signedData?.signedUrl || !signedData?.token) {
      return NextResponse.json(
        {
          ok: false,
          error: signedErr?.message || "Не удалось подготовить ссылку для загрузки файла.",
        },
        { status: 500 }
      );
    }

    const { data: pubData } = admin.storage.from(bucketName).getPublicUrl(objectPath);

    return NextResponse.json({
      ok: true,
      bucket: bucketName,
      path: objectPath,
      token: signedData.token,
      signedUrl: signedData.signedUrl,
      publicUrl: pubData.publicUrl,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Ошибка подготовки загрузки файла.",
      },
      { status: 500 }
    );
  }
}
