const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
module.exports = async ({ a, query, send }) => {
  const apps = await query(
    "select id,name from tiyin_apps.apps a where business_id=$1 and not legacy and exists(select from tiyin_apps.designs d where d.app_id=a.id and d.state='published')",
    [a],
  );
  const orders = await query(
    "select o.*,a.name from orders o join tiyin_apps.order_origins r on o.id=r.order_id and o.business_id=r.business_id join tiyin_apps.apps a on a.business_id=o.business_id and a.id=r.app_id where o.business_id=$1 and r.channel='pwa' order by created_at desc",
    [a],
  );
  const button = (op, text) => `<button data-op="${op}">${text}</button>`;
  return send(`<!doctype html><html lang=ru><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Заказы · TIYIN APPS</title><style>body{font:16px system-ui;margin:auto;max-width:600px;padding:22px;color-scheme:light dark;background:light-dark(#f0f2f7,#131519);color:light-dark(#12141a,#fff)}article{padding:18px;margin:10px 0;background:light-dark(white,#252932);border-radius:22px}a{color:#2181ee;text-decoration:none}button{background:#0869db;color:white;padding:12px;border-radius:16px;border:0;margin:3px;font:inherit}small{display:block;margin:10px 0;opacity:.8}</style>
 <a href="/pwa51/editor">← Приложения</a> · <a href="/pwa51/dashboard">Кабинет и финансы</a>
 <h1>Заказы</h1><p>Тестовый режим. Подтверждения меняют только локальные данные. Банки и курьеры не вызываются.</p>
 ${orders.map((o) => `<article id="${o.id}"><strong>${esc(o.order_code)} · ${esc(o.name)}</strong><p>${o.items.map((i) => esc(i.name) + " × " + i.quantity).join(", ")}</p>${esc(o.payment_method)} · ${o.total_price} ₸<small>${esc(o.delivery_method)} · ${esc(o.delivery_address)}</small><small>${esc(o.status)} · ${esc(o.payment_status)}</small>${["cancelled", "done"].includes(o.status) ? "" : (o.status === "new" ? button("accept", "Принять") : "") + (["unpaid", "pending_review"].includes(o.payment_status) ? button("paid", "Тест оплаты") + button("cancel", "Отменить") : o.status === "in_progress" ? button("done", "Завершить") : "")}</article>`).join("") || "Пока нет заказов"}
 <h2>Опубликованные приложения</h2>${apps.map((x) => `<article><a href="/pwa51/a${x.id.replaceAll("-", "")}">${esc(x.name)} ↗</a></article>`).join("")}<script src="/pwa51/control.js"></script></html>`);
};
