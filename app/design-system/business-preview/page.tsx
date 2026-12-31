import { notFound } from "next/navigation";
import { businessDestination } from "@/lib/tiyinOsRoutes";
import Dashboard from "@/app/dashboard/Dashboard";
import type { BusinessPreviewData } from "@/app/dashboard/Dashboard";

export default async function BusinessPreview({ searchParams }: { searchParams: Promise<{ state?: string; service?: string; from?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const business = {
    id: "demo-business", owner_id: "demo-owner", slug: "tamyr-demo", name: "Tamyr Studio",
    city: "Алматы", category: "Керамика и декор", tagline: "Керамика ручной работы",
    services_description: "", address: "пр. Абая, 44", working_hours: "10:00 – 19:00",
    phone: "+7 000 000 00 00", whatsapp: "", telegram: "", is_active: true,
    delivery_enabled: true, delivery_api_enabled: true, delivery_fixed_price: 1500,
    delivery_pricing_mode: "fixed", delivery_free_from: 20000, plan_tier: "pro",
    paid_until: "2099-01-01", kaspi_pay_link: "https://example.com/pay",
  } satisfies BusinessPreviewData["business"];
  const product = { id: "demo-product", business_id: business.id, name: "Чашка «Туман»", price: 6900, description: "", category: "Керамика", is_available: true };
  const examples = [
    { id: "demo-order-1", order_code: "DEMO-1048", status: "new", payment_status: "pending_review", total_price: 18500 },
    { id: "demo-order-2", order_code: "DEMO-1047", status: "in_progress", payment_status: "paid", total_price: 24900 },
    { id: "demo-order-3", order_code: "DEMO-1046", status: "done", payment_status: "paid", total_price: 9600 },
  ] as const;
  const receipt = "data:image/svg+xml," + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="white"/><g font-family="sans-serif" fill="#101114"><text x="24" y="40" font-size="16">Демонстрационный чек</text><text x="24" y="74" font-size="13">DEMO-1048 · Tamyr Studio</text><path d="M24 96H296" stroke="#eeeef0"/><text x="24" y="132" font-size="20">18 500 ₸</text></g></svg>',
  );
  const orders: BusinessPreviewData["orders"] = examples.map((order, index) => ({
    ...order,
    business_id: business.id, client_name: "Клиент " + (index + 1), client_phone: "+7 000 000 00 00",
    comment: "", items: [{ productId: product.id, name: product.name, price: product.price, quantity: 1 }],
    receipt_url: index === 0 ? receipt : undefined, payment_method: "kaspi", source: "web", created_at: new Date(Date.now() - index * 864e5).toISOString(),
  }));
  const traffic = {
    links: [{ id: "demo-link", label: "Instagram", code: "demo-instagram", created_at: new Date().toISOString() }],
    totalVisits: 54, directCount: 13, qrCount: 9, customCounts: { "demo-instagram": 32 },
  };
  const { state, service, from } = await searchParams;
  const creating = state === "create";
  if(state==="finance-empty") orders.length=0;
  if(state==="finance"){
    // Synthetic orders only on the opt-in development route.
    const amounts=[7900,14300,4600,11200,6700,9500,21300,9200,6200,16700,4900,6200,13500,21700,7400,12400,18200,10300,15400,6200,9200,7300,8400,13400,4000,7900,17000,11200,9400,10800,7100,14900,5500,8900,13800];
    amounts.forEach((total_price,i)=>{
      const payment_provider=["kaspi","halyk","freedom"][i%3];
      orders.push({...orders[2],id:"test-"+i,order_code:"TEST-"+i,total_price,
        source:i%4===1?"invoice":"web",payment_method:payment_provider,payment_provider,
        created_at:new Date(Date.now()-(i?i*86400000-60000:0)).toISOString()});
    });
  }
  if (state === "home") {
    orders[1] = { ...orders[1], total_price: 19700, created_at: new Date(Date.now() - 86_400_000).toISOString() };
    orders[2] = { ...orders[2], source: "invoice", total_price: 17465, created_at: new Date(Date.now() - 32 * 86_400_000).toISOString() };
  }
  return <Dashboard unified={from === "os-home"} publicHome={from === "os-home"} initialService={businessDestination(service)} ecosystemHref={from?.startsWith("os") ? "/design-system/tiyin-os" : undefined} key={creating ? "create" : "business"} preview={{ business: creating ? null : business, orders, traffic, products: [product], clients: orders.map(order => ({
    id: order.id, business_id: business.id, name: order.client_name, phone: order.client_phone,
    orders_count: 1, total_spent: order.total_price, last_order_at: order.created_at,
  })) }} />;
}
