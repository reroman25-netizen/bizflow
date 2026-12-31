import { notFound } from "next/navigation";
import BusinessPreview from "../business-preview/page";

export default async function Page({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { state } = await searchParams;
  return <BusinessPreview searchParams={Promise.resolve({ state: state === "create" ? "create" : "home", from: "os-home" })} />;
}
