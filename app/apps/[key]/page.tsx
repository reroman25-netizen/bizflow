import Client from "./Client";
import { notFound } from "next/navigation";
type Props = { params: Promise<{ key: string }> };
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: Props) {
  const { key } = await params;
  return {
    manifest: "/apps/" + key + "/manifest.webmanifest",
    icons: { apple: "/apps/" + key + "/192.png" },
    robots: { index: false, follow: false },
    referrer: "no-referrer" as const,
  };
}
export default async function Page({ params }: Props) {
  if (
    process.env.NEXT_PUBLIC_TIYIN_APPS !== "1" ||
    !/^([a-f0-9]{8}-([a-f0-9]{4}-){3}[a-f0-9]{12})$/.test((await params).key)
  )
    notFound();
  return <Client />;
}
