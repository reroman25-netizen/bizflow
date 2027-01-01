import Dispatcher from "./Dispatcher";

export default async function TiyinDeliveryPage({ searchParams }: {
  searchParams: Promise<{ app?: string | string[] }>;
}) {
  const { app } = await searchParams;
  const initialApp = typeof app === "string" && /^[0-9a-f-]{36}$/i.test(app) ? app : "";
  return <Dispatcher initialApp={initialApp} />;
}
