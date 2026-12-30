"use client";
import { matches } from "@/lib/segments";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { categories, strategies, type Profile } from "@/lib/customers";
import { channels, find } from "@/lib/model";
import { Panel, Select, Table, Action } from "./ui/common";
import { Button } from "./ui/button";
import { InfoTooltip } from "./ui/tooltip";
import { useWorkspace } from "./context";

const RFM_STAGE_RULES = [
  "R, F and M are all at least 4.",
  "R ≥ 3 and F ≥ 4, outside Champions.",
  "R ≥ 3 and F = 3.",
  "R = 5 and F ≤ 2.",
  "R is 3 or 4 and F ≤ 2.",
  "R = 2 and F ≥ 3.",
  "R = 2 and F ≤ 2.",
  "R = 1 with a previous purchase.",
  "No completed orders.",
] as const;

function customerStatusBadge(c: Profile) {
  if (c.suppressed)
    return <span className="badge badge-danger">Suppressed</span>;
  if (c.consent.length)
    return <span className="badge badge-olive">Subscribed</span>;
  return <span className="badge badge-ochre">Opted out</span>;
}

export function Customers({ id }: { id?: string }) {
  const { people, cash, when, db } = useWorkspace(),
    [stage, setStage] = useState("All customers"),
    [channel, setChannel] = useState("Any consent"),
    [sort, setSort] = useState("Recent activity");

  const rows = useMemo(
    () =>
      people
        .filter(
          (c) =>
            (stage === "All customers" || c.stage === stage) &&
            (channel === "Any consent" ||
              (channel === "No consent"
                ? !c.consent.length
                : c.consent.some((x) => x === channel))),
        )
        .sort((a, b) =>
          sort === "Recent activity"
            ? b.active - a.active
            : sort === "Highest spend"
              ? b.spend - a.spend
              : b.count - a.count,
        ),
    [people, stage, channel, sort],
  );

  const rfmRows = useMemo(() => {
    const byStage = new Map<string, Profile[]>();
    const priorCounts = new Map<string, number>();
    for (const person of people) {
      const bucket = byStage.get(person.stage);
      if (bucket) bucket.push(person);
      else byStage.set(person.stage, [person]);
      priorCounts.set(person.prior, (priorCounts.get(person.prior) ?? 0) + 1);
    }
    return categories.map((name, i) => {
      const list = byStage.get(name) ?? [];
      let revenue = 0,
        frequencySum = 0;
      for (const person of list) {
        revenue += person.monetary;
        frequencySum += person.frequency;
      }
      return {
        name,
        i,
        count: list.length,
        movement: list.length - (priorCounts.get(name) ?? 0),
        revenue,
        aov: revenue / (frequencySum || 1),
        frequency: (frequencySum / (list.length || 1)).toFixed(2),
      };
    });
  }, [people]);

  if (id) {
    const customer = people.find((p) => p.id === id);
    return customer ? <Customer c={customer} /> : <p>Customer not found</p>;
  }

  return (
    <>
      <div>
        <h1>Customers</h1>
        <p className="text-xs mt-1">
          Directory of fictional profiles, channel permissions, and RFM cohorts
        </p>
      </div>
      <Panel
        title={`${rows.length.toLocaleString()} customers`}
        extra={
          <div className="row">
            <Select
              label="Lifecycle"
              options={["All customers", ...categories]}
              value={stage}
              onChange={setStage}
            />
            <Select
              label="Channel"
              options={["Any consent", ...channels, "No consent"]}
              value={channel}
              onChange={setChannel}
            />
            <Select
              label="Sort by"
              options={["Recent activity", "Highest spend", "Most purchases"]}
              value={sort}
              onChange={setSort}
            />
          </div>
        }
      >
        <Table
          items={rows}
          rowKey={(c) => c.id}
          search={(c) =>
            [c.name, c.city, c.email, c.phone, ...c.tags].join(" ")
          }
          sortBy={{
            Customer: (c) => c.name,
            Status: (c) =>
              c.suppressed ? 0 : c.consent.length ? 2 : 1,
            Lifecycle: (c) => c.stage,
            Orders: (c) => c.count,
            Lifetime: (c) => c.spend,
            "Last active": (c) => c.active,
            Language: (c) => c.language,
          }}
          columns={{
            Customer: (c) => (
              <Link className="link" href={"/dashboard/customers/" + c.id}>
                {c.name}
                <p className="text-xs font-normal">{c.email}</p>
              </Link>
            ),
            Status: (c) => customerStatusBadge(c),
            Lifecycle: (c) => c.stage,
            Orders: (c) => c.count,
            Lifetime: (c) => cash(c.spend),
            "Last active": (c) => when(c.active),
            Language: (c) => c.language,
            Consent: (c) => c.consent.join(", ") || "—",
            Tags: (c) => c.tags.join(", ") || "—",
          }}
        />
      </Panel>
      <Panel title="RFM analysis">
        <p className="mb-4 text-xs">
          Recency in days, purchase frequency and net spend over{" "}
          {db.settings.rfm} days.{" "}
          <InfoTooltip
            content={`Gain a recency point for each cutoff met or beaten in days: ${db.settings.thresholds[0].join(", ")}. Gain frequency and monetary points for reaching ${db.settings.thresholds[1].join(", ")} purchases and ${db.settings.thresholds[2].join(", ")} ${db.settings.currency} respectively.`}
          >
            <span
              tabIndex={0}
              className="underline decoration-dotted underline-offset-4 cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] rounded-sm"
            >
              Scores range from 1 to 5.
            </span>
          </InfoTooltip>{" "}
          Movement compares membership with 30 days ago.
        </p>
        <Table
          items={rfmRows}
          rowKey={(r) => r.name}
          sortBy={{
            Stage: (r) => r.i,
            Customers: (r) => r.count,
            Movement: (r) => r.movement,
            Revenue: (r) => r.revenue,
            AOV: (r) => r.aov,
            Frequency: (r) => Number(r.frequency),
          }}
          columns={{
            Stage: (r) => (
              <InfoTooltip content={RFM_STAGE_RULES[r.i]}>
                <span
                  tabIndex={0}
                  className="underline decoration-dotted underline-offset-4 cursor-help focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] rounded-sm"
                >
                  {r.name}
                </span>
              </InfoTooltip>
            ),
            Customers: (r) => r.count,
            Movement: (r) => r.movement,
            Revenue: (r) => cash(r.revenue),
            AOV: (r) => cash(r.aov),
            Frequency: (r) => r.frequency,
            Strategy: (r) => strategies[r.i],
            Action: (r) => (
              <Link
                href={
                  "/dashboard/campaigns/new?stage=" + encodeURIComponent(r.name)
                }
                className="link"
              >
                Create campaign
              </Link>
            ),
          }}
        />
      </Panel>
    </>
  );
}

function Customer({ c }: { c: Profile }) {
  const { db, when, cash, save } = useWorkspace();
  const [newTag, setNewTag] = useState("");
  const updateCustomer = (fields: object) =>
    save("customer", { id: c.id, ...fields }, "Preferences updated");
  async function addTag(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newTag.trim();
    if (!cleaned) return;
    if (await updateCustomer({ tags: [...c.tags, cleaned] })) setNewTag("");
  }
  const memberSegments = useMemo(
    () => db.segments.filter((s) => matches(c, s.rule, db)),
    [db, c],
  );
  const customerCarts = useMemo(
    () =>
      db.carts
        .filter((cart) => cart.customer === c.id)
        .sort((a, b) => b.at - a.at),
    [db.carts, c.id],
  );
  const timeline = useMemo(
    () =>
      [
        ...c.history.map((h) => ({
          at: h.at,
          event: `${h.channel} · ${h.allowed ? "Granted" : "Declined"} · ${h.source}`,
        })),
        ...c.events.map((e) => ({
          at: e.at,
          event: `${db.campaigns.find((x) => x.id === e.campaign)?.name ?? "Journey"} · ${e.kind}`,
        })),
        ...c.orders.map((o) => ({
          at: o.at,
          event: "Order · " + cash(o.gross),
        })),
        { at: c.joined, event: "Registered" },
      ].sort((a, b) => b.at - a.at),
    [c, db.campaigns, cash],
  );

  return (
    <>
      <div className="row between">
        <div>
          <Action to="/dashboard/customers" secondary>
            All customers
          </Action>
          <h1 className="mt-4">{c.name}</h1>
          <p className="mono text-xs mt-1">
            {c.email} · {c.phone} · {c.city}
          </p>
        </div>
        {customerStatusBadge(c)}
      </div>

      <div className="metric-grid">
        <div className="metric-cell">
          <span>Lifetime net spend</span>
          <b>{cash(c.spend)}</b>
        </div>
        <div className="metric-cell">
          <span>Completed orders</span>
          <b>{c.count}</b>
        </div>
        <div className="metric-cell">
          <span>Average order value</span>
          <b>{cash(c.avg)}</b>
        </div>
        <div className="metric-cell">
          <span>RFM score</span>
          <b>{c.score}</b>
        </div>
      </div>

      <div className="cols">
        <Panel title={c.stage}>
          <div className="stack">
            <p className="text-sm">
              First purchase: <b>{when(c.first)}</b> · Last:{" "}
              <b>{when(c.last)}</b>
              <br />
              Window activity: <b className="mono">{c.frequency}</b> orders in{" "}
              {db.settings.rfm} days
            </p>
            <div className="stack !gap-2">
              <span className="text-xs font-semibold text-[var(--color-muted)]">
                Tags
              </span>
              <div className="row !gap-1.5">
                {c.tags.map((tag) => (
                  <span key={tag} className="badge badge-neutral !gap-1.5">
                    {tag}
                    <button
                      type="button"
                      aria-label={`Remove tag ${tag}`}
                      className="hover:text-[var(--color-danger)]"
                      onClick={() =>
                        updateCustomer({
                          tags: c.tags.filter((existing) => existing !== tag),
                        })
                      }
                    >
                      <X className="!size-3" />
                    </button>
                  </span>
                ))}
                {!c.tags.length && <span className="text-xs">No tags</span>}
              </div>
              <form className="row !gap-2" onSubmit={addTag}>
                <input
                  aria-label="Add customer tag"
                  placeholder="Add tag (e.g. Back-in-stock)…"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  className="flex-1 max-w-60"
                />
                <Button type="submit" variant="outline" disabled={!newTag.trim()}>
                  <Plus />
                  Add tag
                </Button>
              </form>
            </div>
            <Select
              label="Preferred language"
              options={["English", "Hindi", "Hinglish"]}
              value={c.language}
              onChange={(language) => updateCustomer({ language })}
            />
          </div>
        </Panel>
        <Panel title="Marketing preferences">
          <div className="stack">
            {channels.map((channel) => {
              const optedIn = c.consent.includes(channel);
              return (
                <div
                  className="row between surface-warm px-3.5 py-2.5"
                  key={channel}
                >
                  <div className="row">
                    <b>{channel}</b>
                    <span
                      className={
                        optedIn ? "badge badge-olive" : "badge badge-neutral"
                      }
                    >
                      {optedIn ? "Allowed" : "Declined"}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    onClick={() =>
                      updateCustomer({ channel, allowed: !optedIn })
                    }
                  >
                    {optedIn ? "Opt out" : "Opt in"} · {channel}
                  </Button>
                </div>
              );
            })}
            <Button
              variant="danger"
              onClick={() => updateCustomer({ suppressed: !c.suppressed })}
            >
              {c.suppressed ? "Remove suppression" : "Suppress all channels"}
            </Button>
          </div>
        </Panel>
      </div>

      <Panel title="Segments">
        <div className="row">
          {memberSegments.map((s) => (
            <span key={s.id} className="badge badge-neutral">
              {s.name}
            </span>
          ))}
          {!memberSegments.length && <p>No memberships</p>}
        </div>
      </Panel>

      <Panel title="Order history">
        <Table
          items={c.orders}
          columns={{
            Date: (o) => when(o.at),
            Product: (o) => find(db.products, o.product).name,
            Status: (o) =>
              o.cancelled ? "Cancelled" : o.refund ? "Refunded" : "Completed",
            Gross: (o) => cash(o.gross),
            Discount: (o) => cash(o.discount),
            Refund: (o) => cash(o.refund),
          }}
        />
      </Panel>

      <Panel title="Abandoned carts">
        {customerCarts.length ? (
          <Table
            items={customerCarts}
            columns={{
              Date: (cart) => when(cart.at),
              Product: (cart) => find(db.products, cart.product).name,
              Value: (cart) => cash(cart.gross),
              Status: (cart) =>
                !c.last || cart.at > c.last ? "Open" : "Purchased since",
            }}
          />
        ) : (
          <p className="text-sm">No carts</p>
        )}
      </Panel>

      <Panel title="Activity & consent history">
        <Table
          items={timeline}
          columns={{ Time: (t) => when(t.at, true), Event: (t) => t.event }}
        />
      </Panel>
    </>
  );
}
