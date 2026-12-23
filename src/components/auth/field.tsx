import { type InputHTMLAttributes, useId } from "react";
import { Input } from "@/components/ui/input";

export function Field({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; name: string }) {
  const id = useId();
  return (
    <div className="space-y-1 text-sm">
      <label htmlFor={id}>{label}</label>
      <Input id={id} {...props} />
      {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}
