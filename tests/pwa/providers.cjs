// Only imported in the disposable PG harness. No network transport, tokens or redirect URLs escape.
const assert = require("node:assert/strict");
const fs = require("node:fs");
function load(file, imports, fetch) {
  const js = require("esbuild").transformSync(fs.readFileSync(file, "utf8"), {
    loader: "ts",
    format: "cjs",
  }).code;
  const mod = { exports: {} };
  new Function("module", "exports", "require", "fetch", "process", js)(
    mod,
    mod.exports,
    (k) => {
      if (k === "crypto" || k === "next/server") return require(k);
      if (!Object.hasOwn(imports, k))
        throw Error("Unbound test dependency " + k);
      return imports[k];
    },
    fetch ??
      (() => {
        throw Error("External network disabled");
      }),
    { env: {} },
  );
  return mod.exports;
}
module.exports = async function providers(q, order, mode) {
  assert.equal(process.env.PWA10, "1");
  const biz = order.business_id;
  const [shop] = await q("select * from businesses where id=$1", [biz]);
  const [payments] = await q(
    "select * from business_payment_secrets where business_id=$1",
    [biz],
  );
  const [shipping] = await q(
    "select * from business_delivery_secrets where business_id=$1",
    [biz],
  );
  const scope = {
    businesses: shop,
    orders: order,
    business_payment_secrets: payments,
    business_delivery_secrets: shipping,
  };
  const admin = {
    from(t) {
      let edit, insert;
      const matches = {};
      const build = {
        select() {
          return build;
        },
        eq(k, v) {
          matches[k] = v;
          return build;
        },
        in(k, list) {
          assert.ok(list.includes(scope[t][k]));
          return build;
        },
        not() {
          return build;
        },
        update(v) {
          edit = v;
          return build;
        },
        insert(v) {
          insert = v;
          return build;
        },
        async maybeSingle() {
          if (t === "deliveries")
            return {
              data: (
                await q(
                  "select * from deliveries where business_id=$1 and order_id=$2",
                  [biz, order.id],
                )
              )[0],
            };
          const data = scope[t];
          assert.ok(data);
          if (!Object.entries(matches).every(([k, v]) => data[k] === v))
            return { data: null };
          if (edit) {
            assert.equal(t, "orders");
            const [row] = await q(
              "update orders set payment_external_id=$1 where business_id=$2 and id=$3 and payment_external_id is not distinct from $4 and payment_status='unpaid' and status in ('new','in_progress') returning *",
              [
                edit.payment_external_id,
                biz,
                order.id,
                matches.payment_external_id,
              ],
            );
            if (!row) return { data: null };
            scope.orders = row;
            return { data: row };
          }
          return { data };
        },
        async single() {
          if (t === "deliveries") {
            if (!insert)
              return {
                data: (
                  await q(
                    "select * from deliveries where business_id=$1 and id=$2",
                    [biz, matches.id],
                  )
                )[0],
              };
            assert.equal(insert.order_id, order.id);
            assert.equal(insert.business_id, biz);
            const [row] = await q(
              "insert into deliveries(business_id,order_id,status) values($1,$2,$3) returning *",
              [biz, order.id, insert.status],
            );
            return { data: row };
          }
          assert.equal(t, "delivery_jobs");
          assert.equal(insert.job_type, "create_claim");
          // No job is handed to a real worker.
          return { data: null };
        },
      };
      return build;
    },
  };
  const common = {
    "@/lib/supabaseAdmin": { getSupabaseAdmin: () => admin },
    "@/lib/secretCrypto": { decryptSecret: (s) => s, encryptSecret: () => "" },
  };
  if (mode === "delivery") {
    assert.equal(shipping.yandex_test_mode, true);
    const geo = async () => ({ lat: 43.24, lng: 76.9 });
    const engine = load("lib/deliveryEngine.ts", {
      ...common,
      "@/lib/proPlan": load("lib/proPlan.ts", {}),
      "@/lib/kzGeo": { geocodeAddressInCity: geo },
      "@/lib/yandexDelivery": {
        estimateYandexDelivery: async () => ({ price: order.delivery_fee }),
      },
      "@/lib/telegramNotify": {},
    });
    await engine.dispatchCourierForOrder({
      businessId: biz,
      orderId: order.id,
    });
    return;
  }
  if (mode === "receipt") {
    assert.equal(order.payment_provider, "kaspi");
    assert.equal(order.payment_status, "unpaid");
    // Only a generated test document. Never collect a real receipt on the stand.
    const file = await require("sharp")(
      Buffer.from(
        '<svg width="420" height="230" xmlns="http://www.w3.org/2000/svg"><rect width="420" height="230" fill="white"/><text x="30" y="60" font-size="24">TEST · NOT A PAYMENT</text><text x="30" y="116" font-size="20">' +
          order.order_code +
          '</text><text x="30" y="165" font-size="20">' +
          order.total_price +
          " KZT</text></svg>",
      ),
    )
      .png()
      .toBuffer();
    const data = new FormData();
    data.set("file", new File([file], "test.png", { type: "image/png" }));
    data.set("orderId", order.id);
    data.set("orderCode", order.order_code);
    const storage = {
      from() {
        return {
          upload: async () => ({ error: null }),
          getPublicUrl: () => ({
            data: {
              publicUrl: "data:image/png;base64," + file.toString("base64"),
            },
          }),
        };
      },
    };
    const adapter = {
      storage,
      from(t) {
        if (t === "business_channels")
          return {
            select() {
              return this;
            },
            eq() {
              return this;
            },
            maybeSingle: async () => ({ data: null }),
          };
        const builder = admin.from(t);
        if (t === "orders")
          builder.update = (v) => ({
            eq: (k, id) => ({
              eq: (field, value) => {
                assert.equal(value, biz);
                return {
                  in: () => ({
                    in: () => ({
                      select: () => ({
                        single: async () => {
                          assert.equal(k, "id");
                          assert.equal(id, order.id);
                          const rows = await q(
                            "update orders set payment_status=$3,receipt_url=$4,receipt_uploaded_at=$5 where business_id=$1 and id=$2 and payment_status='unpaid' and status in ('new','in_progress') returning id",
                            [
                              biz,
                              id,
                              v.payment_status,
                              v.receipt_url,
                              v.receipt_uploaded_at,
                            ],
                          );
                          return { error: !rows.length };
                        },
                      }),
                    }),
                  }),
                };
              },
            }),
          });
        return builder;
      },
    };
    const handler = load("app/api/orders/receipt/route.ts", {
      "@/lib/appPayment.server": {
        verifiedPurchase: async (_req, _app, _intent, id, code) =>
          id === order.id && code === order.order_code ? biz : null,
      },
      "@/lib/supabaseAdmin": { getSupabaseAdmin: () => adapter },
      "@/lib/telegramNotify": { resolveOrderRecipientChatIds: () => [] },
    });
    assert.equal(
      (await handler.POST({ formData: async () => data })).status,
      200,
    );
    return;
  }
  const provider = order.payment_provider;
  assert.ok(["halyk", "freedom"].includes(provider));
  assert.equal(payments[provider + "_test_mode"], true);
  const access = load("lib/paymentAccess.ts", {
    "./supabaseAdmin": common["@/lib/supabaseAdmin"],
    "./orderAccess": {},
  });
  const route = load(
    "app/api/payments/" + provider + "/init/route.ts",
    {
      ...common,
      "@/lib/consumerHost": { consumerOrigin: () => null },
      "@/lib/paymentAccess": {
        claimAttempt: access.claimAttempt,
        // Already authorized inside the same transaction by the scoped checkout.
        payableOrder: async (_, body, k) =>
          k === provider &&
          body.orderId === order.id &&
          body.orderCode === order.order_code &&
          order.payment_status === "unpaid" &&
          order.total_price > 0
            ? order
            : null,
      },
    },
    async (url, options) => {
      const form = new URLSearchParams(options.body);
      if (provider === "halyk") {
        assert.equal(url, "https://testoauth.homebank.kz/epay2/oauth2/token");
        assert.equal(Number(form.get("amount")), order.total_price);
        return Response.json({ access_token: "isolated" });
      }
      assert.equal(url, "https://api.freedompay.kz/init_payment.php");
      assert.equal(Number(form.get("pg_amount")), order.total_price);
      return new Response(
        "<pg_status>ok</pg_status><pg_payment_id>test-" +
          order.id +
          "</pg_payment_id><pg_redirect_url>https://example.invalid/</pg_redirect_url>",
      );
    },
  );
  const result = await route.POST({
    headers: new Headers({ host: "example.invalid" }),
    json: async () => ({
      slug: shop.slug,
      orderId: order.id,
      orderCode: order.order_code,
    }),
  });
  assert.equal(result.status, 200);
};
