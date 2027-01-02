import { notFound } from "next/navigation";
import { TelegramWorkspace, type TelegramDemo } from "@/app/business/telegram/TelegramWorkspace";
import "@/app/dashboard/inbox.css";

export const dynamic = "force-dynamic";

const demo: TelegramDemo = {
  shops: [
    { id: "titan-preview", businessId: "test-business", name: "Titan", botId: 1, username: "TitanDemoBot" },
    { id: "auto-preview", businessId: "test-business", name: "Auto" },
  ],
  products: [{ id: "fixture-product", name: "Моторное масло 5W-40", price: 18000, description: "Канистра · 4 л" }],
  overview: {
    destinations: [{ id: "fixture-channel", kind: "channel", title: "Новости Titan" },
      { id: "fixture-group", kind: "group", title: "Клуб Titan" }],
    enabled: true, audience: 8, reachable: 12, miniApp: true, invite: "",
    history: [{ id: "fixture-publication", title: "Новое поступление", date: "2027-01-01T10:00:00Z",
      expanded: true, cancelled: false, audience: true, counts: { sent: 8 },
      destinations: [{ id: "fixture-channel", kind: "channel", title: "Новости Titan", state: "sent" }] }],
  },
};

export default function Page() {
  if (process.env.TIYIN_TELEGRAM_PREVIEW !== "1") notFound();
  return <TelegramWorkspace enabled compose={false} demo={demo} />;
}
