const {randomUUID}=require("node:crypto");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {test}=require("node:test");
const {PGlite}=require(process.env.TIYIN_PGLITE_MODULE || "@electric-sql/pglite");

const a="10000000-0000-4000-8000-000000000001";
const b="10000000-0000-4000-8000-000000000002";
const user="20000000-0000-4000-8000-000000000001";
const other="20000000-0000-4000-8000-000000000002";
const t1="30000000-0000-4000-8000-000000000001";
const t2="30000000-0000-4000-8000-000000000002";
const support="30000000-0000-4000-8000-000000000003";
const operation="40000000-0000-4000-8000-000000000001";

test("Connect migration, bidirectional messages, support scope, tenant integrity, consent and push leases",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA realtime;
      CREATE TABLE realtime.messages(extension text);
      CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('test.topic',true) $$;
      CREATE FUNCTION realtime.send(jsonb,text,text,boolean) RETURNS void LANGUAGE sql AS $$
        INSERT INTO realtime.messages VALUES ('signal') $$;
      ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA realtime TO anon,authenticated;
      GRANT SELECT,INSERT ON realtime.messages TO anon,authenticated;
      CREATE POLICY legacy_realtime_all ON realtime.messages FOR ALL TO PUBLIC USING (true) WITH CHECK (true);
      CREATE SCHEMA storage; CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid primary key);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
      CREATE TABLE public.businesses (id uuid primary key,owner_id uuid,is_active boolean default true);
      CREATE TABLE public.clients(business_id uuid,user_id uuid,orders_count int,last_order_at timestamptz,bonus_balance int,bonus_expires_at timestamptz);
      CREATE TABLE public.products(id uuid,business_id uuid,category text);
      CREATE TABLE public.orders(business_id uuid,user_id uuid,items jsonb,status text);
      CREATE TABLE storage.buckets (id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);
      CREATE TABLE storage.objects (bucket_id text);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;
      GRANT SELECT,INSERT ON storage.objects TO anon,authenticated,service_role;
      CREATE POLICY legacy_storage_all ON storage.objects FOR ALL TO PUBLIC USING (true) WITH CHECK (true);
      INSERT INTO storage.objects VALUES ('tiyin-connect-private'),('existing-bucket');
      INSERT INTO storage.buckets VALUES ('existing-bucket','existing-bucket',true,2000,null);
      INSERT INTO auth.users VALUES ('${user}'),('${other}');
      INSERT INTO businesses(id,owner_id) VALUES ('${a}','${user}'),('${b}','${other}');
    `);
    await db.exec(fs.readFileSync(path.join(__dirname,"../supabase/tiyin_connect.sql"),"utf8"));
    await db.query("insert into connect_threads(id,business_id,scope,subject) values ($1,$2,'customer',$3),($4,$5,'customer',$3),($6,$2,'support','support')",[t1,a,"user:"+user,t2,b,support]);
    await db.exec(fs.readFileSync(path.join(__dirname,"../supabase/tiyin_connect_realtime.sql"),"utf8"));
    await db.exec("insert into realtime.messages values ('broadcast')");
    await db.query("select set_config('test.topic',$1,false),set_config('test.uid',$2,false)",[`connect:${a}:${t1}`,other]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select * from realtime.messages")).rows.length,0);
    await assert.rejects(db.query("insert into realtime.messages values ('broadcast')"));
    await db.query("select set_config('test.uid',$1,false)",[user]);
    assert.equal((await db.query("select * from realtime.messages")).rows.length,1);
    await db.exec("reset role");
    const send=(tenant,thread,sender,op,body,reply=null)=>db.query("select connect_send($1,$2,$3,$4,$5,$6,null,null) as id",[tenant,thread,sender,op,body,reply]);
    await db.exec("set role service_role");
    const first=(await send(a,t1,"customer",operation,"Вопрос")).rows[0].id;
    await db.exec("reset role");
    assert.equal((await db.query("select * from realtime.messages where extension='signal'")).rows.length,1);
    assert.equal((await send(a,t1,"customer",operation,"Повтор")).rows[0].id,first);
    await send(a,t1,"business",operation,"Ответ",first);
    await send(a,support,"operator",operation,"Ответ поддержки");
    await assert.rejects(send(b,t1,"business",operation,"Чужой бизнес"));
    await assert.rejects(send(b,t2,"business",operation,"Чужое вложение",first));
    assert.equal((await db.query("select * from connect_list_threads($1,'operator','')",[a])).rows.length,1);
    assert.equal((await db.query("select * from connect_list_threads($1,'customer',$2)",[a,"user:"+other])).rows.length,0);
    await db.query("select connect_mark_read($1,$2,'business',$3)",[a,t1,first]);
    assert.equal((await db.query("select read_through from connect_thread_state where business_id=$1",[a])).rows[0].read_through,first);
    await db.exec("SET ROLE authenticated");
    await assert.rejects(db.query("select * from connect_messages"));
    await assert.rejects(send(a,t1,"business",operation,"Прямой вызов"));
    await db.exec("RESET ROLE");
    await db.query("insert into clients values ($1,$2,2,now(),100,null),($3,$2,2,now(),100,null),($1,$4,1,now(),0,null)",[a,user,b,other]);
    await db.query("insert into connect_marketing_consents (business_id,user_id,opted_in) values ($1,$2,true),($3,$2,true),($1,$4,false)",[a,user,b,other]);
    const draft=randomUUID();
    const edit=randomUUID();
    const publish=randomUUID();
    const endpoint="https://fcm.googleapis.com/fixture";
    const create=(tenant,op,at=null,id=null,revision=null,title="Черновик")=>db.query(
      "select connect_create_campaign($1,$2,$3,'Сообщение',0,null,null,null,$4,$5,$6,now()+interval '3 hours') as id",
      [tenant,op,title,at,id,revision]);
    const consent=(tenant,enabled)=>db.query("select connect_set_consent($1,$2,$3)",[tenant,user,enabled]);
    const begin=claim=>db.query("select connect_begin_push($1,$2,$3,$4,$5) as started",
      [claim.business_id,claim.campaign_id,claim.user_id,claim.push_claim,endpoint]);
    const claims=async()=>(await db.query("select * from connect_claim_push(5)")).rows;
    const scheduled=new Date(Date.now()+60000).toISOString();
    const due=new Date(Date.now()-5000).toISOString();
    await create(a,draft);
    assert.equal((await db.query("select * from connect_campaign_deliveries")).rows.length,0);
    await assert.rejects(create(b,edit,null,draft),/connect_draft_missing/);
    assert.equal((await create(a,edit,null,draft,null,"Изменённый черновик")).rows[0].id,draft);
    assert.equal((await create(a,edit,null,draft)).rows[0].id,draft);
    const overview=(await db.query("select * from connect_campaign_overview($1)",[a])).rows[0];
    assert.equal(overview.title,"Изменённый черновик");
    assert.ok(overview.planned_at);
    await assert.rejects(create(a,randomUUID(),null,draft),/connect_draft_conflict/);
    await create(a,publish,scheduled,draft,edit);
    assert.equal((await create(a,publish,scheduled,draft,edit)).rows[0].id,draft);
    await assert.rejects(create(a,randomUUID(),null,draft,publish),/connect_draft_conflict/);
    assert.deepEqual((await db.query("select business_id,campaign_id,user_id from connect_campaign_deliveries")).rows,
      [{business_id:a,campaign_id:draft,user_id:user}]);
    await db.query("insert into connect_push_subscriptions values ($1,$2,$3,'example','example')",[a,user,endpoint]);
    assert.deepEqual(await claims(),[]);
    await consent(a,false);
    await consent(a,true);
    await db.query("update connect_campaigns set available_at=now()-interval '1 second' where id=$1",[draft]);
    assert.deepEqual(await claims(),[]);
    assert.ok((await db.query("select revoked_at from connect_campaign_deliveries where campaign_id=$1",[draft])).rows[0].revoked_at);
    assert.equal((await db.query("select opted_in from connect_marketing_consents where business_id=$1 and user_id=$2",[b,user])).rows[0].opted_in,true);

    const next=randomUUID();
    await create(a,next,due);
    const [claim]=await claims();
    assert.equal(claim.campaign_id,next);
    assert.deepEqual(await claims(),[]);
    assert.equal((await begin({...claim,business_id:b})).rows[0].started,false);
    assert.equal((await begin({...claim,push_claim:randomUUID()})).rows[0].started,false);
    assert.equal((await begin(claim)).rows[0].started,true);
    assert.equal((await begin(claim)).rows[0].started,false);
    await db.query("update connect_campaign_deliveries set push_available_at=now()-interval '1 second'");
    assert.deepEqual(await claims(),[]);

    await create(a,randomUUID(),due);
    const [withdrawn]=await claims();
    await consent(a,false);
    assert.equal((await begin(withdrawn)).rows[0].started,false);
    await consent(a,true);
    await db.query("update connect_campaigns set cancelled_at=now() where id=$1",[draft]);
    await assert.rejects(create(a,randomUUID(),due),/connect_campaign_rate_limit/);
    await create(b,randomUUID(),due);

    await db.exec("set role service_role");
    await db.query("insert into connect_support_audit(business_id,operator_id,thread_id,event) values ($1,$2,$3,'case_read')",[a,other,support]);
    await assert.rejects(db.query("insert into connect_support_audit(business_id,operator_id,thread_id,event) values ($1,$2,$3,'case_read')",[b,other,support]));
    await assert.rejects(db.query("delete from connect_support_audit"));
    await db.exec("reset role; set role authenticated");
    await assert.rejects(db.query("select * from connect_support_audit"));
    await assert.rejects(consent(a,false));
    await assert.rejects(begin(claim));
    assert.deepEqual((await db.query("select * from storage.objects")).rows,[{bucket_id:"existing-bucket"}]);
    await assert.rejects(db.query("insert into storage.objects values ('tiyin-connect-private')"));
    await db.exec("reset role");
    const buckets=(await db.query("select id,public,file_size_limit from storage.buckets order by id")).rows;
    assert.deepEqual(buckets,[{id:"existing-bucket",public:true,file_size_limit:2000},
      {id:"tiyin-connect-private",public:false,file_size_limit:10485760}]);
  } finally {await db.close();}
});
