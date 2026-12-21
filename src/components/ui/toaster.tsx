"use client";

import { Toaster as Sonner } from "sonner";

/** App-wide toast host. RTL-aware. Trigger with `toast()` from "sonner". */
export function Toaster() {
  return <Sonner dir="rtl" position="bottom-left" richColors closeButton />;
}
