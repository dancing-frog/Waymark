"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { Panel, Action, Logo } from "./ui/common";
import { Button } from "./ui/button";

export function Login({
  signup = false,
  enabled,
}: {
  signup?: boolean;
  enabled: boolean;
}) {
  const router = useRouter();
  const [message, showMessage] = useState(""),
    {
      register,
      handleSubmit,
      formState: { isSubmitting },
    } = useForm<{ name: string; email: string; password: string }>(),
    title = signup ? "Create account" : "Sign in";

  return (
    <div className="auth-page">
      <div className="auth-brand-side">
        <div className="relative z-10">
          <Logo inverted />
        </div>
        <div className="relative z-10 stack max-w-md my-auto py-12">
          <span className="mono text-[11px] uppercase tracking-[0.14em] text-[#f0836e]">
            Waymark Workbench
          </span>
          <h1
            className="!text-[#faf6f0] !leading-tight"
            style={{ fontSize: "clamp(30px, 2.8vw, 40px)" }}
          >
            Every retention touchpoint, measured against its true holdout.
          </h1>
          <p className="!text-[#b4aba0]">
            Rehearse nested audiences, timed journeys, and campaign economics in
            a deterministic environment before messaging real shoppers.
          </p>
          <div className="grid grid-cols-3 gap-3 pt-4">
            {[
              ["95% CI", "Wilson intervals"],
              ["0 Live", "Simulated delivery"],
              ["RBAC", "Workspace controls"],
            ].map(([value, caption]) => (
              <div
                key={value}
                className="rounded-xl border border-[#2f2a25] bg-[#1e1b18] p-3"
              >
                <b className="mono text-sm !text-[#faf6f0] block">{value}</b>
                <small className="!text-[#9c9288] text-[11px]">{caption}</small>
              </div>
            ))}
          </div>
        </div>
        <small className="relative z-10 mono !text-[#80776e]">
          Waymark · Synthetic commerce experimentation
        </small>
      </div>

      <main className="auth-form-side">
        <div className="max-w-md w-full mx-auto stack">
          <div className="mobile">
            <Logo />
          </div>
          <Panel title={title}>
            <form
              className="stack"
              onSubmit={handleSubmit(async (input) => {
                try {
                  const { email, password } = input;
                  const result = signup
                    ? await authClient.signUp.email({
                        name: input.name.trim(),
                        email,
                        password,
                      })
                    : await authClient.signIn.email({ email, password });
                  if (result.error)
                    return showMessage(
                      result.error.message || "Authentication failed",
                    );
                  if (signup && !(await authClient.getSession()).data)
                    return showMessage(
                      "Check your email to verify your account. Workspace membership is managed by an administrator.",
                    );
                  sessionStorage.removeItem("demo");
                  sessionStorage.removeItem("workspace");
                  router.push("/dashboard");
                } catch (e) {
                  showMessage(
                    e instanceof Error ? e.message : "Authentication failed",
                  );
                }
              })}
            >
              {signup && (
                <label>
                  Name
                  <input required autoComplete="name" {...register("name")} />
                </label>
              )}
              <label>
                Email
                <input type="email" required {...register("email")} />
              </label>
              <label>
                Password
                <input
                  type="password"
                  minLength={8}
                  required
                  {...register("password")}
                />
              </label>
              {!enabled && (
                <div className="surface-warm p-3.5 text-xs text-[#665e55]">
                  Account access requires Neon Auth and a PostgreSQL workspace.
                  Explore the local demo without credentials.
                </div>
              )}
              {message && (
                <p role="status" className="text-sm font-medium text-[#b42318]">
                  {message}
                </p>
              )}
              <Button disabled={isSubmitting || !enabled}>{title}</Button>
              <div className="row between pt-1">
                <Link
                  className="link text-sm"
                  href={signup ? "/login" : "/signup"}
                >
                  {signup
                    ? "Already have an account? Sign in"
                    : "Create an account"}
                </Link>
              </div>
              <Action to="/demo" secondary>
                Try Live Demo
              </Action>
            </form>
          </Panel>
        </div>
      </main>
    </div>
  );
}
