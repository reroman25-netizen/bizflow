import { NextRequest } from "next/server";
import { accessJson,sameOrigin,uuid } from "@/lib/orderAccess";
import { connectPushEndpoint } from "@/lib/connectPush";
import { getOrCreateVapidKeys } from "@/lib/webPush";
import { connectAccess,ConnectError } from "@/lib/connectAccess";

export const dynamic = "force-dynamic";

function checked<T>(result: { data:T; error:unknown }) {
  if (result.error) throw result.error;
  return result.data;
}

function fail(error: unknown) {
  if (error instanceof ConnectError) return accessJson({error:error.message},error.status);
  const code = error && typeof error === "object" && "message" in error ? error.message : "";
  if (code === "connect_campaign_rate_limit") return accessJson({error:"Достигнут дневной лимит рассылок."},429);
  if (code === "connect_campaign_audience_limit") return accessJson({error:"Для отправки должно быть от 1 до 5000 получателей."},400);
  if (code === "connect_draft_missing") return accessJson({error:"Черновик не найден."},404);
  if (code === "connect_draft_conflict") return accessJson({error:"Черновик изменён или уже опубликован. Откройте его снова."},409);
  return accessJson({error:"Рассылки временно недоступны."},503);
}

export async function GET(req:NextRequest) {
  try {
    const options = Object.fromEntries(req.nextUrl.searchParams);
    const {admin,business,actor,userId} = await connectAccess(req,options);
    if (actor === "operator") throw new ConnectError(403,"Нет доступа к рассылкам.");
    if (actor === "customer") {
      if (!userId) return accessJson({subscribed:false,campaigns:[]});
      if (options.push==="key") {
        const consent=checked(await admin.from("connect_marketing_consents").select("opted_in")
          .eq("business_id",business.id).eq("user_id",userId).maybeSingle());
        if (!consent?.opted_in) throw new ConnectError(403,"Сначала подтвердите подписку на рассылки.");
        return accessJson({publicKey:(await getOrCreateVapidKeys()).publicKey});
      }
      const consent = checked(await admin.from("connect_marketing_consents").select("opted_in")
        .eq("business_id",business.id).eq("user_id",userId).maybeSingle());
      if (!consent?.opted_in) return accessJson({subscribed:false,campaigns:[]});
      const deliveries = checked(await admin.from("connect_campaign_deliveries")
        .select("campaign_id,delivered_at,read_at, connect_campaigns!inner(id,title,body,reference,available_at,cancelled_at)")
        .eq("business_id",business.id).eq("user_id",userId).is("revoked_at",null)
        .is("connect_campaigns.cancelled_at",null).lte("connect_campaigns.available_at",new Date().toISOString()).limit(30));
      const undelivered = (deliveries ?? []).filter(row => !row.delivered_at).map(row => row.campaign_id);
      if (undelivered.length) checked(await admin.from("connect_campaign_deliveries")
        .update({delivered_at:new Date().toISOString()}).eq("business_id",business.id).eq("user_id",userId)
        .in("campaign_id",undelivered).is("revoked_at",null).is("delivered_at",null).select("campaign_id"));
      return accessJson({subscribed:true,campaigns:deliveries});
    }
    const campaigns = checked(await admin.rpc("connect_campaign_overview",{p_business:business.id}));
    const products = checked(await admin.from("products").select("id,name,category").eq("business_id",business.id).eq("is_available",true).limit(100));
    const counts = await Promise.all([0,1,2,3,5].map(async segment => {
      const result = await admin.rpc("connect_campaign_recipients",{p_business:business.id,p_segment:segment,p_product:null,p_category:null},{head:true,count:"exact"});
      checked(result);
      return [segment,result.count ?? 0];
    }));
    const categories=Array.from(new Set((products ?? []).map(item=>item.category).filter(Boolean)));
    return accessJson({campaigns,products,categories,segments:Object.fromEntries(counts)});
  } catch(error) {return fail(error);}
}

export async function POST(req:NextRequest) {
  if (!sameOrigin(req)) return accessJson({error:"Недопустимый источник запроса."},403);
  try {
    const length=Number(req.headers.get("content-length"));
    if (!length || length>16384) throw new ConnectError(413,"Запрос слишком большой.");
    const body=await req.json();
    const {admin,business,actor,userId}=await connectAccess(req,body);
    if (actor==="customer" && userId && body.action==="consent" && typeof body.optedIn==="boolean") {
      const existing=checked(await admin.from("clients").select("id").eq("business_id",business.id)
        .eq("user_id",userId).limit(1).maybeSingle());
      if (body.optedIn && !existing) throw new ConnectError(403,"Подписка доступна покупателям этого бизнеса.");
      checked(await admin.rpc("connect_set_consent",{p_business:business.id,p_user:userId,p_opted_in:body.optedIn}));
      return accessJson({ok:true});
    }
    if (actor==="customer" && userId && body.action==="push") {
      const consent=checked(await admin.from("connect_marketing_consents").select("opted_in")
        .eq("business_id",business.id).eq("user_id",userId).maybeSingle());
      if (!consent?.opted_in) throw new ConnectError(403,"Сначала подтвердите подписку на рассылки.");
      const {endpoint,keys}=body.subscription ?? {};
      if (!connectPushEndpoint(endpoint) || typeof keys?.p256dh!=="string" || !/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh)
        || typeof keys?.auth!=="string" || !/^[A-Za-z0-9_-]{22}$/.test(keys.auth)) {
        throw new ConnectError(400,"Подписка Push не поддерживается.");
      }
      checked(await admin.from("connect_push_subscriptions").upsert({business_id:business.id,user_id:userId,
        endpoint,p256dh:keys.p256dh,auth:keys.auth},{onConflict:"business_id,user_id"}).select("business_id"));
      return accessJson({ok:true});
    }
    if (actor==="customer" && userId && body.action==="event" && typeof body.id==="string" && uuid.test(body.id)) {
      const consent=checked(await admin.from("connect_marketing_consents").select("opted_in")
        .eq("business_id",business.id).eq("user_id",userId).maybeSingle());
      if (!consent?.opted_in) throw new ConnectError(403,"Подписка не активна.");
      const row=checked(await admin.from("connect_campaign_deliveries").select("campaign_id,connect_campaigns!inner(id)")
        .eq("user_id",userId).eq("business_id",business.id).eq("campaign_id",body.id).is("revoked_at",null)
        .is("connect_campaigns.cancelled_at",null).lte("connect_campaigns.available_at",new Date().toISOString()).maybeSingle());
      if (!row) throw new ConnectError(404,"Уведомление не найдено.");
      const field=body.event==="click"?"clicked_at":"read_at";
      checked(await admin.from("connect_campaign_deliveries").update({[field]:new Date().toISOString()})
        .eq("business_id",business.id).eq("user_id",userId).eq("campaign_id",body.id).is("revoked_at",null).is(field,null).select("campaign_id"));
      return accessJson({ok:true});
    }
    if (actor!=="business") throw new ConnectError(403,"Нет доступа к управлению рассылками.");
    if (body.action==="cancel" && typeof body.id==="string" && uuid.test(body.id)) {
      checked(await admin.from("connect_campaigns").update({cancelled_at:new Date().toISOString()})
        .eq("business_id",business.id).eq("id",body.id).gt("available_at",new Date().toISOString()).select("id").single());
      return accessJson({ok:true});
    }
    const title=typeof body.title==="string"?body.title.trim():"";
    const text=typeof body.body==="string"?body.body.trim():"";
    if (body.action!=="create" || !title || title.length>120 || !text || text.length>4000
      || !Number.isInteger(body.segment) || body.segment<0 || body.segment>5
      || typeof body.operationId!=="string" || !uuid.test(body.operationId)) throw new ConnectError(400,"Проверьте поля рассылки.");
    if (typeof body.draft !== "boolean"
      || (body.draftId != null && (typeof body.draftId !== "string" || !uuid.test(body.draftId)))
      || (body.revision != null && (typeof body.revision !== "string" || !uuid.test(body.revision)))) {
      throw new ConnectError(400,"Проверьте номер версии черновика.");
    }
    let reference: { id?:string;name:string;image_url?:string;category?:string;kind?:string } | null=null;
    const category=typeof body.category==="string"?body.category.trim():"";
    if(category.length>120 || (category && body.product)) throw new ConnectError(400,"Выберите товар или категорию.");
    if (body.product) {
      if (typeof body.product!=="string" || !uuid.test(body.product)) throw new ConnectError(400,"Неверный товар.");
      reference=checked(await admin.from("products").select("id,name,image_url").eq("business_id",business.id)
        .eq("id",body.product).eq("is_available",true).maybeSingle());
      if (!reference) throw new ConnectError(404,"Товар не найден.");
    }
    if(category){
      const item=checked(await admin.from("products").select("category").eq("business_id",business.id)
        .eq("category",category).eq("is_available",true).limit(1).maybeSingle());
      if(!item)throw new ConnectError(404,"Категория не найдена.");
      reference={name:category,category};
    }
    if (body.segment===4 && !reference) throw new ConnectError(400,"Выберите товар или категорию для сегмента.");
    if (typeof body.imageUrl === "string" && body.imageUrl) {
      let image: URL;
      try { image=new URL(body.imageUrl); } catch { throw new ConnectError(400,"Неверная ссылка на фото."); }
      const origin=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
      const prefix=`/storage/v1/object/public/tiyin-media/${business.id}/slides/`;
      if (image.origin!==origin || image.username || image.password || image.search || image.hash ||
        !image.pathname.startsWith(prefix) || !/^[a-z0-9-]+\.(jpg|png|gif|webp|avif)$/.test(image.pathname.slice(prefix.length))) {
        throw new ConnectError(400,"Фото должно принадлежать этому бизнесу.");
      }
      reference={name:reference?.name ?? "Фото рассылки",...reference,image_url:image.toString(),kind:reference?.id || reference?.category ? undefined : "image"};
    }
    const planned=body.availableAt ? Date.parse(body.availableAt) : null;
    if (planned!==null && !Number.isFinite(planned)) throw new ConnectError(400,"Проверьте дату отправки.");
    const id=checked(await admin.rpc("connect_create_campaign",{p_business:business.id,p_operation:body.operationId,p_title:title,
      p_body:text,p_segment:body.segment,p_product:reference?.id ?? null,p_category:category||null,p_reference:reference,
      p_available:body.draft ? null : new Date(planned ?? Date.now()).toISOString(),
      p_draft_id:body.draftId ?? null,p_revision:body.revision ?? null,
      p_planned:planned===null ? null : new Date(planned).toISOString()}));
    return accessJson({id},201);
  } catch(error) {return fail(error);}
}
