import { notFound } from "next/navigation";
import { Home } from "@/app/business/os/Home";

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { state } = await searchParams;
  return <Home preview={state === "create" ? { state: "empty" } : { state: "ready", name: "Tamyr Studio" }} />;
}
