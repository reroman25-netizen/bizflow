import { storefrontPwaPaths } from "@/lib/storefrontPwa";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { sendPushToBusiness, sendSingleWebPush } from "@/lib/webPush";

export function connectPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash
      && ["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"].includes(url.hostname);
  } catch { return false; }
}

export async function runConnectPushTick() {
  const admin=getSupabaseAdmin();
  const chat=await admin.rpc("connect_claim_chat_push",{p_limit:12});
  if (chat.error) throw chat.error;
  const recipients=new Map<string,string>();
  for(const item of chat.data ?? []) recipients.set(item.business_id,item.thread_id);
  await Promise.allSettled(Array.from(recipients).map(([business,thread])=>sendPushToBusiness(business,{
    title:"Новое сообщение в TIYIN Connect",body:"Откройте кабинет для ответа.",
    url:`/dashboard?tab=connect`,tag:`connect-chat-${thread}`,
  },AbortSignal.timeout(5000))));
  const claims=await admin.rpc("connect_claim_push",{p_limit:12});
  if (claims.error) throw claims.error;
  return Promise.allSettled((claims.data ?? []).map(async (claim:{business_id:string;campaign_id:string;user_id:string;push_claim:string})=>{
    const {business_id:business,campaign_id:campaign,user_id:user,push_claim:lease}=claim;
    const [consent,record,subscription,store]=await Promise.all([
      admin.from("connect_marketing_consents").select("opted_in").eq("business_id",business).eq("user_id",user).maybeSingle(),
      admin.from("connect_campaigns").select("id").eq("business_id",business).eq("id",campaign).is("cancelled_at",null).maybeSingle(),
      admin.from("connect_push_subscriptions").select("endpoint,p256dh,auth").eq("business_id",business).eq("user_id",user).maybeSingle(),
      admin.from("businesses").select("slug,name").eq("id",business).eq("is_active",true).maybeSingle(),
    ]);
    if (!consent.data?.opted_in || !record.data || !subscription.data || !store.data || !connectPushEndpoint(subscription.data.endpoint)) return;
    const result=await sendSingleWebPush(subscription.data,{
      // No personal or campaign text on lock screens. The storefront verifies subscription when opened.
      title:"Новое сообщение от магазина",body:"Откройте витрину, чтобы посмотреть уведомление.",
      url:storefrontPwaPaths(store.data.slug,business).startUrl+"&connect=1",tag:`connect-${campaign}`,
    },AbortSignal.timeout(5000),true);
    if (result.ok) await admin.from("connect_campaign_deliveries").update({push_sent_at:new Date().toISOString()})
      .eq("business_id",business).eq("campaign_id",campaign).eq("user_id",user).eq("push_claim",lease);
    if (result.status===404 || result.status===410) await admin.from("connect_push_subscriptions").delete()
      .eq("business_id",business).eq("user_id",user).eq("endpoint",subscription.data.endpoint);
  }));
}
