// Only called against temporary clusters after the workspace migration.
exports.schema = `
alter table public.orders add column payment_status text,add column payment_provider text,
 add column receipt_url text,add column receipt_uploaded_at timestamptz,add column delivery_method text,
 add column delivery_fee integer,add column delivery_address text,add column bonus_spent integer,
 add column bonus_earned integer,add column source text,add column payment_external_id text;
grant select on public.orders to service_role;`;
exports.seed = async (query, a, shop, studio, b, other) => {
  const anchor = new Date();
  // The first four rows include two paid orders and two outstanding orders.
  const rows = [
    [shop, "A-1048", 18500, "new", "pending_review", "web", 0],
    [shop, "A-1047", 24900, "in_progress", "paid", "telegram", 1],
    [shop, "A-1046", 9600, "done", "paid", "web", 2],
    [shop, "A-1045", 12000, "cancelled", "failed", "web", 3],
    [shop, "A-1044", 15600, "done", "paid", "web", 4],
    [shop, "A-1043", 5900, "done", "paid", "web", 5],
    [shop, "A-1042", 21000, "done", "paid", "web", 6],
    [shop, "A-1041", 40000, "done", "paid", "web", 8],
    [studio, "S-2030", 85000, "done", "paid", "web", 0],
    [studio, "S-2029", 60000, "new", "unpaid", "telegram", 1],
    [null, "LEGACY-1", 22000, "done", "paid", "web", 1],
    [null, "MANUAL-2", 7000, "done", "paid", "manual", 1],
    [other, "B-9000", 930000, "done", "paid", "web", 0],
  ];
  const receipt =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="180"><rect width="100%" height="100%" fill="white"/><text x="20" y="70">Тестовый чек A-1048</text><text x="20" y="120">18 500 ₸</text></svg>',
    );
  for (const [app, code, total, status, pay, channel, days] of rows) {
    const business = app === other ? b : a;
    const [{ id }] = await query(
      `insert into public.orders(business_id,order_code,client_name,client_phone,total_price,status,payment_status,source,created_at,items,payment_method,receipt_url,payment_external_id)
 values($1,$2,$3,'+7 000 000 00 00',$4,$5,$6,$7,$8,$9,'Kaspi',$10,'private') returning id`,
      [
        business,
        code,
        code === "A-1047" ? "Алия" : "Клиент " + code,
        total,
        status,
        pay,
        channel,
        new Date(anchor - days * 86400000).toISOString(),
        JSON.stringify([
          {
            name: app === studio ? "Консультация" : "Коллекция Atelier",
            quantity: 1,
            price: total,
          },
        ]),
        code === "A-1048" ? receipt : null,
      ],
    );
    if (code !== "LEGACY-1")
      await query(
        "insert into tiyin_apps.order_origins(business_id,app_id,order_id,channel) values($1,$2,$3,$4)",
        [business, app, id, channel],
      );
  }
  return await query(
    "select * from public.orders where business_id=$1 order by created_at desc",
    [a],
  );
};
