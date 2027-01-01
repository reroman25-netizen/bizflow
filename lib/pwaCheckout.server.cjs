const { ownDeliveryTerms, courierTariffKeys } = require("./ownDeliveryPricing.cjs");
// Host supplies a private pool, trusted binding, public snapshot and server origin.
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const hash = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const insist = (ok, reason = "Недоступно") => {
  if (!ok) throw Object.assign(Error(reason), { safe: true });
};
const labels = {
  cash: "Наличные",
  kaspi: "Kaspi Pay",
  halyk: "Halyk ePay",
  manual: "Перевод Halyk",
  freedom: "Freedom Pay",
  pickup: "Самовывоз",
  courier: "Доставка курьером",
  yandex: "Яндекс Доставка",
};
const clean = (v, n) => {
  insist(typeof v === "string" && v.length <= n && !/[<>\x00-\x08]/.test(v));
  return v.trim();
};
module.exports = async function checkout({
  pool,
  providers,
  live = false,
  blocks = false,
  deliveryPoints = false,
  recipients,
  origin,
  req,
  res,
  binding,
  load,
  checkCart,
  delivery,
  normalize,
  owner,
  business,
}) {
  const h = req.headers;
  insist(
    req.method === "POST" &&
      h.origin === origin &&
      h["x-tiyin-csrf"] === "1" &&
      !h.authorization &&
      h["content-type"] === "application/json" &&
      (!h["sec-fetch-site"] || h["sec-fetch-site"] === "same-origin"),
  );
  let raw = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    raw += part;
    insist(raw.length < 18000);
  }
  const body = JSON.parse(raw),
    { action, id } = body;
  insist(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id));
  const db = await pool.connect();
  const q = async (s, p = []) => (await db.query(s, p)).rows;
  const one = async (...args) => (await q(...args))[0];
  try {
    await q("begin");
    await q("set local statement_timeout='5s'");
    const commit = async (data) => {
      await q("commit");
      return data;
    };
    if (owner) {
      insist(Object.keys(body).length === 2);
      await q(
        live
          ? "select * from tiyin_runtime_api.business_lock($1)"
          : "select tiyin_finance.lock_business($1)",
        [business],
      );
      const o = await one(
        `select o.*,s.loyalty from orders o join tiyin_apps.order_origins r on r.business_id=o.business_id and r.order_id=o.id
 join order_checkout_requests cr on cr.order_id=o.id and cr.business_id=o.business_id
 join tiyin_apps.checkout_scopes s on s.session_hash=cr.session_hash and s.business_id=o.business_id and s.app_id=r.app_id
 where o.business_id=$1 and o.id=$2 and r.channel='pwa' for update of o`,
        [business, id],
      );
      insist(o && o.status !== "cancelled" && o.status !== "done");
      const key = [business, id];
      if (
        action === "paid" &&
        o.payment_status ===
          (o.payment_provider === "kaspi" ? "pending_review" : "unpaid")
      ) {
        await q(
          "update orders set payment_status='paid' where business_id=$1 and id=$2",
          key,
        );
        if (o.loyalty && o.client_id)
          await q("select public.settle_order_bonus($1,$2,'award')", key);
      } else if (action === "accept" && o.status === "new") {
        await q(
          "update orders set status='in_progress' where business_id=$1 and id=$2",
          key,
        );
        if (o.delivery_method === labels.yandex)
          await providers(q, o, "delivery");
        else if (o.delivery_method !== labels.pickup)
          await q(
            "insert into deliveries(business_id,order_id,status) values($1,$2,'queued')",
            key,
          );
      } else if (
        action === "done" &&
        o.status === "in_progress" &&
        o.payment_status === "paid"
      ) {
        await q(
          "update orders set status='done' where business_id=$1 and id=$2",
          key,
        );
        await q(
          "update deliveries set status='delivered' where business_id=$1 and order_id=$2",
          key,
        );
      } else if (
        action === "cancel" &&
        ["pending_review", "unpaid"].includes(o.payment_status)
      ) {
        await q(
          "update orders set status='cancelled' where business_id=$1 and id=$2",
          key,
        );
        if (o.bonus_spent)
          await q("select public.settle_order_bonus($1,$2,'refund')", key);
        await q(
          "update deliveries set status='cancelled' where business_id=$1 and order_id=$2",
          key,
        );
      } else insist(false);
      return await commit({ ok: true });
    }
    insist(
      binding?.enabled &&
        Object.keys(body).every((k) =>
          [
            "action",
            "id",
            "lines",
            "name",
            "phone",
            "address",
            "comment",
            "pay",
            "receive",
            "use",
            "stamp",
          ].includes(k),
        ),
    );
    const { business: b, app } = binding;
    const cookie = (k) => {
      const hits = (h.cookie || "")
        .split(/;\s*/)
        .filter((v) => v.startsWith(k + "="));
      insist(hits.length <= 1);
      return hits[0]?.slice(k.length + 1);
    };
    const auth = cookie("__Host-t43-storefront-" + app),
      key = "__Host-basket-" + app;
    let token = cookie(key);
    if (!token && action === "quote") {
      token = randomBytes(32).toString("hex");
      res.setHeader(
        "Set-Cookie",
        key +
          "=" +
          token +
          "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800",
      );
    }
    insist(/^[a-f0-9]{64}$/.test(token));
    await q(
      live
        ? "select * from tiyin_runtime_api.business_lock($1)"
        : "select tiyin_finance.lock_business($1)",
      [b],
    );
    const shop = await one(
      live
        ? "select * from tiyin_runtime_api.shop($1,$2)"
        : "select b.owner_id from businesses b join tiyin_apps.apps a on a.business_id=b.id where b.id=$1 and a.id=$2 and b.is_active and a.auth_enabled and not a.legacy and a.settings->'shop'='true' for share of a,b",
      [b, app],
    );
    insist(shop);
    let actor = null,
      client = null;
    if (auth !== undefined) {
      const { ctx } = await one(
        live
          ? "select * from tiyin_runtime_api.check_session($1,$2,$3)"
          : "select public.tiyin_auth43('check','storefront',$1,$2,$3,null,null,null) ctx",
        [b, app, createHash("sha256").update(auth).digest("hex")],
      );
      insist(ctx, "Войдите повторно через профиль");
      actor = ctx.actor;
      client = ctx.clientId;
    }
    const session = hash([app, token, id]);
    const fingerprint = hash([
      actor,
      body.lines,
      body.name,
      body.phone,
      body.address,
      body.comment,
      body.pay,
      body.receive,
      body.use,
      body.stamp,
    ]);
    const receipt = async () =>
      live
        ? (
            await one(
              "select tiyin_runtime_api.receipt($1,$2,$3,$4,$5) as item",
              [b, session, id, app, actor],
            )
          ).item
        : one(
            `select o.order_code,o.total_price,o.payment_status,o.status,o.bonus_spent,o.payment_method,o.delivery_method,cr.fingerprint
 from order_checkout_requests cr join orders o on o.id=cr.order_id and o.business_id=cr.business_id
 join tiyin_apps.order_origins src on src.order_id=o.id and src.business_id=o.business_id
 join order_guest_sessions s on s.token_hash=cr.session_hash and s.business_id=o.business_id
 join order_access_grants g on g.business_id=o.business_id and g.order_id=o.id and g.session_hash=s.token_hash
 where cr.business_id=$1 and cr.session_hash=$2 and cr.request_id=$3 and src.app_id=$4 and src.channel='pwa' and s.expires_at>now() and g.pwa_only and g.revoked_at is null and g.buyer_id is not distinct from $5`,
            [b, session, id, app, actor],
          );
    const prior = await receipt();
    if (!live && prior && action === "receipt") {
      insist(
        prior.payment_method === labels.kaspi &&
          prior.payment_status === "unpaid" &&
          ["new", "in_progress"].includes(prior.status),
      );
      const order = await one(
        "select o.* from orders o join order_checkout_requests cr on cr.order_id=o.id and cr.business_id=o.business_id where cr.business_id=$1 and cr.session_hash=$2 and cr.request_id=$3 for update of o",
        [b, session, id],
      );
      await providers(q, order, "receipt");
      prior.payment_status = "pending_review";
      delete prior.fingerprint;
      return await commit({ receipt: prior });
    }
    if (prior) {
      insist(
        action === "status" || prior.fingerprint === fingerprint,
        "Этот заказ уже подтверждён",
      );
      delete prior.fingerprint;
      return await commit({ receipt: prior });
    }
    if (action === "status") return await commit({ receipt: null });
    insist(["quote", "confirm"].includes(action));
    await q(
      blocks
        ? "select * from tiyin_runtime_api.blocks_products_lock($1,$2)"
        : live
        ? "select * from tiyin_runtime_api.products_lock($1,$2)"
        : "select p.id from products p join tiyin_apps.placements m on m.product_id=p.id and m.business_id=p.business_id where m.business_id=$1 and m.app_id=$2 for share of p,m",
      [b, app],
    );
    const cart = await checkCart(binding, body.lines, (bind) => load(bind, q));
    insist(
      cart?.items.length &&
        cart.total > 0 &&
        cart.total < 2e9 &&
        cart.items.every((p) => p.price !== undefined),
      "Проверьте доступность товаров",
    );
    if (!live) await q("set local role service_role");
    const { m } = await one(
      live
        ? "select * from tiyin_runtime_api.management($1,$2,$3)"
        : "select public.tiyin_apps_management($1,'management',$2,jsonb_build_object('business',$3::text)) m",
      [shop.owner_id, app, b],
    );
    if (!live) await q("reset role");
    const available = (s, defaults) =>
      Object.keys(Object.keys(s).length ? s : defaults).filter(
        (k) =>
          (s[k] ?? defaults[k]) === true &&
          (live
            ? (["cash", "pickup", "courier"].includes(k) ||
                (process.env.TIYIN_APPS_PAYMENTS === "1" &&
                  ["kaspi", "halyk", "freedom"].includes(k)) ||
                (process.env.TIYIN_APPS_YANDEX === "1" &&
                  k === "yandex" &&
                  m.caps.courier === "ready")) &&
              m.caps[k] === "ready"
            : ["test", "ready"].includes(m.caps[k])),
      );
    const channels = live
      ? (await one("select tiyin_runtime_api.channels($1,$2) as cfg", [b, app]))
          .cfg
      : null;
    const payments = available(m.payments, { cash: true }).filter(
        (k) => !live || k !== "kaspi" || channels.kaspi,
      ),
      methods = available(m.delivery, { pickup: true });
    const deliveryConfig = live && deliveryPoints && (methods.includes("pickup") || methods.includes("courier"))
      ? (await one("select tiyin_runtime_api.delivery_checkout_config($1,$2) cfg", [b, app])).cfg
      : null;
    const cfg = { ...m.defaults, ...m.delivery };
    const charge = (terms) => delivery({
      delivery_enabled: true,
      delivery_pricing_mode: terms.mode,
      delivery_fixed_price: terms.price,
      delivery_free_from: terms.free,
      delivery_min_order: terms.minimum,
    }, cart.total);
    const standard = charge(cfg);
    const own = methods.includes("courier") &&
      Object.values(courierTariffKeys).some(key => Object.hasOwn(m.delivery, key))
      ? charge(ownDeliveryTerms(m.defaults, m.delivery)) : null;
    const d = body.receive === "courier" && own ? own : standard;
    const loyalty = !!(
      client &&
      m.bonuses.bonuses &&
      m.caps.bonuses === "ready"
    );
    let balance = 0;
    if (loyalty) {
      const wallet = await one(
        live
          ? "select * from tiyin_runtime_api.wallet($1,$2,$3)"
          : "select tiyin_finance.balance(c,b.cashback_expire_days) balance from clients c join businesses b on b.id=c.business_id where c.business_id=$1 and c.id=$2 and c.user_id=$3 for update of c",
        [b, client, actor],
      );
      insist(wallet);
      balance = wallet.balance;
    }
    const stamp = hash([
      cart,
      actor,
      client,
      app,
      payments,
      methods,
      standard,
      ...(own ? [own] : []),
      ...(deliveryConfig ? [deliveryConfig] : []),
      balance,
      loyalty,
      m.revision,
      m.defaults.redeem,
      token,
      id,
    ]);
    if (action === "quote" || stamp !== body.stamp)
      return await commit({
        payments,
        methods,
        labels,
        total: cart.total,
        fee: standard.fee,
        min: standard.minOrderNotMet ? standard.minOrderAmount : 0,
        ...(own ? { courier: { fee: own.fee, min: own.minOrderNotMet ? own.minOrderAmount : 0 } } : {}),
        balance,
        limit: m.defaults.redeem ?? 50,
        stamp,
        changed: action === "confirm",
        pickup: deliveryConfig?.customerPickup ?? (cfg.address || m.defaults.pickup),
      });
    const { pay, receive, use } = body,
      name = clean(body.name, 80),
      phone = normalize(clean(body.phone, 24)),
      address = receive === "pickup" ? "" : clean(body.address, 300);
    insist(
      payments.includes(pay) &&
        methods.includes(receive) &&
        typeof use === "boolean" &&
        (!use || loyalty),
      "Способ недоступен",
    );
    insist(name && /^\+77\d{9}$/.test(phone), "Укажите имя и номер Казахстана");
    insist(
      receive === "pickup" || (address && !d.minOrderNotMet),
      "Уточните адрес или минимальную сумму",
    );
    const fee = receive === "pickup" ? 0 : d.fee;
    const online = ["halyk", "freedom"].includes(pay);
    const payload = {
      ...(live
        ? {
            checkout_requires_online: online,
            checkout_auto_assign:
              receive === "courier" && channels.auto === true,
            checkout_telegram_recipients:
              !online && pay !== "kaspi"
                ? recipients(channels.chat, channels.recipients)
                : [],
          }
        : {}),
      order_code: "PWA-" + randomUUID().slice(0, 8).toUpperCase(),
      client_name: name,
      client_phone: phone,
      client_id: client,
      items: cart.items.map(({stock,...line}) => line.variantId ? {...line,id:line.productId} : line),
      comment: clean(body.comment, 500),
      total_price: cart.total + fee,
      payment_method: labels[pay],
      payment_provider: pay === "manual" ? "cash" : pay,
      delivery_method: labels[receive],
      delivery_fee: fee,
      delivery_address: address,
      bonus_spent: 0,
      bonus_earned: 0,
      terms_accepted_at: new Date(),
      ...(loyalty ? { checkout_use_bonus: use } : {}),
    };
    await q(
      live
        ? "select * from tiyin_runtime_api.reserve_guest($1,$2)"
        : "insert into order_guest_sessions values($1,$2,now()+interval '7 days')",
      [b, session],
    );
    await q(
      live
        ? "select * from tiyin_runtime_api.reserve_scope($1,$2,$3,$4,$5)"
        : "insert into tiyin_apps.checkout_scopes(business_id,session_hash,app_id,channel,actor,loyalty) values($1,$2,$3,'pwa',$4,$5)",
      [b, session, app, actor, loyalty],
    );
    const [placed] = await q(
      live
        ? "select * from tiyin_runtime_api.place_order($1,$2,$3,$4,$5,$6,$7)"
        : "select * from tiyin_apps.place_order($1,$2,$3,$4,$5,$6,$7)",
      [b, session, id, fingerprint, payload, actor, app],
    );
    if (live && placed.created && actor && !client)
      await q("select tiyin_runtime_api.new_customer($1,$2,$3,$4)", [
        b,
        app,
        placed.id,
        actor,
      ]);
    if (!live && online) {
      const order = await one(
        "select * from orders where business_id=$1 and id=$2 for update",
        [b, placed.id],
      );
      await providers(q, order, "payment");
    }
    const saved = await receipt();
    insist(saved);
    delete saved.fingerprint;
    return await commit({ receipt: saved });
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
};
