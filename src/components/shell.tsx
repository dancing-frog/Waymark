"use client";
import {
  LayoutDashboard,
  Megaphone,
  Sparkles,
  Users,
  Layers,
  Workflow,
  Files,
  FlaskConical,
  ChartColumn,
  Lightbulb,
  Settings,
  PanelLeft,
  ChevronsUpDown,
  Store,
  Search,
  Bell,
  Plus,
  Menu,
  X,
  CalendarDays,
  ChevronDown,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Logo, Action } from "./ui/common";
import { ThemeToggle } from "./theme";

export const nav = [
  ["Command", "Overview", "", LayoutDashboard],
  ["", "Campaigns", "campaigns", Megaphone],
  ["", "AI Copilot", "copilot", Sparkles],
  ["Directory", "Customers", "customers", Users],
  ["", "Segments", "segments", Layers],
  ["Orchestration", "Automations", "automations", Workflow],
  ["", "Templates", "templates", Files],
  ["Intelligence", "Experiments", "experiments", FlaskConical],
  ["", "Analytics", "analytics", ChartColumn],
  ["", "AI Insights", "insights", Lightbulb],
  ["", "Settings", "settings", Settings],
] as const;

export function Sidebar({
  name = "Loom & Kiln",
  path = "",
  close,
  profile = "Demo user",
}: {
  name?: string;
  path?: string;
  close?: () => void;
  profile?: string;
}) {
  return (
    <aside>
      <div className="row between">
        <Logo inverted />
        {close && (
          <button
            className="mobile text-[#c2b8ac] hover:text-white p-1"
            onClick={close}
            aria-label="Close"
          >
            <X />
          </button>
        )}
      </div>
      <Link className="shop" href="/dashboard/settings" onClick={close}>
        <span className="shop-icon">
          <Store />
        </span>
        <span className="truncate">{name}</span>
        <ChevronsUpDown className="ml-auto text-[#8a8076]" />
      </Link>
      {nav.map(([group, text, key, Icon]) => (
        <div key={text} className={key === "settings" ? "mt-auto pt-6" : ""}>
          {group && <small>{group}</small>}
          <Link
            className={"nav " + (path === key ? "active" : "")}
            href={"/dashboard/" + key}
            onClick={close}
          >
            <Icon />
            {text}
          </Link>
        </div>
      ))}
      <Link
        className="nav sidebar-footer"
        href="/dashboard/settings"
        onClick={close}
      >
        <b className="avatar">{profile.slice(0, 2).toUpperCase()}</b>
        <span className="truncate">{profile}</span>
      </Link>
    </aside>
  );
}

export function Range({
  value,
  change,
}: {
  value: string;
  change: (s: string) => void;
}) {
  return (
    <div className="datepick">
      <CalendarDays />
      {value}
      <ChevronDown />
      <select
        aria-label="Date range"
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {[
          "Today",
          "Last 7 days",
          "Last 30 days",
          "Last 90 days",
          "Custom range",
        ].map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </div>
  );
}

export function Create() {
  return (
    <Action to="/dashboard/campaigns/new">
      <Plus />
      Create campaign
    </Action>
  );
}

export function Shell({
  name,
  path,
  children,
  links,
  notice,
  profile,
  hasAlert = false,
}: {
  name: string;
  path: string;
  children: ReactNode;
  links: [string, string][];
  notice: ReactNode;
  profile: string;
  hasAlert?: boolean;
}) {
  const router = useRouter(),
    [sidebarToggled, setSidebarToggled] = useState(false),
    [activeModal, setActiveModal] = useState(""),
    [searchQuery, setSearchQuery] = useState(""),
    [selectedIndex, setSelectedIndex] = useState(0);

  const activeSection = nav.find((item) => item[2] === path)?.[1] ?? "Overview";

  const filteredLinks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return links
      .filter(([label]) => !query || label.toLowerCase().includes(query))
      .slice(0, 10);
  }, [links, searchQuery]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchQuery("");
        setSelectedIndex(0);
        setActiveModal((current) => (current === "Search" ? "" : "Search"));
      } else if (e.key === "Escape") {
        setActiveModal("");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className={"shell " + (sidebarToggled ? "collapsed" : "")}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[var(--color-primary)] focus:px-3.5 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to content
      </a>
      <Sidebar
        name={name}
        profile={profile}
        path={path}
        close={() => setSidebarToggled(false)}
      />
      <div className="min-w-0 flex-1 flex flex-col">
        <header>
          <button
            className="header-icon-btn"
            aria-label="Toggle navigation"
            onClick={() => setSidebarToggled(!sidebarToggled)}
          >
            <Menu className="mobile" />
            <PanelLeft className="desktop" />
          </button>
          <div className="desktop row gap-2 text-xs">
            <span className="font-semibold text-[var(--color-ink)]">{name}</span>
            <span className="text-[var(--color-muted)] opacity-60">/</span>
            <span className="font-medium text-[var(--color-muted)]">{activeSection}</span>
          </div>
          <div className="flex-1" />
          <button
            className="header-search-btn"
            onClick={() => {
              setSearchQuery("");
              setSelectedIndex(0);
              setActiveModal("Search");
            }}
            aria-label="Global search"
          >
            <Search />
            <span className="desktop">Search</span>
            <span className="desktop kbd-hint">⌘K</span>
          </button>
          <ThemeToggle />
          <button
            aria-label="Notifications"
            className="header-icon-btn"
            onClick={() => setActiveModal("Notifications")}
          >
            <Bell />
            {hasAlert && (
              <i className="absolute right-1.5 top-1.5 rounded-full size-2 bg-[var(--color-primary)]" />
            )}
          </button>
          <span className="badge">
            <i className="size-1.5 rounded-full bg-[var(--color-primary)]" />
            {profile === "Demo user" ? "Demo · " : ""}Simulated
          </span>
          <Link href="/dashboard/settings" className="avatar">
            {profile.slice(0, 2).toUpperCase()}
          </Link>
        </header>
        {activeModal && (
          <div className="overlay" onClick={() => setActiveModal("")}>
            <div
              className="panel stack"
              role="dialog"
              aria-modal="true"
              aria-label={activeModal}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="row between">
                <h2>{activeModal}</h2>
                <button
                  className="header-icon-btn"
                  aria-label="Close dialog"
                  onClick={() => setActiveModal("")}
                >
                  <X />
                </button>
              </div>
              {activeModal === "Search" ? (
                <>
                  <input
                    autoFocus
                    placeholder="Jump to pages, customers, or campaigns…"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSelectedIndex(0);
                    }}
                    onKeyDown={(e) => {
                      if (!filteredLinks.length) return;
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setSelectedIndex((i) => (i + 1) % filteredLinks.length);
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setSelectedIndex(
                          (i) =>
                            (i - 1 + filteredLinks.length) %
                            filteredLinks.length,
                        );
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        const target =
                          filteredLinks[selectedIndex] ?? filteredLinks[0];
                        if (target) {
                          setActiveModal("");
                          router.push(target[1]);
                        }
                      }
                    }}
                  />
                  <div className="flex flex-col gap-1">
                    {filteredLinks.map(([label, href], i) => (
                      <Link
                        className={
                          "link rounded-lg px-3 py-2 hover:bg-[var(--ghost-hover)] hover:no-underline" +
                          (i === selectedIndex ? " bg-[var(--ghost-hover)]" : "")
                        }
                        key={href}
                        href={href}
                        onMouseEnter={() => setSelectedIndex(i)}
                        onClick={() => setActiveModal("")}
                      >
                        {label}
                      </Link>
                    ))}
                    {!filteredLinks.length && (
                      <p className="px-3 py-4 text-xs text-center">
                        No matching pages, campaigns, or customers.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                notice
              )}
            </div>
          </div>
        )}
        <main id="main-content" className="workspace stack w-full">
          {children}
        </main>
      </div>
    </div>
  );
}
