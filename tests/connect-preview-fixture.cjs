/* Loopback-only Supabase API fixture backed by disposable PostgreSQL (PGlite).
 * This runner is for UI tests, not an authorization emulation for production.
 */
const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { PGlite } = require(process.env.TIYIN_PGLITE_MODULE || "@electric-sql/pglite");

const A="10000000-0000-4000-8000-000000000001";
const B="10000000-0000-4000-8000-000000000002";
const buyer="20000000-0000-4000-8000-000000000001";
const owner="20000000-0000-4000-8000-000000000002";
const ownerB="20000000-0000-4000-8000-000000000003";
const operator="20000000-0000-4000-8000-000000000004";
const product="30000000-0000-4000-8000-000000000001";
const users={
  "fixture-buyer":{id:buyer,email:"buyer@example.test"},
  "fixture-owner":{id:owner,email:"owner@example.test"},
  "fixture-owner-b":{id:ownerB,email:"second@example.test"},
  "fixture-operator":{id:operator,email:"connect-support@example.test",email_confirmed_at:new Date().toISOString()},
};
const ident=name=>{
  if(!/^[a-z][a-z_0-9]*$/.test(name))throw Error("Unsupported fixture identifier");
  return '"'+name+'"';
};

async function run(){
  const db=new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA storage; CREATE SCHEMA auth;
    CREATE TABLE storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
    CREATE TABLE storage.objects(bucket_id text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE TABLE auth.users(id uuid primary key);
    INSERT INTO auth.users VALUES ('${buyer}'),('${owner}'),('${ownerB}'),('${operator}');
    CREATE TABLE businesses(id uuid primary key,owner_id uuid,slug text,name text,city text,category text,
      logo_url text,phone text,delivery_pickup_lat numeric,delivery_pickup_lng numeric,is_active boolean default true);
    INSERT INTO businesses(id,owner_id,slug,name,city,category) VALUES
      ('${A}','${owner}','fixture-tamyr','Tamyr Studio','Алматы','Керамика'),
      ('${B}','${ownerB}','fixture-second','Другой бизнес','Астана','Книги');
    CREATE TABLE clients(business_id uuid,user_id uuid,orders_count int,last_order_at timestamptz,bonus_balance int,bonus_expires_at timestamptz);
    INSERT INTO clients VALUES ('${A}','${buyer}',2,now(),300,null);
    CREATE TABLE orders(business_id uuid,user_id uuid,items jsonb,status text);
    CREATE TABLE products(id uuid primary key,business_id uuid,name text,price int,image_url text,is_available boolean,category text);
    INSERT INTO products VALUES ('${product}','${A}','Чашка «Туман»',6900,null,true,'Керамика');
  `);
  await db.exec(readFileSync(join(__dirname,"../supabase/tiyin_connect.sql"),"utf8"));
  const objects=new Map();
  const server=createServer(async(req,res)=>{
    const u=new URL(req.url,"http://127.0.0.1");
    const send=(data,status=200)=>{
      res.statusCode=status;
      if(req.method==="HEAD"){res.end();return;}
      res.setHeader("Content-Type","application/json");
      res.end(JSON.stringify(data));
    };
    const read=async()=>{const parts=[];for await(const c of req)parts.push(c);return Buffer.concat(parts);};
    try{
      res.setHeader("Access-Control-Allow-Origin","*");
      res.setHeader("Access-Control-Allow-Methods","GET, POST, PATCH, DELETE, HEAD, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers",req.headers["access-control-request-headers"]||"*");
      if(req.method==="OPTIONS")return send(null,204);
      if(u.pathname==="/auth/v1/user"){
        const actor=users[(req.headers.authorization||"").replace("Bearer ","")];
        return actor?send(actor):send({message:"Invalid fixture session"},401);
      }
      if(u.pathname.startsWith("/storage/v1/object/sign/")&&req.method==="POST"){
        const object=u.pathname.replace("/object/sign/","/object/");
        return objects.has(object)?send({signedURL:u.pathname.replace("/storage/v1","")+"?token=fixture"}):send({message:"Missing object"},404);
      }
      if(u.pathname.startsWith("/storage/v1/object/")&&req.method==="POST"){objects.set(u.pathname,await read());return send({Key:u.pathname});}
      if(u.pathname.startsWith("/storage/v1/object/sign/")&&req.method==="GET"){
        const bytes=objects.get(u.pathname.replace("/object/sign/","/object/"));
        if(!bytes)return send({},404);
        res.end(bytes);return;
      }
      if(!u.pathname.startsWith("/rest/v1/"))return send([],200);
      const name=u.pathname.split("/").at(-1);
      if(u.pathname.includes("/rpc/")){
        const args=["HEAD","GET"].includes(req.method)?Object.fromEntries(u.searchParams):JSON.parse((await read()).toString()||"{}");
        if(args.p_product==="null")args.p_product=null;
        if(args.p_category==="null")args.p_category=null;
        const keys=Object.keys(args);
        const result=await db.query(`select * from ${ident(name)}(${keys.map((k,i)=>ident(k)+" => $"+(i+1)).join(",")})`,keys.map(k=>args[k]));
        if(req.headers.prefer?.includes("count=exact"))res.setHeader("Content-Range",`0-${Math.max(0,result.rows.length-1)}/${result.rows.length}`);
        if(name==="connect_set_consent")return send(null);
        return send(result.rows.length===1&&Object.keys(result.rows[0]).length===1&&name!=="connect_campaign_recipients"?Object.values(result.rows[0])[0]:result.rows);
      }
      const data=["POST","PATCH"].includes(req.method)?JSON.parse((await read()).toString()):{};
      const vals=[];
      const bind=value=>{vals.push(value);return "$"+vals.length;};
      const filters=[];
      const joined=u.searchParams.get("select")?.includes("connect_campaigns!inner");
      const column=key=>key.startsWith("connect_campaigns.")?"c."+ident(key.split(".")[1]):(joined?"d.":"")+ident(key);
      for(const [key,op] of u.searchParams){
        if(["select","order","limit","offset","on_conflict"].includes(key))continue;
        if(op==="is.null"||op==="not.is.null"){filters.push(column(key)+(op.startsWith("not")?" is not null":" is null"));continue;}
        const dot=op.indexOf(".");
        const method=op.slice(0,dot), value=op.slice(dot+1);
        if(method==="in"){
          filters.push(column(key)+" in ("+value.slice(1,-1).split(",").map(bind).join(",")+")");continue;
        }
        const symbol={eq:"=",neq:"<>",gt:">",gte:">=",lt:"<",lte:"<="}[method];
        if(!symbol)throw Error("Unsupported fixture operator "+method);
        filters.push(column(key)+symbol+bind(value));
      }
      const where=filters.length?" where "+filters.join(" and "):"";
      const table=ident(name);
      let sql;
      if(req.method==="POST"){
        const keys=Object.keys(data);
        sql=`insert into ${table} (${keys.map(ident).join(",")}) values (${keys.map(k=>bind(data[k])).join(",")})`;
        if(u.searchParams.has("on_conflict")){
          const conflict=u.searchParams.get("on_conflict").split(",");
          const assignments=keys.filter(key=>!conflict.includes(key)).map(key=>ident(key)+"=excluded."+ident(key));
          sql+=` on conflict (${conflict.map(ident).join(",")}) `+
            (req.headers.prefer?.includes("ignore-duplicates")||!assignments.length?"do nothing":"do update set "+assignments.join(","));
        }
        sql+=" returning *";
      }else if(req.method==="PATCH"){
        sql=`update ${table} set ${Object.keys(data).map(key=>ident(key)+"="+bind(data[key])).join(",")}${where} returning *`;
      }else if(req.method==="DELETE"){
        sql=`delete from ${table}${where} returning *`;
      }else{
        sql=joined?`select d.*,row_to_json(c) as connect_campaigns from ${table} d join connect_campaigns c on c.id=d.campaign_id and c.business_id=d.business_id${where}`:`select * from ${table}${where}`;
        const order=u.searchParams.get("order");
        if(order)sql+=" order by "+order.split(",").map(item=>{
          const [field,direction]=item.split(".");
          return column(field)+(direction==="desc"?" desc":" asc");
        }).join(",");
        if(u.searchParams.has("limit"))sql+=" limit "+Math.min(Number(u.searchParams.get("limit"))||1,1000);
      }
      const result=await db.query(sql,vals);
      if(req.headers.prefer?.includes("count=exact"))res.setHeader("Content-Range",`0-${Math.max(0,result.rows.length-1)}/${result.rows.length}`);
      return send(String(req.headers.accept).includes("vnd.pgrst.object")?result.rows[0]??null:result.rows);
    }catch(error){console.error(u.pathname,error.message);send({message:error.message},400);}
  });
  server.listen(3221,"127.0.0.1",()=>console.log("Connect fixture ready on 3221"));
}
run().catch(error=>{console.error(error);process.exitCode=1;});
