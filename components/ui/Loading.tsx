import { TiyinLogo } from "./TiyinLogo";

export function Loading({ label, variant }: {
  label: string; variant?: "skeleton" | "pulse" | "spinner";
}) {
  if (variant) return (
    <div className="ui-studio-loading" data-variant={variant} role="status" aria-label={label}>
      <span /><span /><span />
    </div>
  );
  return (
    <div className="ui-loading" role="status">
      <TiyinLogo variant="icon" size="lg" />
      <div aria-hidden />
      {label}
    </div>
  );
}
