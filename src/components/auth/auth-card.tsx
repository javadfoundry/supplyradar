import type { ReactNode } from "react";

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
      <div className="space-y-4 rounded-lg border bg-card p-6">
        <h1 className="text-lg font-bold">{title}</h1>
        {children}
      </div>
    </main>
  );
}
