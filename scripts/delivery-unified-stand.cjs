// Local-only stand: isolated PostgreSQL, real PostgREST and synthetic owner authentication.
const { spawn, execFileSync } = require("node:child_process");
const { createHmac } = require("node:crypto");
const { createServer } = require("node:http");
const { existsSync, mkdirSync } = require("node:fs");
const path = require("node:path");
const { Client } = require("pg");

const dir = path.resolve("../.cache/tiyin-delivery-unified");
const pgBin = process.env.DELIVERY_PG_BIN;
const restBin = process.env.DELIVERY_POSTGREST_BIN;
if (!pgBin || !restBin || !path.isAbsolute(pgBin) || !path.isAbsolute(restBin)) {
  throw Error("Provide absolute DELIVERY_PG_BIN and DELIVERY_POSTGREST_BIN paths");
}
const jwtSecret = "delivery-stand-test-secret-not-for-production";
const part = x => Buffer.from(JSON.stringify(x)).toString("base64url");
const payload = part({ alg:"HS256",typ:"JWT" }) + "." + part({ role:"service_role" });
const serviceKey = payload + "." + createHmac("sha256", jwtSecret).update(payload).digest("base64url");
const children = [];
let gateway;
const run = (name, args) => execFileSync(path.join(pgBin,name), args, { stdio:"inherit" });
function stop() {
  for (const child of children.reverse()) child.kill();
  gateway?.close();
  try { run("pg_ctl",["-D",dir+"/db","-m","fast","stop"]); } catch {}
}
process.on("SIGTERM",stop);
process.on("SIGINT",stop);
async function main() {
  mkdirSync(dir,{recursive:true,mode:0o700});
  const first = !existsSync(dir+"/db/PG_VERSION");
  if (first) run("initdb",["-D",dir+"/db","-U","postgres","-A","trust","--no-locale","--encoding=UTF8"]);
  run("pg_ctl",["-D",dir+"/db","-o",`-p 3193 -k ${dir} -c listen_addresses=127.0.0.1`,"-l",dir+"/postgres.log","-w","start"]);
  const client = new Client({ host:dir,port:3193,user:"postgres",database:"postgres" });
  await client.connect();
  try {
    const { readFileSync } = require("node:fs");
    const { rows } = await client.query("select to_regclass('public.businesses') as exists");
    if (!rows[0].exists) {
      for (const file of ["tests/fixtures/delivery-unified-schema.sql","supabase/apps/02_management.sql",
        "supabase/delivery_own_courier_pickup.sql","supabase/delivery_own_workspace.sql",
        "supabase/delivery_courier_profiles.sql","supabase/delivery_management_ui.sql","tests/fixtures/delivery-unified-seed.sql"]) {
        if (file === "supabase/delivery_own_workspace.sql") {
          const source = readFileSync("supabase/secure_order_outbox.sql","utf8");
          const assignment = source.match(/CREATE FUNCTION public\.save_outbox_courier_assignment\([\s\S]+?\n\$\$;/)?.[0];
          if (!assignment) throw Error("Missing outbox fixture source");
          await client.query(assignment);
        }
        if (file === "supabase/delivery_courier_profiles.sql") {
          const source = readFileSync("supabase/courier_auth.sql", "utf8");
          const claim = source.match(/CREATE FUNCTION public\.claim_courier_invite\([\s\S]+?\n\$\$;/)?.[0];
          if (!claim) throw Error("Missing courier invitation fixture function");
          await client.query(claim);
        }
        await client.query(readFileSync(file,"utf8"));
      }
    }
  } finally { await client.end(); }
  const rest = spawn(restBin,[],{stdio:"inherit",env:{
    ...process.env,PGRST_DB_URI:"postgresql://postgres@127.0.0.1:3193/postgres",
    PGRST_DB_ANON_ROLE:"anon",PGRST_DB_SCHEMAS:"public",PGRST_SERVER_HOST:"127.0.0.1",PGRST_SERVER_PORT:"3192",
    PGRST_JWT_SECRET:jwtSecret,
  }});
  children.push(rest);
  gateway = createServer(async (req,res) => {
    try {
      if (req.url === "/auth/v1/user") {
        const match = /^Bearer delivery-stand-owner-([12])$/.exec(req.headers.authorization || "");
        res.writeHead(match ? 200 : 401,{"Content-Type":"application/json"});
        res.end(JSON.stringify(match ? { id:"20000000-0000-4000-8000-00000000000"+match[1],
          aud:"authenticated",role:"authenticated",email:"owner"+match[1]+"@example.invalid" } : { message:"Invalid test owner" }));
        return;
      }
      if (!req.url?.startsWith("/rest/v1/")) { res.writeHead(404); res.end(); return; }
      const headers = {};
      for (const name of ["content-type","prefer","accept","authorization","range","range-unit","content-profile","accept-profile"]) {
        if (req.headers[name]) headers[name] = req.headers[name];
      }
      const body = [];
      for await (const part of req) body.push(part);
      const upstream = await fetch("http://127.0.0.1:3192/" + req.url.slice(9), {
        method:req.method,headers,body:body.length ? Buffer.concat(body) : undefined,
      });
      const out = {};
      upstream.headers.forEach((value,key)=>{ if (!["content-length","content-encoding","transfer-encoding"].includes(key)) out[key]=value; });
      res.writeHead(upstream.status,out); res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch { res.writeHead(503); res.end(); }
  });
  await new Promise(resolve=>gateway.listen(3191,"127.0.0.1",resolve));
  const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:3191", SUPABASE_INTERNAL_URL:"http://127.0.0.1:3191",
    SUPABASE_SERVICE_ROLE_KEY:serviceKey, NEXT_PUBLIC_SUPABASE_ANON_KEY:"test-only", TIYIN_DELIVERY_STAND:"1",
    TIYIN_DELIVERY_POINTS:"1", TIYIN_DELIVERY_WORKSPACE:"1", NEXT_TELEMETRY_DISABLED:"1" };
  for (const key of Object.keys(env)) if (key.startsWith("TELEGRAM_")) delete env[key];
  const next = spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","0.0.0.0","--port","3000"],{stdio:"inherit",env});
  children.push(next);
  next.on("exit",()=>{ stop(); process.exit(); });
}
main().catch(error=>{ console.error(error);stop();process.exitCode=1; });
