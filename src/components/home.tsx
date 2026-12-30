"use client";
import {
  Sparkles,
  ArrowRight,
  LayoutDashboard,
  Workflow,
  ChartNoAxesCombined,
  Layers,
  FlaskConical,
  MessageCircle,
  ChevronRight,
  Menu,
  X,
  Compass,
} from "lucide-react";
import { useState } from "react";
import { motion } from "motion/react";
import Link from "next/link";
import { Logo, Action, Panel } from "@/components/ui/common";
import { Sidebar, Range, Create } from "@/components/shell";
import { Stats } from "@/components/stats";
import { tourStats } from "@/lib/preview";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme";

const MS_PER_DAY = 86_400_000;

function Preview() {
  const [range, setRange] = useState("Last 30 days"),
    [from, setFrom] = useState("2026-05-01"),
    [to, setTo] = useState("2026-05-14");

  const days =
    range === "Custom range"
      ? Math.max(1, 1 + (Date.parse(to) - Date.parse(from)) / MS_PER_DAY) || 1
      : parseInt(range.split(" ")[1]) || 1;

  return (
    <div className="preview-frame">
      <div className="preview-chrome">
        <div className="chrome-dots">
          <span />
          <span />
          <span />
        </div>
        <span>waymark.studio / loom-and-kiln</span>
        <span className="text-[#e86a50]">SIMULATION</span>
      </div>
      <div className="preview">
        <Sidebar />
        <div className="preview-body stack">
          <div className="row between">
            <h2>Overview</h2>
            <div className="row">
              <Range value={range} change={setRange} />
              <Create />
            </div>
          </div>
          {range === "Custom range" && (
            <div className="row">
              <input
                type="date"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
              <input
                type="date"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          )}
          <Stats stats={tourStats(days)} />
          <div className="preview-grid">
            <Panel
              title="Revenue overview"
              extra={<span className="legend">Net revenue</span>}
            >
              <svg viewBox="0 0 540 150" className="w-full">
                <defs>
                  <linearGradient id="waymarkArea" x2="0" y2="1">
                    <stop stopColor="#c2412d" stopOpacity=".28" />
                    <stop offset="1" stopColor="#c2412d" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {[18, 58, 98, 138].map((y, i) => (
                  <g key={y}>
                    <text
                      x="0"
                      y={y}
                      fontSize="10"
                      fill="#7c7369"
                      fontFamily="var(--font-mono)"
                    >
                      ₹{Math.round(((90 - i * 30) * days) / 30)}k
                    </text>
                    <path
                      d={`M44 ${y - 3}H540`}
                      stroke="#e6dfd4"
                      strokeDasharray="4"
                    />
                  </g>
                ))}
                <path
                  d="M44 121Q74 114 90 96T130 98 T182 82 T230 76 T286 61 T334 55 T392 43 T444 45 T496 30 T540 12V140H44"
                  fill="url(#waymarkArea)"
                />
                <path
                  d="M44 121Q74 114 90 96T130 98 T182 82 T230 76 T286 61 T334 55 T392 43 T444 45 T496 30 T540 12"
                  fill="none"
                  stroke="#c2412d"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                />
              </svg>
            </Panel>
            <Panel
              title={
                <span className="row">
                  <Sparkles className="text-[#c2412d]" />
                  AI insights
                </span>
              }
            >
              <Link
                href="/dashboard/copilot?goal=Recover%20abandoned%20carts"
                className="block surface-accent p-4 hover:border-[#d99b88]"
              >
                <b>Cart recovery opportunity</b>
                <p className="mt-1 text-xs">
                  Reach shoppers who left handcrafted ceramics in their cart
                  this week.
                </p>
                <span className="row link mt-3 text-xs">
                  Create campaign <ArrowRight />
                </span>
              </Link>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}

const capabilities = [
  [
    "01",
    "AI campaign copilot",
    "Translate plain commercial goals into auditable audience rules, discount guardrails, and editable channel copy.",
    Sparkles,
    "copilot",
  ],
  [
    "02",
    "Dynamic segmentation",
    "Combine nested AND/OR logic over cart value, RFM lifecycle stage, purchase cadence, and explicit consent.",
    Layers,
    "segments",
  ],
  [
    "03",
    "Visual journey canvas",
    "Design branching triggers, timed waits, and live eligibility rechecks on a versioned node canvas.",
    Workflow,
    "automations",
  ],
  [
    "04",
    "Holdout experiments",
    "Split eligible audiences against a silent control arm with Wilson intervals and incremental profit readouts.",
    FlaskConical,
    "experiments",
  ],
  [
    "05",
    "Contribution analytics",
    "Separate last-click attribution from causal lift after factoring COGS, discounts, refunds, and channel fees.",
    ChartNoAxesCombined,
    "analytics",
  ],
  [
    "06",
    "Channel template studio",
    "Author and preview variable-safe WhatsApp, Email, and SMS templates across languages and brand tones.",
    MessageCircle,
    "templates",
  ],
] as const;

type Sample = {
  channel: string;
  eligible: number;
  excluded: number;
  cost: string;
  a: string;
  b: string;
};

export default function Home({ samples }: { samples: Sample[] }) {
  const [channelIndex, setChannelIndex] = useState(0),
    [variant, setVariant] = useState<"a" | "b">("a"),
    [menuOpen, setMenuOpen] = useState(false);

  const sample = samples[channelIndex];

  return (
    <div className="landing">
      <div className="landing-header-wrap">
        <header>
          <Logo />
          <nav className={menuOpen ? "show" : ""}>
            {[
              ["Platform", "#features"],
              ["Journeys", "#automation"],
              ["Analytics", "#analytics"],
            ].map(([label, href]) => (
              <a key={label} onClick={() => setMenuOpen(false)} href={href}>
                {label}
              </a>
            ))}
          </nav>
          <div className="row">
            <ThemeToggle />
            <Link
              href="/login"
              className="desktop text-sm font-semibold text-[var(--color-muted)] hover:text-[var(--color-ink)]"
            >
              Sign in
            </Link>
            <Action to="/demo">
              Try Live Demo <ArrowRight />
            </Action>
            <button
              className="mobile header-icon-btn"
              aria-label="Menu"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X /> : <Menu />}
            </button>
          </div>
        </header>
      </div>

      <main>
        <div className="hero">
          <div aria-hidden="true" className="hero-grid-bg" />
          <div className="hero-inner">
            <motion.div
              initial={{ opacity: 0.85, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="intro"
            >
              <span className="eyebrow">
                <Compass />
                Holdout-first retention & experimentation studio
              </span>
              <h1>
                Prove every message
                <br />
                <em>before it ships.</em>
              </h1>
              <p>
                Rehearse targeting rules, multi-step customer journeys, and A/B
                holdouts against a virtual commerce ledger—so you know what
                truly creates profit.
              </p>
              <div className="row justify-center">
                <Action to="/demo">
                  Try Live Demo <ArrowRight />
                </Action>
                <Action to="/dashboard" secondary>
                  <LayoutDashboard />
                  Explore Dashboard
                </Action>
              </div>
              <div className="hero-pillars">
                <span>
                  <i />
                  Randomized control groups
                </span>
                <span>
                  <i />
                  Deterministic virtual clock
                </span>
                <span>
                  <i />
                  Strict consent & cap enforcement
                </span>
              </div>
            </motion.div>
            <Preview />
            <p className="text-center text-xs mt-5 mono">
              Interactive workspace preview · Synthetic catalog & ledger for
              Loom & Kiln
            </p>
          </div>
        </div>

        <section id="features">
          <span className="section-kicker">Workbench modules</span>
          <h2>From audience precision to causal economics</h2>
          <div className="grid gap-5 md:grid-cols-3">
            {capabilities.map(([index, name, text, Icon, path]) => (
              <Link
                id={path === "automations" ? "automation" : path}
                key={path}
                className="feature-card"
                href={"/dashboard/" + path}
              >
                <div className="row between">
                  <span className="feature-icon">
                    <Icon />
                  </span>
                  <span className="feature-index">{index}</span>
                </div>
                <h3 className="row between">
                  {name} <ChevronRight className="text-[#a5998c]" />
                </h3>
                <p className="text-sm">{text}</p>
              </Link>
            ))}
          </div>
        </section>

        <section className="sandbox-band">
          <div className="cols items-center">
            <div className="stack">
              <span className="section-kicker !text-left !m-0">
                Channel & consent sandbox · Loom & Kiln
              </span>
              <h2 className="!text-left !m-0">
                Simulate cart recovery across every channel
              </h2>
              <p>
                Inspect how channel consent, frequency caps, and per-send fees
                reshape an open-cart audience above ₹3,000 before committing a
                single send.
              </p>
              <div className="row">
                {samples.map((item, i) => (
                  <Button
                    variant={channelIndex === i ? "default" : "outline"}
                    key={item.channel}
                    onClick={() => setChannelIndex(i)}
                  >
                    {item.channel}
                  </Button>
                ))}
              </div>
              <div className="metric-grid">
                <div className="metric-cell">
                  <span>Eligible</span>
                  <b className="text-[#2f6b4f]">{sample.eligible}</b>
                </div>
                <div className="metric-cell">
                  <span>Excluded</span>
                  <b>{sample.excluded}</b>
                </div>
                <div className="metric-cell">
                  <span>Est. spend (10% holdout)</span>
                  <b>{sample.cost}</b>
                </div>
              </div>
            </div>
            <Panel
              title={sample.channel + " · Simulated"}
              extra={
                <div className="row">
                  {(["a", "b"] as const).map((key) => (
                    <Button
                      key={key}
                      variant={variant === key ? "default" : "outline"}
                      onClick={() => setVariant(key)}
                    >
                      Variant {key.toUpperCase()}
                    </Button>
                  ))}
                </div>
              }
            >
              <div className="surface-accent p-5 mb-4">
                <span className="mono text-[11px] uppercase tracking-wider text-[var(--badge-ink)] block mb-2">
                  Preview · Variant {variant.toUpperCase()}
                </span>
                <p className="text-[var(--color-ink)] font-medium">
                  {sample[variant]}
                </p>
              </div>
              <Link
                className="link"
                href={
                  "/dashboard/copilot?goal=" +
                  encodeURIComponent(
                    `${sample.channel} cart recovery above 3000 rupees with a 10% discount`,
                  )
                }
              >
                Customize in Copilot →
              </Link>
            </Panel>
          </div>
        </section>

        <section className="cta-dark-band">
          <span className="section-kicker !text-[#f0836e]">
            Zero setup required
          </span>
          <h2>Run your first controlled simulation</h2>
          <p>
            Open the browser sandbox preloaded with Loom & Kiln’s fictional
            shoppers, orders, and journey presets.
          </p>
          <Action to="/demo">
            Try Live Demo <ArrowRight />
          </Action>
        </section>
      </main>

      <footer>
        <Logo />
        <small className="desktop mono">
          Synthetic simulation environment · No real customer sends
        </small>
        <Link href="/login" className="link">
          Sign in
        </Link>
      </footer>
    </div>
  );
}
