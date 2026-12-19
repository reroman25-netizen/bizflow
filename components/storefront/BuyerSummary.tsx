import type { ReactNode } from "react";
import { UserRound, ChevronRight, Gift } from "lucide-react";
import { formatKZT } from "@/lib/format";
export function BuyerHeading({
  name,
  signedIn,
}: {
  name: string;
  signedIn: boolean;
}) {
  return (
    <>
      {" "}
      <div className="buyer-avatar">
        {name ? name[0].toUpperCase() : <UserRound size={36} />}
      </div>
      <h1>{signedIn ? name || "Мой профиль" : "Добро пожаловать!"}</h1>
    </>
  );
}
export function BuyerBalance({
  balance,
  loading,
  onClick,
  children,
}: {
  balance: number;
  loading?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className="buyer-balance" onClick={onClick}>
      <span className="flex items-center gap-2">
        <Gift size={17} /> Мои бонусы{" "}
        {onClick && <ChevronRight className="ml-auto" size={17} />}
      </span>
      <strong>{loading ? "…" : formatKZT(balance)}</strong>
      {children}
    </Tag>
  );
}
