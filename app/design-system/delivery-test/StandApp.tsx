"use client";

import { DeliveryAppOverview } from "@/app/dashboard/DeliveryAppOverview";

export default function StandApp({ business, app, token }: { business: string; app: string; token: string }) {
  return <div className="tiyin-business tb-shell">
    <main className="tb-stack mx-auto max-w-xl p-4">
      <p className="tb-preview-label">Изолированный стенд · управление витриной</p>
      <DeliveryAppOverview business={business} id={app} accessToken={token} lock={() => {}} />
      <a className="tb-link" href={"/design-system/delivery-test?app=" + encodeURIComponent(app)}>Диспетчерская витрины</a>
    </main>
  </div>;
}
