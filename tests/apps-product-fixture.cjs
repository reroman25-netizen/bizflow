// Loopback test adapter for the existing product form. Never imported by Next.
exports.client=`
export function getSupabaseClient(){
 return {auth:{getSession:async()=>({data:{session:{access_token:"one"}}})},
 from(table){
 const filters={}
 let action,values
 const run=async()=>fetch("/fixture/products",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer one"},body:JSON.stringify({filters,action,values})}).then(r=>r.json())
 const chain={
  eq(k,v){filters[k]=v;return chain},select(){return chain},order(){return chain},
  insert(v){action="insert";values=v;return chain},update(v){action="update";values=v;return chain},delete(){action="delete";return chain},
  filter(k,op,v){filters[k]=JSON.parse(v);return chain},is(k,v){filters[k]=v;return chain},
  maybeSingle:run,single:run,then(resolve,reject){return (table==="products"?run():Promise.resolve({data:[]})).then(resolve,reject)}
 }
 return chain
 }}
}`
exports.write=async(query,business,{action,filters,values})=>{
 const fields=["name","price","category","description","item_type","is_available","duration_label","old_price","cashback_percent"]
 if(action==="delete"&&filters.business_id===business){
 const [data]=await query("delete from public.products where business_id=$1 and id=$2 returning id",[business,filters.id])
 return {data}
 }
 if(!values||!values.name||values.name.length>200||!Number.isInteger(values.price))return {error:{message:"Проверьте поля"}}
 for(const key of ["image_url","gallery_urls","badges","catalog_variants","catalog_pwa_available"])if(key in values)fields.push(key)
 const args=[business,...fields.map(k=>["gallery_urls","catalog_variants"].includes(k)&&values[k]!==null?JSON.stringify(values[k]):values[k])]
 let statement
 if(action==="insert"&&values.business_id===business){
 statement="insert into public.products(business_id,"+fields.join(",")+") values("+args.map((_,i)=>"$"+(i+1)).join(",")+")"
 }else if(action==="update"&&filters.business_id===business){
 args.push(filters.id)
 statement="update public.products set "+fields.map((k,i)=>k+"=$"+(i+2)).join(",")+" where business_id=$1 and id=$"+args.length
  if("catalog_variants" in filters){
  args.push(filters.catalog_variants===null?null:JSON.stringify(filters.catalog_variants))
  statement+=" and catalog_variants is not distinct from $"+args.length+"::jsonb"
 }
 }else throw Error("Unexpected product operation")
 const [data]=await query(statement+" returning *",args)
 return data?{data}:{error:{message:"Позиция не найдена"}}
}
