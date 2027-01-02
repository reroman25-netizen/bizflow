import { NextRequest } from "next/server";
import { accessJson, hashAccess, randomAccess, sameOrigin, uuid } from "@/lib/orderAccess";
import { connectAccess, connectCookie, ConnectError, requireConnectThread } from "@/lib/connectAccess";
import { storePrivateConnectMedia } from "@/lib/storefrontMedia";
import type { ConnectAccess } from "@/lib/connectAccess";

export const dynamic = "force-dynamic";
const guestSeconds = 30 * 86400;
const allowedMedia = new Map([
  ["application/pdf", "pdf"], ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
  ["image/gif", "gif"], ["image/avif", "avif"], ["video/mp4", "mp4"], ["video/webm", "webm"],
  ["video/quicktime", "mov"], ["audio/ogg", "ogg"], ["audio/webm", "webm"],
]);

function check(result: { error: unknown }) {
  if (result.error) throw result.error;
}

async function boundedJson(req: NextRequest) {
  const reader = req.body?.getReader();
  if (!reader) throw new ConnectError(400,"Запрос пуст.");
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.length;
    if (size > 16384) {
      await reader.cancel().catch(() => {});
      throw new ConnectError(413,"Запрос слишком большой.");
    }
    parts.push(part.value);
  }
  try { return JSON.parse(Buffer.concat(parts).toString("utf8")); }
  catch { throw new ConnectError(400,"Неверный формат запроса."); }
}

async function openThread(ctx: ConnectAccess, secret?: string) {
  const scope = ctx.actor === "customer" ? "customer" : "support";
  const subject = scope === "support" ? "support" : ctx.subject || `guest:${hashAccess(secret!)}`;
  if (secret) check(await ctx.admin.rpc("connect_create_guest",{
    p_business:ctx.business.id,p_hash:hashAccess(secret),p_expiry:new Date(Date.now()+guestSeconds*1000).toISOString(),
  }));
  const { error } = await ctx.admin.from("connect_threads").upsert({
    business_id: ctx.business.id, scope, subject,
    customer_name: scope === "support" ? "Поддержка TIYIN" : ctx.userId ? "Покупатель" : "Гость витрины",
  }, { onConflict: "business_id,scope,subject", ignoreDuplicates: true });
  if (error) throw error;
  const result = await ctx.admin.from("connect_threads").select("id")
    .eq("business_id",ctx.business.id).eq("scope",scope).eq("subject",subject).single();
  check(result);
  const response = accessJson({ id: result.data!.id });
  if (secret) response.cookies.set(connectCookie(ctx.business.id), secret, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: guestSeconds,
  });
  return response;
}

async function listThreads(ctx: ConnectAccess, search?:string) {
  if (ctx.actor === "customer" && !ctx.subject) return [];
  const result=await ctx.admin.rpc("connect_list_threads",{p_business:ctx.business.id,p_actor:ctx.actor,p_subject:ctx.subject,p_search:search || null});
  check(result);
  const telegramThreads = ctx.actor === "business" && process.env.TIYIN_TELEGRAM_V2 === "1" && result.data?.length
    ? await ctx.admin.from("telegram_shop_audience").select("thread_id").eq("business_id",ctx.business.id)
      .in("thread_id",result.data.map((row: { id: string }) => row.id))
    : {data:[],error:null};
  check(telegramThreads);
  const telegramIds = new Set(telegramThreads.data?.map(row => row.thread_id));
  return (result.data ?? []).map((row:{id:string;updated_at:string;[key:string]:unknown})=>{
    const {updated_at,...thread}=row;
    return {...thread,updatedAt:updated_at,...(telegramIds.has(row.id)?{channel:"telegram"}:{})};
  });
}

async function auditSupport(ctx: ConnectAccess, event: "case_list" | "case_read" | "attachment_read" | "passport_read", thread?: string) {
  if (ctx.actor !== "operator") return;
  check(await ctx.admin.from("connect_support_audit").insert({
    business_id:ctx.business.id,operator_id:ctx.userId,thread_id:thread ?? null,event,
  }));
}

async function loadMessages(ctx: ConnectAccess, id: string, before?: string | null) {
  const thread = await requireConnectThread(ctx,id);
  let query = ctx.admin.from("connect_messages").select("id,sender,body,reply_to,reference,created_at")
    .eq("business_id",ctx.business.id).eq("thread_id",id);
  if (before && /^\d+$/.test(before)) query = query.lt("id",before);
  const [messages, states] = await Promise.all([
    query.order("id",{ascending:false}).limit(60),
    ctx.admin.from("connect_thread_state").select("actor,received_through,read_through,typing_until")
      .eq("business_id",ctx.business.id).eq("thread_id",id).neq("actor",ctx.actor),
  ]);
  check(messages); check(states);
  const rows = (messages.data ?? []).reverse();
  const ids = rows.map(row => row.id);
  const files = ids.length ? await ctx.admin.from("connect_attachments").select("id,filename,content_type,message_id")
    .eq("business_id",ctx.business.id).eq("thread_id",id).in("message_id",ids) : {data:[],error:null};
  check(files);
  let delivery: Record<string, string> = {};
  if (process.env.TIYIN_TELEGRAM_V2 === "1" && ctx.actor === "business" && thread.subject.startsWith("telegram:") && ids.length) {
    const result = await ctx.admin.rpc("telegram_shop_reply_status",{p_business:ctx.business.id,p_thread:id,p_ids:ids});
    check(result); delivery = result.data ?? {};
  }
  await auditSupport(ctx,"case_read",id);
  return { messages:rows.map(row => ({ ...row, attachment:files.data?.find(file => file.message_id === row.id),
      ...(delivery[row.id] ? {telegramDelivery:delivery[row.id]} : {}),
    })),
    peerReceived:Math.max(0,...(states.data ?? []).map(row => row.received_through ?? 0)),
    peerRead:Math.max(0,...(states.data ?? []).map(row => row.read_through ?? 0)),
    typing:(states.data ?? []).some(row => row.typing_until && Date.parse(row.typing_until)>Date.now()),
    hasMore:rows.length === 60 };
}

async function getReference(ctx: ConnectAccess, thread: {scope:string;subject:string}, input: { kind?: unknown; id?: unknown } | undefined) {
  if (!input) return null;
  if (typeof input.id !== "string" || !uuid.test(input.id)) throw new ConnectError(400,"Неверная карточка.");
  if (input.kind === "order" || input.kind === "invoice") {
    const buyer = thread.subject.startsWith("user:") ? thread.subject.slice(5) : "";
    if (thread.scope !== "customer" || !uuid.test(buyer) || ctx.actor !== "business") {
      throw new ConnectError(403,"Карточка доступна только в подтверждённом диалоге с покупателем.");
    }
    let query=ctx.admin.from("orders").select("id,order_code,total_price,source")
      .eq("id",input.id).eq("business_id",ctx.business.id).eq("user_id",buyer);
    if(input.kind==="invoice")query=query.eq("source","invoice");
    const order=await query.maybeSingle();
    check(order);
    if(!order.data)throw new ConnectError(404,"Заказ для этого покупателя не найден.");
    return {kind:input.kind,id:order.data.id,title:`${input.kind==="invoice"?"Счёт":"Заказ"} №${order.data.order_code}`,amount:order.data.total_price};
  }
  if (input.kind !== "product" || thread.scope !== "customer") {
    throw new ConnectError(400,"Карточка недоступна в этом диалоге.");
  }
  const result = await ctx.admin.from("products").select("id,name,price,image_url")
    .eq("id",input.id).eq("business_id",ctx.business.id).eq("is_available",true).maybeSingle();
  check(result);
  if (!result.data) throw new ConnectError(404,"Товар не найден.");
  return { kind:"product", id:result.data.id, title:result.data.name, amount:result.data.price };
}

function handleError(error: unknown) {
  if (error instanceof ConnectError) return accessJson({ error:error.message },error.status);
  if (error && typeof error === "object" && "message" in error && error.message === "connect_rate_limit") {
    return accessJson({ error:"Слишком много сообщений. Повторите через минуту." },429);
  }
  return accessJson({ error:"TIYIN Connect временно недоступен." },503);
}

export async function GET(req: NextRequest) {
  try {
    const params = req.nextUrl.searchParams;
    const ctx = await connectAccess(req,Object.fromEntries(params));
    const thread = params.get("thread");
    const attachment = params.get("attachment");
    if (params.get("passport")==="true") {
      if (ctx.actor!=="operator") throw new ConnectError(403,"Паспорт доступен операторам поддержки.");
      const result=await ctx.admin.from("businesses").select("city,category").eq("id",ctx.business.id).single();
      check(result);
      await auditSupport(ctx,"passport_read");
      return accessJson({passport:result.data});
    }
    if (attachment && thread && uuid.test(attachment)) {
      await requireConnectThread(ctx,thread);
      const result = await ctx.admin.from("connect_attachments").select("object_path,filename")
        .eq("id",attachment).eq("thread_id",thread).eq("business_id",ctx.business.id).not("message_id","is",null).maybeSingle();
      check(result);
      if (!result.data) throw new ConnectError(404,"Вложение не найдено.");
      const signed = await ctx.admin.storage.from("tiyin-connect-private")
        .createSignedUrl(result.data.object_path,60,{ download:result.data.filename });
      check(signed);
      await auditSupport(ctx,"attachment_read",thread);
      return accessJson({ url:signed.data?.signedUrl });
    }
    if (thread && params.get("cards")==="true") {
      const row=await requireConnectThread(ctx,thread);
      if(ctx.actor!=="business" || row.scope!=="customer")throw new ConnectError(403,"Карточки недоступны.");
      const [products,orders]=await Promise.all([
        ctx.admin.from("products").select("id,name").eq("business_id",ctx.business.id).eq("is_available",true).limit(50),
        row.subject.startsWith("user:") ? ctx.admin.from("orders").select("id,order_code,source").eq("business_id",ctx.business.id)
          .eq("user_id",row.subject.slice(5)).order("created_at",{ascending:false}).limit(30) : {data:[],error:null},
      ]);
      check(products);check(orders);
      return accessJson({cards:[
        ...(products.data??[]).map(item=>({id:item.id,kind:"product",name:item.name})),
        ...(orders.data??[]).map(item=>({id:item.id,kind:item.source==="invoice"?"invoice":"order",
          name:`${item.source==="invoice"?"Счёт":"Заказ"} №${item.order_code}`})),
      ]});
    }
    if (thread) return accessJson(await loadMessages(ctx,thread,params.get("before")));
    const quick = ctx.actor === "business" ? await ctx.admin.from("connect_quick_replies").select("id,body")
      .eq("business_id",ctx.business.id).order("id").limit(40) : {data:[],error:null};
    check(quick);
    const threads=await listThreads(ctx);
    await auditSupport(ctx,"case_list");
    return accessJson({threads,quickReplies:quick.data,business:{id:ctx.business.id,name:ctx.business.name},
      actor:ctx.actor,registered:Boolean(ctx.userId)});
  } catch (error) { return handleError(error); }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return accessJson({ error:"Недопустимый источник запроса." },403);
  try {
    if (req.headers.get("content-type")?.startsWith("application/octet-stream")) {
      const params = Object.fromEntries(req.nextUrl.searchParams);
      const ctx = await connectAccess(req,params);
      const thread = await requireConnectThread(ctx,params.thread);
      const size = Number(req.headers.get("content-length"));
      if (!Number.isInteger(size) || size < 1 || size > 10485760) throw new ConnectError(413,"Вложение должно быть до 10 МиБ.");
      const bytes = Buffer.from(await req.arrayBuffer());
      if (bytes.length !== size) throw new ConnectError(400,"Неверный размер вложения.");
      const filename = (params.name || "attachment").replace(/[\x00-\x1f/\\]/g,"_").slice(0,120);
      const { validateSlideMedia } = await import("@/lib/slideMediaFormat");
      const detected = await validateSlideMedia(bytes);
      let mime = "contentType" in detected ? detected.contentType : "";
      if (bytes.subarray(0,5).equals(Buffer.from("%PDF-"))) mime = "application/pdf";
      if (bytes.subarray(0,4).equals(Buffer.from("OggS"))) mime = "audio/ogg";
      if (mime === "video/webm" && params.media === "audio/webm") mime = "audio/webm";
      const extension = allowedMedia.get(mime);
      if (!extension) throw new ConnectError(415,"Формат вложения не поддерживается.");
      const pending = await ctx.admin.from("connect_attachments").select("id",{count:"exact",head:true})
        .eq("business_id",ctx.business.id).eq("thread_id",thread.id).eq("uploader",ctx.actor).is("message_id",null);
      check(pending);
      if ((pending.count ?? 0) >= 8) throw new ConnectError(429,"Отправьте ранее загруженные вложения.");
      const { path:objectPath,error:uploadError }=await storePrivateConnectMedia(ctx.admin,{businessId:ctx.business.id,
        threadId:thread.id,body:"bytes" in detected ? detected.bytes : bytes,extension,contentType:mime});
      if (uploadError) throw uploadError;
      const row = await ctx.admin.from("connect_attachments").insert({business_id:ctx.business.id,thread_id:thread.id,
        uploader:ctx.actor, object_path:objectPath,filename,content_type:mime}).select("id,filename").single();
      if (row.error) {
        await ctx.admin.storage.from("tiyin-connect-private").remove([objectPath]);
        throw row.error;
      }
      return accessJson({attachment:row.data},201);
    }
    const body = await boundedJson(req);
    if (!body || typeof body !== "object") throw new ConnectError(400,"Неверный запрос.");
    const ctx = await connectAccess(req,body);
    if (body.action === "search" && ctx.actor === "business") {
      const term=typeof body.term==="string"?body.term.trim().slice(0,100):"";
      return accessJson({threads:await listThreads(ctx,term)});
    }
    if (body.action === "open") return openThread(ctx, ctx.actor === "customer" && !ctx.subject ? randomAccess() : undefined);
    if (body.action === "quickReply" && ctx.actor === "business") {
      const reply = typeof body.body === "string" ? body.body.trim() : "";
      if (!reply || reply.length > 500) throw new ConnectError(400,"Введите текст до 500 символов.");
      check(await ctx.admin.from("connect_quick_replies").upsert({business_id:ctx.business.id,body:reply},{onConflict:"business_id,body"}));
      return accessJson({ok:true});
    }
    const thread = await requireConnectThread(ctx,body.thread);
    if (body.action === "retryTelegram" && process.env.TIYIN_TELEGRAM_V2 === "1" && ctx.actor === "business") {
      if (!Number.isSafeInteger(body.messageId) || body.messageId <= 0 || !thread.subject.startsWith("telegram:")) {
        throw new ConnectError(400,"Сообщение Telegram недоступно.");
      }
      const retry = await ctx.admin.rpc("telegram_shop_retry_reply",{p_business:ctx.business.id,p_thread:thread.id,p_message:body.messageId});
      check(retry);
      if (retry.data !== true) throw new ConnectError(409,"Сообщение пока нельзя отправить повторно.");
      return accessJson({ok:true});
    }
    if (body.action === "send") {
      const text = typeof body.body === "string" ? body.body.trim() : "";
      if (text.length > 4000 || typeof body.operationId !== "string" || !uuid.test(body.operationId)
        || (body.replyTo != null && (!Number.isSafeInteger(body.replyTo) || body.replyTo < 1))
        || (body.attachment != null && (typeof body.attachment !== "string" || !uuid.test(body.attachment)))) {
        throw new ConnectError(400,"Проверьте текст сообщения и вложения.");
      }
      const reference = await getReference(ctx,thread,body.reference);
      if (!text && !reference && !body.attachment) throw new ConnectError(400,"Сообщение пустое.");
      const sent = await ctx.admin.rpc("connect_send",{p_business:ctx.business.id,p_thread:thread.id,p_sender:ctx.actor,
        p_operation:body.operationId,p_body:text,p_reply:body.replyTo ?? null,p_reference:reference,p_attachment:body.attachment ?? null});
      check(sent);
      return accessJson({id:sent.data},201);
    }
    if (body.action === "state") {
      const patch: Record<string, unknown> = {};
      if (typeof body.pinned === "boolean") patch.pinned = body.pinned;
      if (typeof body.archived === "boolean") patch.archived = body.archived;
      if (body.typing === true) patch.typing_until = new Date(Date.now()+3500).toISOString();
      if (Object.keys(patch).length) check(await ctx.admin.from("connect_thread_state")
        .upsert({ business_id:ctx.business.id,thread_id:thread.id,actor:ctx.actor,...patch },{onConflict:"business_id,thread_id,actor"}));
      const cursor=body.readThrough ?? body.receivedThrough;
      if (Number.isSafeInteger(cursor) && cursor > 0) {
        const result = await ctx.admin.rpc("connect_mark_read",{p_business:ctx.business.id,p_thread:thread.id,p_actor:ctx.actor,p_message:cursor,p_read:body.readThrough!=null});
        check(result);
      }
      return accessJson({ok:true});
    }
    throw new ConnectError(400,"Неизвестное действие.");
  } catch (error) { return handleError(error); }
}
