import { Logo, Action } from "@/components/ui/common";

export default function NotFound() {
  return (
    <main className="min-h-dvh flex items-center justify-center px-6 py-16">
      <div className="panel stack max-w-md w-full text-center items-center">
        <Logo />
        <span className="badge badge-neutral mono">404</span>
        <h1>Page not found</h1>
        <p className="text-sm">
          The page or workspace record you requested does not exist or has been
          removed.
        </p>
        <div className="row justify-center pt-2">
          <Action to="/dashboard">Open Dashboard</Action>
          <Action to="/" secondary>
            Back to Home
          </Action>
        </div>
      </div>
    </main>
  );
}
