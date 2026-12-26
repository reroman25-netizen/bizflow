import { Card } from "./Card";
import { Button } from "./Button";
import type { ReactNode } from "react";

type TileProps = {
  title: string;
  detail?: string;
  media?: ReactNode;
  children?: ReactNode;
  layout?: "grid" | "vertical" | "horizontal" | "banner" | "compact";
  ratio?: "4/3" | "1/1" | "16/9";
  onClick?: () => void;
};

function Tile({ title, detail, media, children, layout = "grid", ratio = "4/3", onClick }: TileProps) {
  return (
    <Card padding="none" className="ui-studio-tile" data-layout={layout} interactive={!!onClick}>
      {media && <div className="ui-studio-tile-media" style={{ aspectRatio: ratio }}>{media}</div>}
      <div className="ui-studio-tile-body">
        {onClick
          ? <button type="button" className="ui-studio-tile-title" onClick={onClick}>{title}</button>
          : <strong>{title}</strong>}
        {detail && <small>{detail}</small>}
        {children}
      </div>
    </Card>
  );
}
export function ProductCard(props: TileProps) { return <Tile {...props} />; }
export function ServiceCard(props: TileProps) { return <Tile layout="vertical" {...props} />; }
export function CompanyCard(props: TileProps) { return <Tile layout="banner" ratio="16/9" {...props} />; }
export function ModuleCard(props: TileProps) { return <Tile layout="horizontal" {...props} />; }
export function MetricCard(props: TileProps) { return <Tile layout="compact" {...props} />; }

export function Header({ children, action, variant = "page" }: {
  children: ReactNode; action?: ReactNode; variant?: "brand" | "page" | "action" | "store";
}) {
  return <header className="ui-studio-header" data-variant={variant}><span>{children}</span>{action}</header>;
}

export function Tabs<T extends string>({ items, value, onChange, variant = "underline", label }: {
  items: readonly { id: T; label: string }[]; value: T;
  onChange: (id: T) => void; variant?: "underline" | "solid" | "pill"; label: string;
}) {
  return (
    <div className="ui-studio-tabs" data-variant={variant} role="group" aria-label={label}>
      {items.map(item => <button type="button" key={item.id} aria-pressed={value === item.id}
        onClick={() => onChange(item.id)}>{item.label}</button>)}
    </div>
  );
}

export function EmptyState({ title, description, icon, retry }: {
  title: string; description?: string; icon?: ReactNode; retry?: () => void;
}) {
  return (
    <div className="ui-studio-state">
      {icon && <span aria-hidden>{icon}</span>}
      <strong>{title}</strong>
      {description && <small>{description}</small>}
      {retry && <Button type="button" variant="secondary" onClick={retry}>Повторить</Button>}
    </div>
  );
}

export function ErrorState(props: Parameters<typeof EmptyState>[0]) {
  return <div role="alert"><EmptyState {...props} /></div>;
}

export function OfflineBanner({ children }: { children: ReactNode }) {
  return <div role="status" className="ui-studio-offline">{children}</div>;
}

export function Progress({ value, label }: { value: number; label: string }) {
  return <progress className="ui-studio-progress" value={value} max={100} aria-label={label} />;
}
