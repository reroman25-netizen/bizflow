const { randomUUID } = require("node:crypto");
const { readFileSync, writeFileSync } = require("node:fs");
const { Client } = require("pg");

const database = "postgresql://postgres@127.0.0.1:55463/blocks_stage3";
const url = "http://127.0.0.1:3233";
const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
const target = process.env.BLOCKS_STAGE3_FIXTURE;
const samples = [
  { key:"cafe", name:"Кафе SARY", items:[["doner","Донер"],["burgers","Бургер"],["combos","Комбо"]], video:"doner" },
  { key:"fashion", name:"Магазин QARA", items:[["hoodie","Худи"],["sneakers","Кроссовки"],["bag","Сумка"]], video:"hoodie" },
  { key:"beauty", name:"Салон AINA", items:[["hair","Стрижка"],["manicure","Маникюр"],["makeup","Макияж"]], video:"manicure" },
];
const document = { version:1, theme:"ocean", menu:true, catalog:true, pages:[{title:"Главная",blocks:[]}] };

async function seed() {
  if (!secret || !target) throw Error("Missing isolated Supabase settings");
  const stage4 = process.env.TIYIN_BLOCKS_STUDIO_STAGE_4 === "1";
  const client = new Client({ connectionString: database });
  await client.connect();
  try {
    const fixture = { businesses:[], assets:[] };
    function asset(business, folder, file) {
      const extension = file.split(".").at(-1);
      const key = randomUUID()+"."+extension;
      const bucket = extension==="mp4"?"tiyin-storefront-video":"tiyin-media";
      fixture.assets.push({business,folder,file,key,bucket});
      return {
        url: url+"/storage/v1/object/public/"+[bucket,business,folder,key].join("/"),
        id: (extension==="mp4"?"v":folder==="products"?"p":"s")+"_"+key.replace(".","_"),
      };
    }
    writeFileSync(target, JSON.stringify(fixture), { mode:0o600 });
    for(const sample of samples) {
      const email = sample.key+"@example.test";
      const response = await fetch(url+"/auth/v1/admin/users",{
        method:"POST",
        headers:{Authorization:"Bearer "+secret,apikey:secret,"content-type":"application/json"},
        body:JSON.stringify({email,email_confirm:true}),
      });
      if(!response.ok) throw Error("GoTrue test user setup failed: "+response.status);
      const actor=(await response.json()).id;
      const id=randomUUID();
      const app=randomUUID();
      const second=sample.key==="fashion"?randomUUID():undefined;
      const section={name:"Каталог",categories:["Популярное"],products:[],slides:[],icons:{}};
      const business={id,app,second,email,name:sample.name,key:sample.key,products:[]};
      fixture.businesses.push(business);
      await client.query("insert into businesses(id,owner_id,name) values($1,$2,$3)",[id,actor,sample.name]);
      if (stage4)
        await client.query("update businesses set slug=$1 where id=$2",[sample.key,id]);
      for(const appId of [app,second].filter(Boolean)) {
        const name=appId===second ? sample.name+" · филиал" : sample.name;
        await client.query("insert into tiyin_apps.apps(id,business_id,name,settings) values($1,$2,$3,$4)",
          [appId,id,name,{shop:true,profile:{address:"Алматы"},independentFlag:true}]);
        await client.query("insert into tiyin_apps.designs values($1,$2,'published',1,$3)",[
          appId,id,stage4 && appId===second
            ? {...document,pages:[{title:"Главная",blocks:[{kind:"text",text:"Старая витрина филиала"}]}]}
            : document,
        ]);
      }
      for(const [index,[file,name]] of sample.items.entries()) {
        const item=randomUUID();
        const image=asset(id,"products",file+".webp");
        const slide=asset(id,"slides",file+".webp");
        const itemType=sample.key==="beauty"?"service":"product";
        await client.query(`insert into products
          (id,business_id,name,price,category,item_type,description,image_url,gallery_urls)
          values($1,$2,$3,$4,'Популярное',$5,'Карточка тестового каталога',$6,'[]')`,
          [item,id,name,2900+index*200,itemType,image.url]);
        for(const appId of [app,second].filter(Boolean))
          await client.query("insert into tiyin_apps.placements values($1,$2,$3,true,$4)",[appId,id,item,index]);
        section.products.push(item);
        business.products.push(item);
        section.slides.push({id:slide.id,title:name,price:"",ratio:1});
        if(index===0) section.icons["Популярное"]=slide.id;
      }
      const video=asset(id,"slides",sample.video+".mp4");
      section.slides.push({id:video.id,title:"Видео",price:"",ratio:3});
      await client.query("insert into tiyin_apps.catalog_sections values($1,1,$2)",[id,JSON.stringify([section])]);
    }
    await client.query(readFileSync("supabase/apps/blocks_studio_v1.sql","utf8"));
    writeFileSync(target, JSON.stringify(fixture), { mode:0o600 });
  } finally {
    await client.end();
  }
}
seed().catch(error=>{console.error(error);process.exitCode=1});
