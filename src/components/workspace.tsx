"use client";
import { Settings } from "./settings";
import { Insights } from "./insights";
import { Experiments } from "./experiments";
import dynamic from "next/dynamic";
const Analytics = dynamic(() => import("./analytics"), {
  ssr: false,
  loading: () => (
    <div className="h-72 bg-[#eae3d8] animate-pulse rounded-2xl" />
  ),
});
const Journeys = dynamic(() => import("./journeys"), { ssr: false });
import { Copilot } from "./copilot";
import { Templates } from "./templates";
import { Campaigns } from "./campaigns";
import { Segments } from "./segments";
import { useState, useMemo, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { ZodError } from "zod";
import { permitted } from "@/lib/permissions";
import { local, persist } from "@/lib/storage";
import { apply } from "@/lib/actions";
import { profiles } from "@/lib/customers";
import { type Store, money, date } from "@/lib/model";
import { Context } from "./context";
import { Shell, nav } from "./shell";
import { Customers } from "./customers";
import { Action } from "./ui/common";

const TOAST_DURATION_MS = 4000;

async function request(url: string, body?: unknown) {
  const res = await fetch("/api/" + url, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-type": "application/json",
      "X-Workspace": sessionStorage.getItem("workspace") ?? "",
    },
    body: JSON.stringify(body),
  });
  const result =
    res.body && res.headers.get("content-type") === "application/gzip"
      ? await new Response(
          res.body.pipeThrough(new DecompressionStream("gzip")),
        ).json()
      : await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}

export function Workspace({
  children,
  postgres,
  seed,
  settings,
}: {
  children: React.ReactNode;
  postgres: boolean;
  seed: number;
  settings: Store["settings"];
}) {
  const [db, update] = useState<Store>(),
    [demo, setDemo] = useState(true),
    [groq, enable] = useState(false),
    [role, setRole] = useState("OWNER"),
    [error, fail] = useState(""),
    [toast, setToast] = useState(""),
    busy = useRef(false),
    timer = useRef<number>(0),
    pathname = usePathname();

  useEffect(() => {
    let active = true;
    async function load() {
      if (new URLSearchParams(location.search).has("demo"))
        sessionStorage.setItem("demo", "1");
      const browser = !postgres || !!sessionStorage.getItem("demo");
      const result = browser
        ? { db: await local(seed, settings), role: "OWNER" }
        : await request("workspace");
      if (active) {
        setDemo(browser);
        enable(!!result.groq);
        setRole(result.role);
        update(result.db);
      }
    }
    load().catch((e) => fail(e.message));
    return () => {
      active = false;
    };
  }, [postgres, seed, settings]);

  const people = useMemo(() => (db ? profiles(db) : []), [db]);

  if (error)
    return (
      <div className="panel stack max-w-lg mx-auto my-12">
        <h2>Unable to open workspace</h2>
        <p>{error}</p>
        <div className="row">
          <Action to="/login">Sign in</Action>
          <Action to="/demo" secondary>
            Try Live Demo
          </Action>
        </div>
      </div>
    );

  if (!db)
    return (
      <div className="stack max-w-5xl mx-auto my-12 px-6 animate-pulse">
        <h2>Loading Waymark workspace…</h2>
        <div className="h-32 bg-[#e8e0d4] rounded-2xl" />
        <div className="h-96 bg-[#efe8dd] rounded-2xl" />
      </div>
    );

  function notify(message: string) {
    setToast(message);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(""), TOAST_DURATION_MS);
  }

  const save = async (type: string, input?: unknown, message = "Saved") => {
    if (busy.current) return false;
    if (!demo && !permitted(role, type, db.settings.approval)) {
      notify(
        "This action needs a different workspace role or administrator approval.",
      );
      return false;
    }
    busy.current = true;
    try {
      if (demo) {
        const next =
          type === "reset"
            ? { ...(await import("@/lib/seed")).seed(seed), settings }
            : structuredClone(db);
        if (type !== "reset") apply(next, type, input);
        next.revision = db.revision + 1;
        await persist(next);
        update(next);
      } else
        update(
          (
            await request("workspace", {
              type,
              input,
              revision: db.revision,
              confirm: type === "launch",
            })
          ).db,
        );
      notify(message);
      return true;
    } catch (e) {
      if (e instanceof ZodError) {
        const first = e.issues[0];
        notify(`${first.path.join(" · ") || "Input"}: ${first.message}`);
      } else
        notify(e instanceof Error ? e.message.slice(0, 300) : "Unable to save");
      return false;
    } finally {
      busy.current = false;
    }
  };

  const page = pathname.split("/")[2] ?? "",
    when = (at?: number, t = false) => date(at, db.settings.zone, t),
    cash = (v: number) => money(v, db.settings.currency);

  const links: [string, string][] = [
    ...nav.map(([, n, p]): [string, string] => [n, "/dashboard/" + p]),
    ...db.campaigns.map(
      (c) => [c.name, "/dashboard/campaigns/" + c.id] as [string, string],
    ),
    ...people.map(
      (c) =>
        [c.name + " · " + c.email, "/dashboard/customers/" + c.id] as [
          string,
          string,
        ],
    ),
  ];

  return (
    <Context.Provider
      value={{
        db,
        people,
        role,
        demo,
        groq,
        api: request,
        notify,
        save,
        cash,
        when,
      }}
    >
      <Shell
        name={db.settings.name}
        path={page}
        profile={demo ? "Demo user" : role}
        links={links}
        notice={
          <div className="stack">
            <div className="surface-warm p-3.5 row between">
              <span className="font-medium text-[#1c1917]">
                {db.jobs.filter((j) => j.status === "Pending").length} pending
                jobs
              </span>
              <span className="badge badge-neutral">
                {db.jobs.filter((j) => j.status === "Failed").length} failed
              </span>
            </div>
            {db.reminders?.map((r) => (
              <div
                key={r.id}
                className="row between surface-warm px-3.5 py-2.5 text-sm"
              >
                <span>
                  <b>{people.find((p) => p.id === r.customer)?.name}</b>:{" "}
                  {r.text}
                </span>
                <button
                  className="link text-xs"
                  onClick={() => save("dismissReminder", r.id)}
                >
                  Done
                </button>
              </div>
            ))}
            <p className="mono text-xs">
              Simulation clock: {when(db.now, true)}
            </p>
          </div>
        }
      >
        <div key={pathname} className="stack">
          {children}
        </div>
      </Shell>
      {toast && (
        <div
          role="status"
          className="fixed z-50 bottom-6 right-6 bg-[#161412] text-[#faf6f0] border border-[#352f29] px-4 py-3 rounded-xl shadow-xl max-w-[90vw] text-sm font-medium"
        >
          {toast}
        </div>
      )}
    </Context.Provider>
  );
}

export function WorkspacePage({ page, id }: { page: string; id?: string }) {
  switch (page) {
    case "customers":
      return <Customers id={id} />;
    case "segments":
      return <Segments id={id} />;
    case "campaigns":
      return <Campaigns id={id} />;
    case "copilot":
      return <Copilot />;
    case "automations":
      return <Journeys id={id} />;
    case "templates":
      return <Templates />;
    case "experiments":
      return <Experiments id={id} />;
    case "insights":
      return <Insights />;
    case "settings":
      return <Settings />;
    default:
      return <Analytics full={page === "analytics"} />;
  }
}
