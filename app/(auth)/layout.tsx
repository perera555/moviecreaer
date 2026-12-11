import { Logo } from "@/src/components/ui";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="mb-8">
        <Logo />
      </div>
      <main className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 sm:p-8">{children}</main>
    </div>
  );
}
