"use client";

import { Search } from "lucide-react";
import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

type FieldState = { label: string; error?: string; loading?: boolean };

function Field({
  id, label, error, children,
}: FieldState & { id: string; children: ReactNode }) {
  return (
    <div className="ui-studio-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <small id={id + "-error"}>{error}</small>}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & FieldState;

export function Input({ label, error, loading, id, className = "", ...props }: InputProps) {
  const generated = useId();
  const control = id ?? generated;
  return (
    <Field id={control} label={label} error={error}>
      <input {...props} id={control} className={"ui-studio-control " + className}
        disabled={props.disabled || loading} aria-busy={loading}
        aria-invalid={!!error} aria-describedby={error ? control + "-error" : props["aria-describedby"]} />
    </Field>
  );
}

export function SearchInput(props: InputProps) {
  return (
    <div className="ui-studio-search">
      <Search size={20} aria-hidden />
      <Input {...props} type="search" />
    </div>
  );
}

export function Textarea({ label, error, loading, id, className = "", ...props }:
  TextareaHTMLAttributes<HTMLTextAreaElement> & FieldState) {
  const generated = useId();
  const control = id ?? generated;
  return (
    <Field id={control} label={label} error={error}>
      <textarea {...props} id={control} className={"ui-studio-control " + className}
        disabled={props.disabled || loading} aria-busy={loading}
        aria-invalid={!!error} aria-describedby={error ? control + "-error" : props["aria-describedby"]} />
    </Field>
  );
}

export function Select({ label, error, loading, id, className = "", children, ...props }:
  SelectHTMLAttributes<HTMLSelectElement> & FieldState) {
  const generated = useId();
  const control = id ?? generated;
  return (
    <Field id={control} label={label} error={error}>
      <select {...props} id={control} className={"ui-studio-control " + className}
        disabled={props.disabled || loading} aria-busy={loading}
        aria-invalid={!!error} aria-describedby={error ? control + "-error" : props["aria-describedby"]}>
        {children}
      </select>
    </Field>
  );
}

function Choice({ label, error, loading, kind, ...props }:
  InputProps & { kind: "checkbox" | "radio" | "switch" }) {
  const id = useId();
  return (
    <label className="ui-studio-choice">
      <input {...props} type={kind === "radio" ? "radio" : "checkbox"}
        role={kind === "switch" ? "switch" : undefined} data-choice={kind}
        disabled={props.disabled || loading} aria-busy={loading} aria-invalid={!!error}
        aria-describedby={error ? id : props["aria-describedby"]} />
      <span>{label} {error && <small id={id}>{error}</small>}</span>
    </label>
  );
}
export function Checkbox(props: InputProps) { return <Choice {...props} kind="checkbox" />; }
export function Radio(props: InputProps) { return <Choice {...props} kind="radio" />; }
export function Switch(props: InputProps) { return <Choice {...props} kind="switch" />; }
