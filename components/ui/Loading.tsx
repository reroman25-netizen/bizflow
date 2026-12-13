import { TiyinLogo } from "./TiyinLogo";

export function Loading({ label }: { label: string }) {
  return (
    <div className="ui-loading" role="status">
      <TiyinLogo variant="icon" size="lg" />
      <div aria-hidden />
      {label}
    </div>
  );
}
