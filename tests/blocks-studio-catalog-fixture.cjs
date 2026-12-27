// Disposable Supabase-compatible HTTP boundary for the isolated Blocks Studio.
const { PGlite } = require("@electric-sql/pglite");
const { randomUUID } = require("node:crypto");
const { createServer } = require("node:http");
const { readFileSync, createReadStream } = require("node:fs");

const port = 3227;
const origin = "http://127.0.0.1:" + port;
const db = new PGlite();
const tokenExpiration = Math.floor(Date.now()/1000)+86400;
const accounts = ["food", "fashion", "beauty"].map((kind, index) => ({
  kind, owner: randomUUID(), business: randomUUID(), app: randomUUID(),
  name: ["Кафе SARY", "Магазин QARA", "Салон AINA"][index],
  email: kind + "@blocks.test", token: randomUUID(), files: [],
}));
const args = {
  tiyin_catalog_product: ["p_actor", "p_business", "p_product", "p_card"],
  tiyin_parameter_templates: ["p_actor", "p_business", "p_expected", "p_parameters"],
  tiyin_catalog_sections: ["p_actor", "p_business", "p_expected", "p_sections"],
  tiyin_apps_catalog: ["p_actor", "p_action", "p_id", "p_args"],
  tiyin_apps_workspace: ["p_actor", "p_action", "p_id", "p_args"],
};
const urlFor = (a, folder, file) => origin + "/storage/v1/object/public/" +
  (file.endsWith(".mp4") ? "tiyin-storefront-video" : "tiyin-media") + "/" + a.business + "/" + folder + "/" + file;
const user = a => ({ id:a.owner, email:a.email, aud:"authenticated", role:"authenticated", is_anonymous:false, app_metadata:{}, user_metadata:{}, created_at:"2026-01-01T00:00:00Z" });
function token(a) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  return encode({alg:"HS256",typ:"JWT"}) + "." +
    encode({sub:a.owner,exp:tokenExpiration}) + "." + Buffer.from(a.token).toString("base64url");
}
async function one(sql, values) {
  return (await db.query(sql, values)).rows[0]?.data ?? null;
}
async function setup() {
  await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls; create role tiyin_runtime;
  create schema tiyin_apps; create schema tiyin_runtime_api;
  grant usage on schema tiyin_runtime_api to tiyin_runtime;
  create table public.businesses(id uuid primary key,owner_id uuid,is_active boolean default true,name text);
  create table public.products(id uuid primary key default gen_random_uuid(),business_id uuid,is_available boolean default true,name text,price integer,created_at timestamptz default now(),cashback_percent integer,description text,old_price integer,badges text[],duration_label text,gallery_urls jsonb,category text,item_type text,image_url text,unique(business_id,id));
  create table tiyin_apps.apps(id uuid,business_id uuid,name text,settings jsonb,legacy boolean default false);
  create table tiyin_apps.placements(app_id uuid,business_id uuid,product_id uuid,published boolean,position integer,unique(app_id,product_id));
  create table tiyin_apps.designs(app_id uuid,business_id uuid,state text,revision integer,document jsonb);
  grant usage on schema tiyin_apps to service_role;
  grant select on businesses,products,tiyin_apps.apps to service_role;
  grant update on tiyin_apps.apps to service_role;
  grant select,insert,update on tiyin_apps.placements to service_role;
  create function tiyin_apps.lock_owner(b uuid,actor uuid) returns void language plpgsql security definer set search_path='' as $$begin
    perform 1 from public.businesses where id=b and owner_id=actor and is_active for share;
    if not found then raise insufficient_privilege; end if;
  end$$;
  create function public.tiyin_apps_workspace(actor uuid,action text,id uuid,args jsonb) returns jsonb language plpgsql as $$begin
    if action <> 'list' then raise insufficient_privilege; end if;
    if not exists(select from public.businesses where owner_id=actor and is_active and businesses.id=(args->>'business')::uuid)
    then raise insufficient_privilege; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'legacy',a.legacy)),'[]')
      from tiyin_apps.apps a where a.business_id=(args->>'business')::uuid);
  end$$;
  `);
  for (const file of ["catalog_sections", "catalog_v2"]) {
    await db.exec(readFileSync("supabase/apps/" + file + ".sql", "utf8"));
  }
  const samples = [["doner","burgers","combos"],["hoodie","sneakers","bag"],["hair","manicure","makeup"]];
  const names = [["Донер","Бургер","Комбо"],["Худи","Кроссовки","Сумка"],["Стрижка","Маникюр","Макияж"]];
  for (const [index, a] of accounts.entries()) {
    await db.query("insert into businesses(id,owner_id,name) values($1,$2,$3)", [a.business,a.owner,a.name]);
    await db.query("insert into tiyin_apps.apps(id,business_id,name,settings) values($1,$2,$3,$4)", [a.app,a.business,a.name,{shop:true,profile:{address:"Алматы"}}]);
    await db.query("insert into tiyin_apps.designs values($1,$2,'published',1,$3)", [a.app,a.business,{version:1,theme:"ocean",menu:true,catalog:true,pages:[{title:"Главная",blocks:[]}]}]);
    const section = { name:"Каталог", categories:["Популярное"], products:[], slides:[], icons:{} };
    const store = (file, folder) => {
      const key = randomUUID() + "." + file.split(".").at(-1);
      a.files.push({ key, folder, file });
      return key;
    };
    for (const [i, sample] of samples[index].entries()) {
      const image_url = urlFor(a,"products",store(sample + ".webp","products"));
      const alternative = urlFor(a,"products",store(sample + "-detail.webp","products"));
      const id = randomUUID();
      const item_type = index === 2 ? "service" : "product";
      await db.query("insert into products(id,business_id,name,price,category,item_type,image_url,gallery_urls,old_price,description,duration_label) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
        [id,a.business,names[index][i],2900+i*200,"Популярное",item_type,image_url,JSON.stringify([image_url,alternative]),3900,"Карточка из тестового каталога",index===2?"45 мин":null]);
      await db.query("insert into tiyin_apps.placements values($1,$2,$3,true,$4)", [a.app,a.business,id,i]);
      const slide = store(sample + ".webp","slides");
      section.slides.push({key:randomUUID(),id:"s_"+slide.replace(".","_"),title:names[index][i],ratio:"16:9"});
      section.products.push(id);
      if (i === 0) section.icons["Популярное"] = "s_"+slide.replace(".","_");
    }
    const video = store(["doner","hoodie","manicure"][index]+".mp4","slides");
    section.slides.push({key:randomUUID(),id:"v_"+video.replace(".","_"),title:"Видео",ratio:"9:16"});
    await db.query("insert into tiyin_apps.catalog_sections values($1,1,$2)",[a.business,JSON.stringify([section])]);
  }
}
function send(res, status, data) {
  res.writeHead(status, {"content-type":"application/json","cache-control":"no-store"});
  res.end(JSON.stringify(data));
}
async function body(req) {
  let value = "";
  for await (const part of req) {
    value += part;
    if (value.length > 150000) throw Error("Request too large");
  }
  return value ? JSON.parse(value) : {};
}
function scope(a) { return {business:a.business,app:a.app,name:a.name,kind:a.kind}; }

async function handle(req,res) {
  const url = new URL(req.url,origin);
  const path = url.pathname;
  const bearer = req.headers.authorization?.slice(7);
  const a = accounts.find(account => token(account) === bearer);
  const server = req.headers.apikey === "blocks-fixture-service";
  res.setHeader("Access-Control-Allow-Origin","*");
  res.setHeader("Access-Control-Allow-Headers","*");
  res.setHeader("Access-Control-Allow-Methods","GET, POST, DELETE, OPTIONS");
  if(req.method==="OPTIONS") return send(res,204,null);
  if(path==="/auth/v1/token" && req.method==="POST") {
    const b = await body(req);
    const account = accounts.find(entry => entry.email === b.email && b.password === "blocks-fixture-password");
    return account ? send(res,200,{access_token:token(account),refresh_token:account.token,expires_in:86400,token_type:"bearer",user:user(account)})
      : send(res,400,{message:"Неизвестный тестовый аккаунт"});
  }
  if(path==="/auth/v1/user") return a ? send(res,200,user(a)) : send(res,401,{message:"Требуется сессия"});
  if(path.startsWith("/storage/v1/object/public/")) {
    const [,bucket,business,folder,key] = path.match(/^\/storage\/v1\/object\/public\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/) || [];
    const file = accounts.find(account => account.business === business)?.files.find(entry =>
      entry.folder === folder && entry.key === key && (entry.video ?? entry.key.endsWith(".mp4")) === (bucket === "tiyin-storefront-video"));
    if(!file || !["tiyin-media","tiyin-storefront-video"].includes(bucket)) return send(res,404,{});
    res.writeHead(200,{"content-type":file.contentType ?? (key.endsWith(".mp4")?"video/mp4":"image/webp"),"cache-control":"public, max-age=3600"});
    if (file.bytes) return res.end(file.bytes);
    return createReadStream("public/blocks-studio/"+file.file).pipe(res);
  }
  if (path === "/rest/v1/products" && req.method === "DELETE") {
    if (!a) return send(res, 401, {});
    if (url.searchParams.get("business_id") !== "eq." + a.business)
      return send(res, 403, {});
    const id = url.searchParams.get("id")?.slice(3);
    const result = await one(
      "delete from public.products where id=$1 and business_id=$2 returning jsonb_build_object('id',id) data",
      [id, a.business],
    );
    return send(res, 200, result ? [result] : []);
  }
  if(!server) return send(res,403,{message:"Service only"});
  if(req.method==="POST" && /^\/storage\/v1\/object\/(tiyin-media|tiyin-storefront-video)\//.test(path)) {
    const [, , , ,bucket,business,folder,key] = path.split("/");
    const account = accounts.find(entry => entry.business === business);
    if (!account || folder !== "slides" || !/^[0-9a-f-]{36}\.[a-z0-9]+$/.test(key ?? "")) return send(res,400,{});
    const pieces = [];
    let size = 0;
    for await (const piece of req) {
      size += piece.length;
      if (size > 50 * 1024 * 1024) return send(res,413,{});
      pieces.push(piece);
    }
    const contentType = req.headers["content-type"];
    const video = bucket === "tiyin-storefront-video";
    account.files.push({key,folder,bytes:Buffer.concat(pieces),contentType,video});
    return send(res,200,{Key:bucket+"/"+business+"/"+folder+"/"+key});
  }
  if(path==="/scopes") return send(res,200,accounts.map(scope));
  if(path==="/rest/v1/businesses") {
    const result = await one("select to_jsonb(b) data from businesses b where owner_id=$1",[url.searchParams.get("owner_id")?.slice(3)]);
    return send(res,200,result ? [result] : []);
  }
  if(path.startsWith("/storage/v1/object/list/")) {
    const {prefix,offset=0,limit=100} = await body(req);
    const [business,folder] = (prefix ?? "").split("/");
    const files = accounts.find(entry => entry.business===business)?.files.filter(f =>
      f.folder===folder && (f.video ?? f.key.endsWith(".mp4")) === path.endsWith("tiyin-storefront-video")) ?? [];
    return send(res,200,files.slice(offset,offset+limit).map(f=>({name:f.key})));
  }
  const rpc = path.slice("/rest/v1/rpc/".length);
  if(path.startsWith("/rest/v1/rpc/") && Object.hasOwn(args,rpc)) {
    const b = await body(req);
    const keys = args[rpc];
    const data = await db.transaction(async tx => {
      await tx.exec("set local role service_role");
      const result = await tx.query("select public."+rpc+"("+keys.map((_,i)=>"$"+(i+1)).join(",")+") data",
        keys.map(k=>b[k] === undefined ? null : b[k]));
      return result.rows[0]?.data;
    });
    return send(res,200,data);
  }
  if(path==="/snapshot" || path==="/document") {
    const b = await body(req);
    if (!accounts.some(account => account.business===b.business && account.app===b.app)) return send(res,404,{});
    if(path==="/snapshot") {
      const data = await db.transaction(async tx=>{
        await tx.exec("set local role tiyin_runtime");
        return (await tx.query("select tiyin_runtime_api.snapshot($1,$2) data",[b.business,b.app])).rows[0]?.data ?? null;
      });
      return send(res,200,data);
    }
    if (b.plan) {
      if (!accounts.some(account => account.business===b.business && account.owner===b.actor)) return send(res,403,{});
      const data = await one(`update tiyin_apps.apps set settings=jsonb_set(settings,'{blocksStudio}',$3)
        where business_id=$1 and id=$2 and coalesce((settings->'blocksStudio'->>'revision')::int,0)=$4
        returning settings->'blocksStudio' data`,[b.business,b.app,{plan:b.plan,revision:b.expected+1},b.expected]);
      return send(res,data?200:409,data);
    }
    return send(res,200,await one("select settings->'blocksStudio' data from tiyin_apps.apps where business_id=$1 and id=$2",[b.business,b.app]));
  }
  return send(res,404,{message:"Unknown fixture route"});
}
setup().then(() => {
  createServer((req,res) => handle(req,res).catch(error=>{
    if(!res.headersSent) send(res,400,{code:error.code ?? "fixture",message:error.message});
    else res.end();
  })).listen(port,"127.0.0.1",()=>console.log("Blocks Studio isolated Catalog 2.0",origin));
}).catch(error=>{console.error(error);process.exitCode=1});
