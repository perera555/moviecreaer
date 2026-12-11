import { ButtonLink } from "@/src/components/ui";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
      <p className="font-mono text-sm text-muted">404</p>
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="max-w-md text-muted">The page you are looking for does not exist, or you do not have access to it.</p>
      <ButtonLink href="/" variant="secondary">
        Go home
      </ButtonLink>
    </main>
  );
}
