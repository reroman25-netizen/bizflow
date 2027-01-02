"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, ArrowRight, Bell, Bot, Check, CheckCheck, ChevronDown, ChevronRight, CircleHelp, Clock, Ellipsis, FileText, Home, Image, Megaphone, MessageCircle, Package, Paperclip, Search, Send, Settings, ShoppingBag, Store, Users, X } from "lucide-react";
import "@/components/business-ui/design-tokens.css";
import { getSupabaseClient } from "@/lib/supabaseClient";
import styles from "./preview.module.css";

type View = "dialogs" | "campaigns" | "audience" | "settings" | "buyer" | "operator";
type Message = { telegramDelivery?: string; read?: boolean; received?: boolean; file?: { id: string; filename: string }; id: number; text: string; mine?: boolean; time: string; attachment?: string; quote?: string };
const initial = [
  { id: "support", name: "Поддержка TIYIN", initials: "T", snippet: "Поможем с работой кабинета", time: "", tone: "dark", unread: 0 },
  { id: "aidana", name: "Айдана К.", initials: "АК", snippet: "Можно забрать заказ сегодня?", time: "12:42", tone: "blue", unread: 2 },
  { id: "arman", name: "Арман С.", initials: "АС", snippet: "Спасибо, всё получил!", time: "11:16", tone: "green", unread: 0 },
  { id: "dana", name: "Дана М.", initials: "ДМ", snippet: "Подскажите, а есть другой цвет?", time: "09:54", tone: "pink", unread: 1 },
  { id: "guest", name: "Гость витрины", initials: "Г", snippet: "Добрый день! Есть доставка?", time: "Вчера", tone: "gray", unread: 0 },
];
const seeded: Record<string, Message[]> = {
  support: [{ id: 1, text: "Здравствуйте! Напишите, чем можем помочь с вашим кабинетом.", time: "10:00" }],
  aidana: [
    { id: 2, text: "Здравствуйте! Чашка «Туман» ещё есть в наличии?", time: "12:36", attachment: "Чашка «Туман» · 6 900 ₸" },
    { id: 3, text: "Здравствуйте, Айдана! Да, чашка есть в наличии.", time: "12:39", mine: true },
    { id: 4, text: "Отлично, спасибо! Можно забрать заказ сегодня?", time: "12:42" },
  ],
};
const segments = ["Все подписчики", "Новые покупатели", "Постоянные покупатели", "Давно не покупавшие", "По товарам и категориям", "С накопленными бонусами"];
const filterHints = ["Отдельное согласие на рекламу", "Первый заказ за 30 дней", "Два заказа и более", "Последний заказ более 90 дней назад", "Товары и категории из заказов", "Положительный бонусный баланс"];
const tabs = [{ id: "dialogs", title: "Диалоги", icon: MessageCircle }, { id: "campaigns", title: "Рассылки", icon: Megaphone }, { id: "audience", title: "Аудитория", icon: Users }] as const;
const settings = ["TIYIN Connect", "Рассылки", "Уведомления", "Быстрые ответы", "TIYIN AI", "WhatsApp Business", "Instagram Direct"];
type CampaignReference = {id?:string;name?:string;image_url?:string;category?:string};
type Campaign = {
  id?:string; title:string; text:string; audience:string; status:string; stats:string;
  segment?:number; reference?:CampaignReference; plannedAt?:string; revision?:string;
};
const initialCampaigns: Campaign[] = [
  { title: "Новая коллекция «Туман»", text: "Новые чашки уже на витрине.", audience: segments[0], status: "Отправлена", stats: "96 отправлено · 90 доставлено · 61 прочтение · 14 переходов" },
  { title: "Весенние подарки", text: "Подборка для постоянных покупателей.", audience: segments[2], status: "Черновик", stats: "" },
];

export interface LiveConnect {
  mode: "business" | "buyer" | "operator";
  businessId: string;
  slug?: string;
  accessToken?: string;
  product?: { id:string; name:string };
  onAI?: () => void;
  onNotifications?: () => void;
}

export default function ConnectWorkspace({ live, embedded = false, inboxThread }: { live?: LiveConnect; embedded?: boolean; inboxThread?: string }) {
  const [view, setView] = useState<View>(live?.mode === "buyer" ? "buyer" : live?.mode === "operator" ? "operator" : "dialogs");
  const [active, setActive] = useState(inboxThread || (live ? "" : "aidana"));
  const [threads, setThreads] = useState<typeof initial>(live ? [] : initial);
  const [messages, setMessages] = useState<Record<string,Message[]>>(live ? {} : seeded);
  const [mobileThread, setMobileThread] = useState(Boolean(inboxThread));
  const [search, setSearch] = useState("");
  const [searchThreads,setSearchThreads] = useState<typeof initial>();
  const [inboxFilter, setInboxFilter] = useState("Все");
  const [pinned, setPinned] = useState<string[]>([]);
  const [archived, setArchived] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const [text, setText] = useState("");
  const [quote, setQuote] = useState("");
  const [attachment, setAttachment] = useState("");
  const [recording,setRecording] = useState(false);
  const recorder=useRef<MediaRecorder | undefined>(undefined);
  const recordingTimer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(()=>()=>{clearTimeout(recordingTimer.current);const current=recorder.current;
    if(current){current.onstop=null;if(current.state!=="inactive")current.stop();current.stream.getTracks().forEach(track=>track.stop());}
  },[]);
  const [attachmentMenu, setAttachmentMenu] = useState(false);
  const [toast, setToast] = useState("");
  const [campaigns, setCampaigns] = useState<typeof initialCampaigns>(live ? [] : initialCampaigns);
  const [composer, setComposer] = useState(false);
  const [campaignPreview, setCampaignPreview] = useState(false);
  const [campaignTitle, setCampaignTitle] = useState("");
  const [campaignText, setCampaignText] = useState("");
  const [campaignMedia, setCampaignMedia] = useState("");
  const [when, setWhen] = useState("");
  const [segment, setSegment] = useState(0);
  const [setting, setSetting] = useState(settings[0]);
  const [push, setPush] = useState(true);
  const [subscribed, setSubscribed] = useState(true);
  const [consentBusy,setConsentBusy] = useState(false);
  const consentVersion=useRef(0);
  const [passport, setPassport] = useState(false);
  const [passportDetails,setPassportDetails]=useState<{city?:string;category?:string}>({});
  const [businessName,setBusinessName] = useState(live ? "" : "Tamyr Studio");
  const [cards,setCards] = useState<{id:string;kind:string;name:string}[]>([]);
  const [reference,setReference] = useState<{id:string;kind:string}>();
  const [selectedFile,setSelectedFile] = useState<File>();
  const [catalog,setCatalog] = useState<{id:string;name:string}[]>([]);
  const [categories,setCategories] = useState<string[]>([]);
  const [campaignImage,setCampaignImage] = useState<File>();
  const [savedCampaignImage,setSavedCampaignImage] = useState("");
  const [editingDraft,setEditingDraft] = useState<Campaign>();
  const uploadedCampaign=useRef<{file:File;url:string} | undefined>(undefined);
  const [campaignProduct,setCampaignProduct] = useState("");
  const [stats,setStats] = useState<Record<string,number>>({});
  const [quickReplies,setQuickReplies] = useState<{id:string;body:string}[]>([]);
  const [quickDraft,setQuickDraft] = useState("");
  const [busy,setBusy] = useState(false);
  const [typing,setTyping] = useState(false);
  const [registered,setRegistered] = useState(false);
  const [notices,setNotices] = useState<{campaign_id:string;read_at?:string;connect_campaigns:{title:string;body:string;reference?:{id?:string;name:string;category?:string;image_url?:string;kind?:string}}}[]>([]);
  const [hasMore,setHasMore] = useState(false);
  const [earlier,setEarlier] = useState<Message[]>([]);
  const lastTyping = useRef(0);
  const mounted=useRef(false);
  const microphonePending=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const openingThread=useRef<Promise<{id:string}> | undefined>(undefined);
  const draftOperation = useRef("");
  const draftFile = useRef<{ file: File; id: string } | undefined>(undefined);
  const campaignOperation = useRef<{key:string;id:string} | undefined>(undefined);
  const [replyId,setReplyId] = useState<number>();
  const sequence = useRef(5);
  const selected = threads.find(item => item.id === active) ?? searchThreads?.find(item=>item.id===active) ?? threads[0] ?? {id:"",name:"Диалог не выбран",initials:"·",snippet:"",time:"",tone:"gray",unread:0};
  const key = live ? active : view === "buyer" ? "aidana" : view === "operator" ? "support" : selected.id;
  const history = live ? [...earlier,...(messages[key] ?? [])] : messages[key] ?? [{ id: 0, text: selected.snippet, time: selected.time }];
  const unread = threads.reduce((sum, thread) => sum + thread.unread, 0);
  const isConnect = view === "dialogs" || view === "campaigns" || view === "audience";

  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(timeout);
  }, [toast]);

  const liveMode = live?.mode;
  const liveId = live?.businessId;
  const liveSlug = live?.slug;
  const token = live?.accessToken;
  const productId = live?.product?.id;

  async function api(path: string, options: { query?:Record<string,string>; body?:Record<string,unknown>; file?:File } = {}) {
    const scope = {mode:liveMode ?? "", businessId:liveId ?? "",slug:liveSlug ?? ""};
    const params = new URLSearchParams({...scope,...options.query});
    const headers: Record<string,string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body) headers["Content-Type"] = "application/json";
    if (options.file) headers["Content-Type"] = "application/octet-stream";
    const response = await fetch(`/api/connect${path}?${params}`,{
      method: options.body || options.file ? "POST" : "GET", headers, cache:"no-store",
      body:options.file ?? (options.body ? JSON.stringify({...scope,...options.body}) : undefined),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Операция недоступна.");
    return result;
  }

  function report(error:unknown) {
    setToast(error instanceof Error ? error.message : "Операция недоступна.");
  }

  function mapMessages(data: {messages: {id:number;sender:string;body:string;created_at:string;reply_to:number;
    reference?:{title:string;amount:number};attachment?:{id:string;filename:string};telegramDelivery?:string}[];peerRead:number;peerReceived:number}) {
    return data.messages.map(row => ({
      id:row.id,text:row.body,telegramDelivery:row.telegramDelivery,mine:row.sender===(liveMode==="buyer"?"customer":liveMode),
      time:new Date(row.created_at).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}),
      attachment:row.reference ? `${row.reference.title}${row.reference.amount!=null ? " · "+new Intl.NumberFormat("ru-RU").format(row.reference.amount)+" ₸":""}` : undefined, file:row.attachment, read:data.peerRead>=row.id,received:data.peerReceived>=row.id,
      quote:row.reply_to ? data.messages.find(message=>message.id===row.reply_to)?.body ?? "Ответ на сообщение" : undefined,
    }));
  }

  useEffect(() => {
    if (!liveMode || !liveId) return;
    let disposed = false;
    let loading = false;
    let initialized = false;
    let reported = false;
    async function refresh() {
      if (loading || disposed || document.visibilityState === "hidden") return;
      loading = true;
      try {
        if (!initialized && liveMode !== "business" && !active) {
          initialized = true;
          openingThread.current ??= api("",{body:{action:"open"}}).catch(error=>{openingThread.current=undefined;throw error;});
          const opened = await openingThread.current;
          if (!disposed) setActive(opened.id);
        }
        if (view === "campaigns" || view === "audience" || view === "buyer") {
          const requestedConsentVersion=consentVersion.current;
          const campaignData = await api("/campaigns");
          if (disposed) return;
          if (liveMode==="buyer") {
            if (requestedConsentVersion===consentVersion.current) {
              setSubscribed(Boolean(campaignData.subscribed));
              setNotices(campaignData.campaigns ?? []);
            }
          } else {
            setCatalog(campaignData.products ?? []);
            setCategories(campaignData.categories ?? []);
            setStats(campaignData.segments ?? {});
            setCampaigns((campaignData.campaigns ?? []).map((item:{id:string;title:string;body:string;segment:number;reference?:CampaignReference;planned_at?:string;edit_operation?:string;available_at:string|null;cancelled_at:string|null;counts:number[]}) => ({
              id:item.id,title:item.title,text:item.body,audience:segments[item.segment],
              segment:item.segment,reference:item.reference,plannedAt:item.planned_at,revision:item.edit_operation,
              status:item.cancelled_at?"Отменена":!item.available_at?"Черновик":Date.parse(item.available_at)>Date.now()?"Запланирована":"Опубликована",
              stats:item.counts.length ? `Аудитория: ${item.counts[0]} · Доставлено: ${item.counts[1]} · Прочитано: ${item.counts[2]} · Переходы: ${item.counts[3]}` : "",
            })));
          }
        }
        const snapshot = await api("");
        if (disposed) return;
        setBusinessName(snapshot.business.name);
        setRegistered(snapshot.registered);
        setQuickReplies(snapshot.quickReplies ?? []);
        setThreads(snapshot.threads.map((thread:{ id:string; scope:string; name:string; snippet:string; unread:number;updatedAt:string }) => ({
          id:thread.id,name:thread.name,snippet:thread.snippet,unread:thread.unread,
          initials:thread.scope==="support"?"T":thread.name.slice(0,2),tone:thread.scope==="support"?"dark":"blue",
          time:new Date(thread.updatedAt).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}),
        })));
        setPinned(snapshot.threads.filter((row:{pinned:boolean})=>row.pinned).map((row:{id:string})=>row.id));
        setArchived(snapshot.threads.filter((row:{archived:boolean})=>row.archived).map((row:{id:string})=>row.id));
        if (!active && liveMode==="business") setActive(snapshot.threads[0]?.id ?? "");
        if (active && (view==="dialogs" || view==="buyer" || view==="operator")) {
          const data = await api("",{query:{thread:active}});
          if (disposed) return;
          setMessages(current=>({...current,[active]:mapMessages(data)}));
          setTyping(data.typing);
          setHasMore(data.hasMore);
          const through = data.messages.at(-1)?.id;
          if (through && snapshot.threads.some((row:{id:string;unread:number})=>row.id===active && row.unread)) {
            const visibleChat=innerWidth>800 || mobileThread || liveMode!=="business";
            await api("",{body:{action:"state",thread:active,[visibleChat?"readThrough":"receivedThrough"]:through}});
          }
        }
      } catch (error) { if (!disposed && !reported) { reported=true; report(error); } }
      finally { loading=false; }
    }
    void refresh();
    const timer = setInterval(refresh,3500);
    const realtime = token && !token.startsWith("fixture-") && active && liveMode !== "operator" ? getSupabaseClient() : null;
    const channel = realtime?.channel(`connect:${liveId}:${active}`,{config:{private:true}})
      .on("broadcast",{event:"changed"},()=>void refresh());
    if (channel && realtime) void realtime.realtime.setAuth(token).then(()=>{if(!disposed)channel.subscribe();}).catch(()=>{});
    return () => { disposed=true; clearInterval(timer); if(channel && realtime)void realtime.removeChannel(channel); };
  // Scope and visible thread control polling. Do not restart on draft edits.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[liveMode,liveId,liveSlug,token,view,active,mobileThread]);

  useEffect(()=>{
    if(liveMode!=="business" || view!=="dialogs" || !search.trim()){setSearchThreads(undefined);return;}
    let disposed=false;
    const timer=setTimeout(async()=>{
      try {
        const result=await api("",{body:{action:"search",term:search}});
        if(!disposed)setSearchThreads(result.threads.map((thread:{id:string;name:string;scope:string;snippet:string;unread:number;updatedAt:string})=>({
          id:thread.id,name:thread.name,snippet:thread.snippet,unread:thread.unread,
          initials:thread.scope==="support"?"T":thread.name.slice(0,2),tone:thread.scope==="support"?"dark":"blue",
          time:new Date(thread.updatedAt).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"}),
        })));
      }catch(error){if(!disposed)report(error);}
    },310);
    return()=>{disposed=true;clearTimeout(timer);};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[liveMode,liveId,token,search,view]);

  function navigate(next: View) {
    setView(next);
    setMobileThread(false);
    setMenu(false);
    setQuote("");
    setAttachment("");
    setText("");
  }

  function openThread(id: string) {
    if (busy || recording) return;
    setActive(id);
    setEarlier([]);
    setReplyId(undefined);
    setSelectedFile(undefined);
    setReference(undefined);
    setCards([]);
    draftFile.current=undefined;
    draftOperation.current="";
    setThreads(items => items.map(item => item.id === id ? { ...item, unread: 0 } : item));
    setMobileThread(true);
    setQuote("");
    setAttachment("");
    setText("");
    setMenu(false);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() && !attachment && !selectedFile) return;
    if (live) {
      if (!active || busy) return;
      setBusy(true);
      try {
        if (selectedFile && draftFile.current?.file !== selectedFile) {
          const uploaded = await api("",{query:{thread:active,name:selectedFile.name,media:selectedFile.type},file:selectedFile});
          draftFile.current={file:selectedFile,id:uploaded.attachment.id};
        }
        draftOperation.current ||= crypto.randomUUID();
        await api("",{body:{action:"send",thread:active,body:text,operationId:draftOperation.current,replyTo:replyId,
          reference:reference ?? (attachment && productId ? {kind:"product",id:productId} : undefined),attachment:draftFile.current?.id}});
        setText("");setQuote("");setReplyId(undefined);setAttachment("");setSelectedFile(undefined);setReference(undefined);
        draftFile.current=undefined;draftOperation.current="";
        const data=await api("",{query:{thread:active}});
        setMessages(current=>({...current,[active]:mapMessages(data)}));
      } catch(error) {report(error);}
      finally {setBusy(false);}
      return;
    }
    const message = { id: sequence.current++, text: text.trim(), time: "Сейчас", mine: view === "dialogs", attachment, quote };
    setMessages(current => ({ ...current, [key]: [...history, message] }));
    setThreads(current => current.map(item => item.id === key ? { ...item, snippet: message.text || message.attachment, time: "Сейчас", unread: view === "buyer" || view === "operator" ? item.unread + 1 : 0 } : item));
    setText("");
    setQuote("");
    setAttachment("");
  }

  function startCampaign(item?:Campaign) {
    setEditingDraft(item);
    setCampaignTitle(item?.title ?? "");
    setCampaignText(item?.text ?? "");
    setSegment(item?.segment ?? (item ? Math.max(0,segments.indexOf(item.audience)) : segment));
    const ref=item?.reference;
    setCampaignProduct(ref?.id ?? (ref?.category ? "category:"+ref.category : ""));
    setCampaignMedia("");
    setCampaignImage(undefined);
    setSavedCampaignImage(ref?.image_url ?? "");
    uploadedCampaign.current=undefined;
    campaignOperation.current=undefined;
    const date=item?.plannedAt ? new Date(item.plannedAt) : null;
    setWhen(date ? new Date(date.valueOf()-date.getTimezoneOffset()*60000).toISOString().slice(0,16) : "");
    setCampaignPreview(false);
    setComposer(true);
  }

  async function togglePassport() {
    if (passport) {
      setPassport(false);
      setPassportDetails({});
      return;
    }
    try {
      const result=await api("",{query:{passport:"true"}});
      setPassportDetails(result.passport);
      setPassport(true);
    } catch(error) { report(error); }
  }

  async function addCampaign(status: string) {
    if (!campaignTitle.trim() || !campaignText.trim()) return;
    if (live) {
      if (busy) return;
      setBusy(true);
      try {
        if(campaignImage && uploadedCampaign.current?.file!==campaignImage){
          const { uploadSlideMedia }=await import("@/lib/uploadSlideMedia");
          const image=await uploadSlideMedia({businessId:live.businessId,file:campaignImage});
          if(image.error||!image.url||image.mediaType!=="image")throw Error(image.error||"Выберите фотографию.");
          uploadedCampaign.current={file:campaignImage,url:image.url};
        }
        const fields={action:"create",title:campaignTitle,body:campaignText,segment,
          draftId:editingDraft?.id,revision:editingDraft?.revision,
          product:campaignProduct.startsWith("category:") ? undefined : campaignProduct||undefined,
          category:campaignProduct.startsWith("category:") ? campaignProduct.slice(9) : undefined,
          imageUrl:campaignImage ? uploadedCampaign.current?.url : savedCampaignImage || undefined,
          draft:status==="Черновик",availableAt:when ? new Date(when).toISOString():undefined};
        const key=JSON.stringify(fields);
        if(campaignOperation.current?.key!==key)campaignOperation.current={key,id:crypto.randomUUID()};
        await api("/campaigns",{body:{...fields,operationId:campaignOperation.current.id}});
        campaignOperation.current=undefined;
        setToast("Рассылка сохранена");
        setComposer(false);
        setCampaignPreview(false);
        setCampaignTitle("");setCampaignText("");setWhen("");setCampaignImage(undefined);uploadedCampaign.current=undefined;
      } catch(error){report(error);}
      finally{setBusy(false);}
      return;
    }
    setCampaigns(items => [{ title: campaignTitle, text: campaignText, audience: segments[segment], status, stats: when && status === "Запланирована" ? when.replace("T", " · ") : "" }, ...items.filter(item=>item!==editingDraft)]);
    setToast(status === "Черновик" ? "Черновик сохранён" : "Действие записано в демо; рассылка не отправлена");
    setComposer(false);
    setCampaignPreview(false);
    setCampaignTitle("");
    setCampaignText("");
    setCampaignMedia("");
    setWhen("");
  }

  async function recordVoice() {
    if(recorder.current?.state==="recording"){recorder.current.stop();return;}
    if(!navigator.mediaDevices?.getUserMedia || !("MediaRecorder" in window)){
      setToast("Запись недоступна. Прикрепите готовый аудиофайл.");
      return;
    }
    if(microphonePending.current)return;
    microphonePending.current=true;
    let stream:MediaStream|undefined;
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!mounted.current){stream.getTracks().forEach(track=>track.stop());return;}
      const type=["audio/webm","audio/ogg","audio/mp4"].find(item=>MediaRecorder.isTypeSupported(item));
      const current=new MediaRecorder(stream,type ? {mimeType:type} : undefined);
      const parts:Blob[]=[];
      recorder.current=current;
      current.ondataavailable=event=>parts.push(event.data);
      current.onstop=()=>{
        clearTimeout(recordingTimer.current);
        current.stream.getTracks().forEach(track=>track.stop());
        recorder.current=undefined;
        setRecording(false);
        const mime=current.mimeType.split(";")[0];
        const extension=mime==="audio/ogg"?"ogg":mime==="audio/mp4"?"m4a":"webm";
        const file=new File(parts,"Голосовое."+extension,{type:mime});
        if(file.size){setSelectedFile(file);setAttachmentMenu(false);}
      };
      current.start();
      setRecording(true);
      recordingTimer.current=setTimeout(()=>{if(current.state==="recording")current.stop();},45000);
    } catch(error) {
      stream?.getTracks().forEach(track=>track.stop());
      report(error);
    } finally {microphonePending.current=false;}
  }

  async function enableBuyerPush() {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw Error("Устройство не поддерживает Web Push.");
      if (await Notification.requestPermission() !== "granted") throw Error("Уведомления не разрешены.");
      const registration=await navigator.serviceWorker.getRegistration(location.href);
      if (!registration?.active || !registration.active.scriptURL.endsWith("/storefront-sw.js")) {
        throw Error("Откройте установленную витрину для подключения Push.");
      }
      const {publicKey}=await api("/campaigns",{query:{push:"key"}});
      const decoded=atob(publicKey.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(publicKey.length/4)*4,"="));
      const applicationServerKey=Uint8Array.from(decoded,character=>character.charCodeAt(0));
      const subscription=await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
      await api("/campaigns",{body:{action:"push",subscription:subscription.toJSON()}});
      setToast("Web Push подключён");
    }catch(error){report(error);}
  }

  async function changeThread(patch: { pinned?:boolean; archived?:boolean }) {
    if (!live) return;
    try { await api("",{body:{action:"state",thread:active,...patch}});setMenu(false); }
    catch(error){report(error);}
  }

  const isSupport = live?.mode === "operator" || selected.tone === "dark" || key === "support";
  const chat = <section className={styles.chat} aria-label="Переписка">
    <header className={styles.chatHeader}>
      {view === "dialogs" && !inboxThread && <button className={styles.back} type="button" aria-label="К списку диалогов" onClick={() => setMobileThread(false)}><ArrowLeft size={19} /></button>}
      <span className={styles.avatar} data-tone={isSupport ? "dark" : "blue"}>{view === "buyer" ? "T" : view === "operator" ? "T" : selected.initials}</span>
      <div className="tb-grow"><strong>{view === "buyer" || view === "operator" ? businessName : selected.name}</strong><span className={styles.caption}>{isSupport ? "Официальный канал поддержки" : "Витрина · ручное общение"}</span></div>
      {view === "dialogs" && !isSupport && <button className={styles.icon} aria-label="Действия с диалогом" aria-expanded={menu} onClick={() => setMenu(!menu)}><Ellipsis size={20} /></button>}
      {menu && <div className={styles.popup}>
        <button onClick={() => { if(live){void changeThread({pinned:!pinned.includes(key)});return;} setPinned(items => items.includes(key) ? items.filter(id => id !== key) : [...items, key]); setMenu(false); }}>{pinned.includes(key) ? "Открепить" : "Закрепить"}</button>
        <button onClick={() => { if(live){void changeThread({archived:!archived.includes(key)});return;} setArchived(items => items.includes(key) ? items.filter(id => id !== key) : [...items, key]); setMenu(false); }}>{archived.includes(key) ? "Из архива" : "В архив"}</button>
      </div>}
    </header>
    <div className={styles.history} aria-live="polite">
      <div className={styles.date}>Сегодня</div>
      {live && hasMore && <button type="button" className={styles.link} onClick={async()=>{
        try{
          const data=await api("",{query:{thread:active,before:String(history[0]?.id ?? "")}});
          setEarlier(items=>[...mapMessages(data),...items]);setHasMore(data.hasMore);
        }catch(error){report(error)}
      }}>Предыдущие сообщения</button>}
      {history.map(message => {
        const mine = live ? message.mine : view === "dialogs" ? message.mine : !message.mine;
        return <div key={message.id} className={styles.messageLine} data-mine={mine}>
          <div className={styles.bubble}>
            {message.quote && <blockquote>{message.quote}</blockquote>}
            {message.attachment && <span className={styles.attachment}><Package size={17} />{message.attachment}</span>}
            {message.file && <button className={styles.link} onClick={async()=>{
              try{const data=await api("",{query:{thread:active,attachment:message.file!.id}});window.open(data.url,"_blank","noopener,noreferrer");}
              catch(error){report(error);}
            }}>{message.file.filename}</button>}
            {message.text}
            <small>{message.time}{mine && (message.telegramDelivery ?
              <span>{({queued:"В очереди",sending:"Отправляется",sent:"Отправлено в Telegram",failed:"Ошибка отправки",
                uncertain:"Доставка не подтверждена",skipped:"Отменено"} as Record<string,string>)[message.telegramDelivery]}</span>
              : live && !message.received ? <Check size={14} aria-label="Отправлено" /> :
                <CheckCheck size={14} aria-label={live && !message.read ? "Доставлено" : "Прочитано"} />)}</small>
            {mine && message.telegramDelivery === "failed" && <button type="button" className={styles.link}
              onClick={async () => {
                try { await api("", { body: { action:"retryTelegram",thread:active,messageId:message.id } });
                  setToast("Сообщение поставлено в очередь."); }
                catch (error) { report(error); }
              }}>Повторить отправку</button>}
          </div>
          <button className={styles.reply} onClick={() => {setQuote(message.text || message.attachment || message.file?.filename || "Вложение");setReplyId(message.id);}} aria-label={"Ответить на сообщение " + message.id}>↩</button>
        </div>;
      })}
    </div>
    {live && typing && <span className="tb-muted">Собеседник печатает…</span>}
    <form className={styles.messageForm} onSubmit={send}>
      {(quote || attachment || selectedFile) && <div className={styles.draftAttach}><span>{quote || attachment || selectedFile?.name}</span><button type="button" aria-label="Убрать из сообщения" onClick={() => { setQuote(""); setReplyId(undefined); setAttachment(""); setSelectedFile(undefined); setReference(undefined); }}><X size={16} /></button></div>}
      {attachmentMenu && <div className={styles.attachPanel}>
        {live && <><label>Файл <input type="file" accept="image/*,video/*,audio/*,application/pdf" disabled={recording} onChange={event=>{setSelectedFile(event.target.files?.[0]);setAttachmentMenu(false);}} /></label>
          <button type="button" onClick={()=>void recordVoice()}>{recording?"Остановить запись":"Записать голосовое"}</button>
          {liveMode==="business" && selected.tone!=="dark" && <button type="button" onClick={async()=>{
            try{const data=await api("",{query:{thread:active,cards:"true"}});setCards(data.cards);}catch(error){report(error);}
          }}>Карточки товаров и заказов</button>}
          {cards.map(card=><button type="button" key={card.id} onClick={()=>{setReference({kind:card.kind,id:card.id});setAttachment(card.name);setAttachmentMenu(false);}}>{card.name}</button>)}
          {quickReplies.map(reply=><button type="button" key={reply.id} onClick={()=>{setText(reply.body);setAttachmentMenu(false);}}>{reply.body}</button>)}</>}
        {!live && ["Фото · образец", "Видео · образец", "Документ · пример.pdf", "Голосовое · 0:12", "Чашка «Туман» · 6 900 ₸", "Заказ №1048", "Счёт №218", "Ответ: заказ готов к выдаче"].map(option => <button type="button" key={option} onClick={() => { if (option.startsWith("Ответ:")) setText(option.slice(7)); else setAttachment(option); setAttachmentMenu(false); }}>{option}</button>)}
      </div>}
      <div className={styles.write}>
        <button type="button" className={styles.icon} aria-label="Вложения и быстрые ответы" onClick={() => setAttachmentMenu(!attachmentMenu)}><Paperclip size={20} /></button>
        <input aria-label="Сообщение" placeholder="Напишите сообщение…" value={text} onChange={event => {
          setText(event.target.value);
          if(live && active && Date.now()-lastTyping.current>3000){lastTyping.current=Date.now();void api("",{body:{action:"state",thread:active,typing:true}}).catch(()=>{});}
        }} />
        <button type="submit" className={styles.send} aria-label="Отправить сообщение" disabled={busy || recording || (Boolean(live) && !active) || (!text.trim() && !attachment && !selectedFile)}><Send size={18} /></button>
      </div>
    </form>
  </section>;

  if (inboxThread) return <div className={"inbox-thread " + styles.root} data-embedded="true">
    <div className={styles.inbox} data-mobile-thread="true">{chat}</div>
    {toast && <p role="status">{toast}</p>}
  </div>;

  return <div className={"tiyin-business " + styles.root} data-embedded={Boolean(live || embedded)}>
    {!live && !embedded && <aside className={styles.sidebar}>
      <div className={styles.brand}><span>T</span><strong>TIYIN OS</strong></div>
      <div className={styles.store}><span className="tb-icon"><Store size={18} /></span><div><strong>{businessName}</strong><span className={styles.caption}>Бизнес-кабинет</span></div></div>
      <nav aria-label="Кабинет" className={styles.rail}>
        <span><Home size={19} />Главная</span><span><ShoppingBag size={19} />Заказы</span>
        <button aria-current={isConnect ? "page" : undefined} onClick={() => navigate("dialogs")}><MessageCircle size={19} />Связь{unread > 0 && <b>{unread}</b>}</button>
        <span><Package size={19} />Каталог</span>
        <button aria-current={view === "settings" ? "page" : undefined} onClick={() => navigate("settings")}><Settings size={19} />Настройки</button>
      </nav>
      <div className={styles.roles}><span className="tb-muted">Режим просмотра</span><button onClick={() => navigate("buyer")}>Витрина покупателя <ArrowRight size={15} /></button><button onClick={() => navigate("operator")}>Оператор TIYIN <ArrowRight size={15} /></button></div>
    </aside>}
    <main className={styles.main}>
      <header className={styles.top}>
        <div><span className="tb-muted">{businessName} <ChevronRight size={12} /> {isConnect ? (embedded || live?.mode === "business" ? "Входящие" : "Связь") : "Предпросмотр"}</span><h1 className="tb-title">{isConnect ? "TIYIN Connect" : view === "buyer" ? "Связь с магазином" : view === "operator" ? "Поддержка TIYIN" : "Коммуникации"}</h1></div>
        {!live && !embedded && <label className={styles.roleSelect}><span className="sr-only">Режим просмотра</span><select value={view === "buyer" || view === "operator" ? view : "business"} onChange={event => navigate(event.target.value === "business" ? "dialogs" : event.target.value as View)}><option value="business">Бизнес</option><option value="buyer">Покупатель</option><option value="operator">Оператор</option></select><ChevronDown size={14} /></label>}
      </header>
      {isConnect && <nav className={styles.tabs} aria-label="Разделы Connect">{tabs.map(({ id, title, icon: Icon }) => <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => navigate(id)}><Icon size={18} />{title}</button>)}</nav>}
      {view === "dialogs" && <div className={styles.inbox} data-mobile-thread={mobileThread}>
        <div className={styles.threadList}>
          <div className={styles.listTop}><h2>Входящие</h2>{live && <button type="button" className={styles.link} onClick={async()=>{
            try{const result=await api("",{body:{action:"open"}});openThread(result.id);}catch(error){report(error);}
          }}>Поддержка TIYIN</button>}<label className={styles.search}><Search size={17} /><input aria-label="Поиск диалогов" placeholder="Найти диалог" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <div className={styles.filters}>{["Все", "Непрочитанные", "Архив"].map(filter => <button key={filter} aria-pressed={inboxFilter === filter} onClick={() => setInboxFilter(filter)}>{filter}</button>)}</div></div>
          {[...(searchThreads ?? threads)].sort((a, b) => Number(b.tone === "dark") - Number(a.tone === "dark") || Number(pinned.includes(b.id)) - Number(pinned.includes(a.id))).filter(item => (inboxFilter === "Архив" ? archived.includes(item.id) : !archived.includes(item.id)) && (inboxFilter !== "Непрочитанные" || item.unread > 0) && (live || (item.name + " " + item.snippet + " " + (messages[item.id] ?? []).map(message => message.text).join(" ")).toLowerCase().includes(search.toLowerCase()))).map(item => <button key={item.id} className={styles.thread} aria-pressed={item.id === selected.id} onClick={() => openThread(item.id)}><span className={styles.avatar} data-tone={item.tone}>{item.initials}</span><span className={styles.threadText}><strong>{item.name}</strong><small>{item.snippet}</small></span><span className={styles.threadMeta}>{item.time}{item.tone === "dark" ? <CircleHelp size={16} /> : item.unread > 0 && <b>{item.unread}</b>}</span></button>)}
        </div>{chat}
      </div>}
      {view === "campaigns" && <section className={styles.panel}>
        <div className={styles.sectionHeader}><div><h2>Рассылки</h2><p>Внутри витрины и через Web Push по согласию.</p></div><button className="tb-primary" disabled={busy} onClick={() => { if(composer)setComposer(false);else startCampaign(); }}>{composer ? "Закрыть" : "Создать рассылку"}</button></div>
        {composer && <form className={styles.campaignForm} onSubmit={event => { event.preventDefault(); setCampaignPreview(true); }}>
          {!campaignPreview ? <><label>Заголовок<input required value={campaignTitle} onChange={event => setCampaignTitle(event.target.value)} /></label><label>Текст<textarea required value={campaignText} onChange={event => setCampaignText(event.target.value)} /></label><label>Аудитория<select value={segment} onChange={event => setSegment(Number(event.target.value))}>{segments.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label>{live ? <label>Товар или категория<select value={campaignProduct} required={segment===4} onChange={event=>setCampaignProduct(event.target.value)}><option value="">Без вложения</option>{categories.map(name=><option value={"category:"+name} key={name}>Категория · {name}</option>)}{catalog.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label> : <label>Вложение<select value={campaignMedia} onChange={event => setCampaignMedia(event.target.value)}><option value="">Без вложения</option><option>Фото коллекции</option><option>Товар «Чашка Туман»</option><option>Категория «Керамика»</option><option>Акция выходного дня</option></select></label>}{live && <label>Фото рассылки<input type="file" accept="image/*" onChange={event=>setCampaignImage(event.target.files?.[0])} /></label>}{live && savedCampaignImage && !campaignImage && <div className={styles.actions}><span>Фото сохранено</span><button type="button" onClick={()=>setSavedCampaignImage("")}>Убрать фото</button></div>}<label>Время отправки<input type="datetime-local" value={when} onChange={event => setWhen(event.target.value)} /></label><button className="tb-primary" type="submit">Предпросмотр</button></> : <><div className={styles.draftCard}><strong>{campaignTitle}</strong><p>{campaignText}</p>{campaignImage && <p>{campaignImage.name}</p>}{!campaignImage && savedCampaignImage && <p>Сохранённое фото</p>}{campaignMedia && <p><Image size={16} /> {campaignMedia}</p>}<small>{segments[segment]}{when && " · " + when.replace("T", " ")}</small></div><div className={styles.actions}><button type="button" disabled={busy} onClick={() => setCampaignPreview(false)}>Редактировать</button><button type="button" disabled={busy} onClick={() => addCampaign("Черновик")}>Сохранить черновик</button><button className="tb-primary" type="button" disabled={busy} onClick={() => addCampaign(when ? "Запланирована" : "В очереди")}>{when ? "Запланировать" : live ? "Опубликовать" : "Отправить в демо"}</button></div></>}
        </form>}
        {campaigns.map((item, index) => <article className={styles.dataRow} key={item.id ?? item.title + item.status + index}><span className="tb-icon"><Megaphone size={18} /></span><div className="tb-grow"><strong>{item.title}</strong><p>{item.audience}{item.stats && " · " + item.stats}</p></div><span className={styles.pill}>{item.status}</span>
          {item.status==="Черновик" && <button type="button" className={styles.link} disabled={busy} onClick={()=>startCampaign(item)}>Редактировать</button>}
          {live && item.id && item.status==="Запланирована" && <button className={styles.link} onClick={async()=>{
            try{await api("/campaigns",{body:{action:"cancel",id:item.id}});setToast("Рассылка отменена");}catch(error){report(error);}
          }}>Отменить</button>}
        </article>)}
      </section>}
      {view === "audience" && <section className={styles.panel}><div className={styles.sectionHeader}><div><h2>Аудитория</h2><p>Сегменты из клиентской базы.</p></div><span className={styles.pill}>{live ? stats[0] ?? 0 : 128} подписчиков</span></div>
        {segments.map((name, index) => <button className={styles.dataRow} key={name} aria-pressed={segment === index} onClick={() => setSegment(index)}><span className="tb-icon"><Users size={19} /></span><span className="tb-grow"><strong>{name}</strong><span className={styles.caption}>{filterHints[index]}</span></span><span>{live ? stats[index] ?? (index === 4 ? "По товару" : 0) : [128, 24, 46, 18, 34, 29][index]}</span>{segment === index ? <Check size={17} /> : <ChevronRight size={17} />}</button>)}
        <div className={styles.actions}><span className="tb-muted">{live ? "Аудитория с действующим согласием" : "154 зарегистрированы · 128 дали согласие · 96 доступны через Push"}</span><button className="tb-primary" onClick={() => { navigate("campaigns"); startCampaign(); }}>Создать рассылку</button></div>
      </section>}
      {view === "settings" && <section className={styles.panel}><div className={styles.sectionHeader}><div><h2>Настройки связи</h2><p>Каналы, уведомления и быстрые ответы.</p></div></div>
        {settings.map((name, index) => <button key={name} className={styles.dataRow} aria-pressed={setting === name} onClick={() => setSetting(name)}><span className="tb-icon">{index === 2 ? <Bell size={18} /> : index === 4 ? <Bot size={18} /> : <MessageCircle size={18} />}</span><span className="tb-grow"><strong>{name}</strong></span><span className="tb-muted">{index >= 5 ? "Планируется" : ""}</span><ChevronRight size={16} /></button>)}
        <div className={styles.settingDetail}><strong>{setting}</strong>
        {live && setting==="Уведомления" && live.onNotifications && <button className="tb-primary" onClick={live.onNotifications}>Уведомления кабинета</button>}
        {live && setting==="TIYIN AI" && live.onAI && <button className="tb-primary" onClick={live.onAI}>Открыть TIYIN AI</button>}
        {live && setting==="Быстрые ответы" && <form className={styles.write} onSubmit={async event=>{
          event.preventDefault();try{await api("",{body:{action:"quickReply",body:quickDraft}});setQuickDraft("");}catch(error){report(error);}
        }}><input required maxLength={500} value={quickDraft} aria-label="Новый ответ" onChange={event=>setQuickDraft(event.target.value)} /><button className="tb-primary">Добавить</button></form>}
        {live && setting==="Быстрые ответы" && quickReplies.map(reply=><p key={reply.id}>{reply.body}</p>)}
        {setting === "TIYIN AI" && <div className={styles.filters}><span className={styles.pill}>Ручное управление</span><span className={styles.pill}>AI-помощник · планируется</span><span className={styles.pill}>AI-автопилот · планируется</span></div>}{setting === "Уведомления" && !live ? <label><input type="checkbox" checked={push} onChange={event => setPush(event.target.checked)} /> Получать уведомления о новых сообщениях</label> : <p>{setting === "TIYIN AI" ? "Дополнительный сервис. Текущие функции и тарифы остаются в существующем модуле." : setting === "Быстрые ответы" ? "«Заказ готов к выдаче» доступен в редакторе сообщения." : setting === "Рассылки" ? "Только покупателям, согласившимся на рекламу. Отписка доступна на витрине." : setting === "TIYIN Connect" ? "Ручное общение с покупателями и отдельный официальный канал поддержки." : setting==="Уведомления" ? "Для входящих сообщений используются текущие устройства кабинета." : "Внешний канал ещё не подключается."}</p>}</div>
      </section>}
      {!live && (view === "buyer" || view === "operator") && <div className={styles.alt}>
        <section className={styles.panel}><h2>{view === "buyer" ? "Витрина Tamyr Studio" : "Обращение · Tamyr Studio"}</h2>
          {view === "buyer" ? <><div className={styles.dataRow}><span className="tb-icon"><Package size={20} /></span><div className="tb-grow"><strong>Чашка «Туман»</strong><p>6 900 ₸</p></div></div><button className="tb-primary" onClick={() => setAttachment("Чашка «Туман» · 6 900 ₸")}>Спросить о товаре</button><p><button className={styles.link} onClick={() => setSubscribed(!subscribed)}>{subscribed ? "Отписаться от рассылок" : "Подписаться на рассылки"}</button></p></> : <><p>Business ID · demo-tamyr-studio</p><p>Канал поддержки TIYIN</p><button className="tb-primary" aria-expanded={passport} onClick={() => setPassport(!passport)}><FileText size={16} /> Технический паспорт</button>{passport && <dl className={styles.settingDetail}><dt>Бизнес</dt><dd>Tamyr Studio</dd><dt>Витрина</dt><dd>Керамика и декор · Алматы</dd><dt>Контур обращения</dt><dd>Поддержка · ограниченный доступ</dd></dl>}</>}
        </section>{chat}
      </div>}
      {live && (view==="buyer" || view==="operator") && <div className={styles.alt}>
        <section className={styles.panel}><h2>{businessName}</h2>
          {view==="operator" ? <>
            <p>Business ID · {liveId}</p>
            <button type="button" className="tb-primary" aria-expanded={passport} onClick={()=>void togglePassport()}>Технический паспорт</button>
            {passport && <dl className={styles.settingDetail}><dt>Город</dt><dd>{passportDetails.city || "—"}</dd><dt>Категория</dt><dd>{passportDetails.category || "—"}</dd></dl>}
          </> : <>
            {live.product && <button className="tb-primary" onClick={()=>setAttachment(live.product!.name)}>Спросить о товаре</button>}
            {registered && <button className={styles.link} disabled={consentBusy} onClick={async()=>{
              const optedIn=!subscribed;
              setConsentBusy(true);
              try {
                await api("/campaigns",{body:{action:"consent",optedIn}});
                consentVersion.current++;
                setNotices([]);
                setSubscribed(optedIn);
              } catch(error) { report(error); }
              finally { setConsentBusy(false); }
            }}>{subscribed?"Отписаться от рекламы":"Согласиться на рекламные рассылки"}</button>}
            {subscribed && <button className={styles.link} onClick={() => void enableBuyerPush()}>Подключить Web Push</button>}
            {subscribed && notices.map(item=><article className={styles.dataRow} key={item.campaign_id}>
              <div><strong>{item.connect_campaigns.title}</strong><p>{item.connect_campaigns.body}</p>
              {item.connect_campaigns.reference?.image_url && <img loading="lazy" src={item.connect_campaigns.reference.image_url} alt={item.connect_campaigns.reference.name} className="my-2 max-h-36 rounded-xl" />}
              {item.connect_campaigns.reference && item.connect_campaigns.reference.kind!=="image" && <button className={styles.link} onClick={async()=>{
                try{
                  await api("/campaigns",{body:{action:"event",event:"click",id:item.campaign_id}});
                  if (!liveSlug) return;
                  const ref=item.connect_campaigns.reference!;
                  const query=new URLSearchParams(ref.id?{product:ref.id}:{category:ref.category??""});
                  if(liveSlug!=="fixture-tamyr")window.location.assign(`/${encodeURIComponent(liveSlug)}?${query}`);
                  else setToast("Переход по рассылке учтён");
                }catch(error){report(error);}
              }}>{item.connect_campaigns.reference.name}</button>}
              {!item.read_at && <button className={styles.link} onClick={async()=>{
                try{await api("/campaigns",{body:{action:"event",event:"read",id:item.campaign_id}});setNotices(current=>current.map(row=>row.campaign_id===item.campaign_id?{...row,read_at:new Date().toISOString()}:row));}
                catch(error){report(error);}
              }}>Отметить прочитанным</button>}
              </div>
            </article>)}
          </>}
        </section>{chat}
      </div>}
      {!live && <footer className={styles.footer}><span><Clock size={13} /> Демонстрационные данные</span></footer>}
    </main>
    {!live && !embedded && <nav className={"tb-nav " + styles.mobileNav} aria-label="Мобильное меню"><button disabled><Home />Главная</button><button disabled><ShoppingBag />Заказы</button><button aria-current={isConnect ? "page" : undefined} onClick={() => navigate("dialogs")}><MessageCircle />Связь</button><button disabled><Package />Каталог</button><button aria-current={view === "settings" ? "page" : undefined} onClick={() => navigate("settings")}><Settings />Настройки</button></nav>}
    {toast && <div className={styles.toast} role="status"><Check size={17} />{toast}</div>}
  </div>;
}
