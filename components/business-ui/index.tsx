import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export function Card({ children }: { children: ReactNode }) {
  return <section className="tb-card">{children}</section>;
}

export function PrimaryButton({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`tb-primary ${className}`} />;
}

type MenuRowProps = {
  icon: ReactNode;
  title: string;
  description?: string;
  count?: number;
} & ({ onClick: () => void; href?: never } | { href: string; onClick?: never });

export function MenuRow({ icon, title, description, count, ...action }: MenuRowProps) {
  const content = <>
    <span className="tb-icon">{icon}</span>
    <span className="tb-grow"><strong>{title}</strong>{description && <span className="tb-muted block">{description}</span>}</span>
    {count !== undefined && <strong className="ui-count">{count}</strong>}
    <ChevronRight aria-hidden="true" className="tb-chevron" />
  </>;
  return action.href !== undefined
    ? <Link className="tb-link tb-row" href={action.href}>{content}</Link>
    : <button type="button" className="tb-link tb-row" onClick={action.onClick}>{content}</button>;
}

export function Metrics({ items }: { items: { value: ReactNode; label: string }[] }) {
  return <div className="tb-metrics">{items.map(({ label, value }) => <span key={label}>
    <strong>{value}</strong><span className="tb-muted">{label}</span>
  </span>)}</div>;
}
