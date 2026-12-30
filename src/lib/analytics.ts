import { type Store, type Event, type Arm, day, net } from "./model";
import { group, profiles, type Profile } from "./customers";
import { matches } from "./segments";
import { experiment, outcomes, ratio } from "./experiments";

export type AttributionCredit = {
  event: Event;
  weight: number;
};

export type SkuRecoveryRow = {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  restockedAt?: number;
  abandonedCarts: number;
  abandonedValue: number;
  recoveredCarts: number;
  recoveredRevenue: number;
  recoveryRate: number | null;
};

export function attributeShares(db: Store) {
  const clicks = group(db.events.filter((e) => e.kind === "Clicked")),
    credits = new Map<string, AttributionCredit[]>(),
    windowMs = day * db.settings.window,
    halfLifeMs = Math.max(day, windowMs / 2);

  for (const o of db.orders) {
    if (o.cancelled) continue;
    const candidates = clicks
      .get(o.customer)
      ?.filter((e) => e.at <= o.at && o.at - e.at <= windowMs);
    if (!candidates?.length) continue;

    switch (db.settings.model) {
      case "Last click":
        credits.set(o.id, [{ event: candidates[0], weight: 1 }]);
        break;
      case "First click":
        credits.set(o.id, [{ event: candidates.at(-1)!, weight: 1 }]);
        break;
      case "Linear": {
        const weight = 1 / candidates.length;
        credits.set(
          o.id,
          candidates.map((event) => ({ event, weight })),
        );
        break;
      }
      case "Time-decay": {
        const raw = candidates.map((event) => ({
          event,
          score: Math.pow(0.5, (o.at - event.at) / halfLifeMs),
        }));
        const total = raw.reduce((sum, item) => sum + item.score, 0) || 1;
        credits.set(
          o.id,
          raw.map(({ event, score }) => ({ event, weight: score / total })),
        );
        break;
      }
    }
  }
  return credits;
}

export function attribute(db: Store) {
  const shares = attributeShares(db),
    credits = new Map<string, Event>();
  for (const [orderId, list] of shares) {
    if (list.length) credits.set(orderId, list[0].event);
  }
  return credits;
}

export type Filters = {
  from: number;
  to: number;
  campaign?: string;
  channel?: string;
  objective?: string;
  segment?: string;
  variant?: string;
  segmentMode?: "historical" | "current";
};

export function report(db: Store, people: Profile[], f: Filters) {
  const period = (at: number) => at >= f.from && at < f.to && at <= db.now,
    segment = db.segments.find((x) => x.id === f.segment),
    periodEnd = Math.min(db.now, f.to - 1),
    useHistorical =
      Boolean(segment) &&
      (f.segmentMode ?? "historical") === "historical" &&
      periodEnd < db.now,
    population = useHistorical ? profiles(db, periodEnd) : people,
    members = segment
      ? population.filter((p) =>
          matches(p, segment.rule, db, useHistorical ? periodEnd : db.now),
        )
      : people,
    ids = new Set(members.map((p) => p.id)),
    creditShares = attributeShares(db),
    campaigns = db.campaigns.filter(
      (c) =>
        (!f.campaign || c.id === f.campaign) &&
        (!f.channel || c.channel === f.channel) &&
        (!f.objective || c.objective === f.objective),
    ),
    selected = new Set(campaigns.map((x) => x.id)),
    recipients = db.recipients.filter(
      (r) =>
        selected.has(r.campaign) &&
        ids.has(r.customer) &&
        (!f.variant || f.variant === r.arm),
    ),
    arms = new Map(recipients.map((r) => [r.campaign + r.customer, r.arm])),
    events = db.events.filter(
      (e) => period(e.at) && arms.has(e.campaign + e.customer),
    ),
    sends = new Map(
      events
        .filter((e) => e.kind === "Sent")
        .map((e) => [e.campaign + e.customer, e.at]),
    ),
    filtered = f.campaign || f.variant || f.channel || f.objective,
    index = outcomes(db);
  const trend = Array.from(
      { length: Math.min(366, Math.ceil((f.to - f.from) / day)) },
      (_, i) => ({
        at: f.from + i * day,
        revenue: 0,
        attributed: 0,
        messages: 0,
        orders: 0,
        converted: 0,
        repeat: 0,
        optOut: 0,
        recovered: 0,
        active: 0,
      }),
    ),
    bucket = (at: number) => trend[Math.floor((at - f.from) / day)],
    sales = new Map<
      string,
      { gross: number; discount: number; refund: number; revenue: number }
    >(),
    buyers = new Set<string>(),
    conversionsByCampaign = new Map<string, number>(),
    recovered = new Set<string>(),
    customers = new Map(members.map((x) => [x.id, x])),
    periodSkuOrders = new Map<string, { at: number; value: number }[]>();
  let revenue = 0,
    attributed = 0;
  for (const o of db.orders) {
    if (!period(o.at) || !ids.has(o.customer) || o.cancelled) continue;
    const matchedShares = (creditShares.get(o.id) ?? []).filter((share) =>
      arms.has(share.event.campaign + o.customer),
    );
    if (!matchedShares.length && filtered) continue;
    const value = net(o),
      b = bucket(o.at);
    if (!b) continue;
    const matchedWeight = matchedShares.reduce(
      (sum, share) => sum + share.weight,
      0,
    );
    const countedRevenue = filtered ? value * matchedWeight : value;
    revenue += countedRevenue;
    b.revenue += countedRevenue;
    b.orders++;
    if (value > 0) {
      const skuKey = `${o.customer}:${o.product}`;
      const list = periodSkuOrders.get(skuKey);
      if (list) list.push({ at: o.at, value });
      else periodSkuOrders.set(skuKey, [{ at: o.at, value }]);
    }
    const c = customers.get(o.customer)!;
    if (c.first && c.first < o.at) b.repeat++;
    if (value > 0 && c.cart && c.cart.at < o.at && !recovered.has(c.id)) {
      b.recovered++;
      recovered.add(c.id);
    }
    if (matchedShares.length) {
      for (const { event, weight } of matchedShares) {
        const campaignId = event.campaign;
        const totals = sales.get(campaignId) ?? {
          gross: 0,
          discount: 0,
          refund: 0,
          revenue: 0,
        };
        totals.gross += o.gross * weight;
        totals.discount += o.discount * weight;
        totals.refund += o.refund * weight;
        totals.revenue += value * weight;
        sales.set(campaignId, totals);
        // Revenue follows the order date. Conversion uses a matched send cohort.
        const key = campaignId + o.customer,
          sentAt = sends.get(key);
        if (value > 0 && sentAt !== undefined && !buyers.has(key)) {
          buyers.add(key);
          conversionsByCampaign.set(
            campaignId,
            (conversionsByCampaign.get(campaignId) ?? 0) + 1,
          );
          bucket(sentAt).converted++;
        }
        attributed += value * weight;
        b.attributed += value * weight;
      }
    }
  }
  revenue = Math.round(revenue);
  attributed = Math.round(attributed);
  for (const point of trend) {
    point.revenue = Math.round(point.revenue);
    point.attributed = Math.round(point.attributed);
  }

  const skuStats = new Map<
    string,
    {
      abandonedCarts: number;
      abandonedValue: number;
      recoveredCarts: number;
      recoveredRevenue: number;
    }
  >();
  const cartLookbackStart = f.from - db.settings.window * day;
  for (const cart of db.carts) {
    if (
      !ids.has(cart.customer) ||
      cart.at < cartLookbackStart ||
      cart.at >= f.to ||
      cart.at > db.now
    )
      continue;
    const entry = skuStats.get(cart.product) ?? {
      abandonedCarts: 0,
      abandonedValue: 0,
      recoveredCarts: 0,
      recoveredRevenue: 0,
    };
    entry.abandonedCarts++;
    entry.abandonedValue += cart.gross;
    const matchingOrder = periodSkuOrders
      .get(`${cart.customer}:${cart.product}`)
      ?.find((ord) => ord.at > cart.at);
    if (matchingOrder) {
      entry.recoveredCarts++;
      entry.recoveredRevenue += matchingOrder.value;
    }
    skuStats.set(cart.product, entry);
  }
  const skuRecovery: SkuRecoveryRow[] = db.products
    .map((prod) => {
      const stat = skuStats.get(prod.id) ?? {
        abandonedCarts: 0,
        abandonedValue: 0,
        recoveredCarts: 0,
        recoveredRevenue: 0,
      };
      return {
        id: prod.id,
        name: prod.name,
        category: prod.category,
        price: prod.price,
        stock: prod.stock ?? 0,
        restockedAt: prod.restockedAt,
        ...stat,
        recoveryRate: ratio(stat.recoveredCarts, stat.abandonedCarts),
      };
    })
    .filter(
      (row) =>
        row.abandonedCarts > 0 || row.stock === 0 || Boolean(row.restockedAt),
    )
    .sort(
      (a, b) =>
        b.abandonedCarts - a.abandonedCarts ||
        Number(a.stock > 0) - Number(b.stock > 0) ||
        b.abandonedValue - a.abandonedValue,
    );
  const activeIds = new Set<string>(),
    uniqueSenders = new Set<string>(),
    sentByCampaign = new Map<string, number>();
  let sent = 0,
    delivered = 0,
    read = 0,
    clicked = 0,
    unsub = 0;
  for (const e of events) {
    const b = bucket(e.at);
    if (e.kind === "Sent") {
      sent++;
      uniqueSenders.add(e.customer);
      sentByCampaign.set(e.campaign, (sentByCampaign.get(e.campaign) ?? 0) + 1);
      if (b) b.messages++;
    } else if (e.kind === "Delivered") {
      delivered++;
    } else if (e.kind === "Read") {
      read++;
      activeIds.add(e.customer);
    } else if (e.kind === "Clicked") {
      clicked++;
      activeIds.add(e.customer);
    } else if (e.kind === "Unsubscribed") {
      unsub++;
      if (b) b.optOut++;
    }
  }
  for (const c of members)
    if (period(c.active) && (!filtered || activeIds.has(c.id))) {
      bucket(c.active).active++;
      activeIds.add(c.id);
    }
  const costs = new Map<string, number>();
  for (const r of recipients)
    if (sends.has(r.campaign + r.customer))
      costs.set(r.campaign, (costs.get(r.campaign) ?? 0) + r.cost);
  const spend = [...costs.values()].reduce((a, b) => a + b, 0);
  const campaignChannelById = new Map(campaigns.map((c) => [c.id, c.channel]));
  let incremental = 0,
    profit = 0,
    investment = 0,
    testCount = 0;
  const comparison = campaigns
    .map((c) => {
      const messages = sentByCampaign.get(c.id) ?? 0,
        conversions = conversionsByCampaign.get(c.id) ?? 0;
      let lift: number | null = null;
      if (
        c.experiment &&
        period(c.start) &&
        c.status !== "Cancelled" &&
        f.variant !== "Control"
      ) {
        const result = experiment(
          db,
          c,
          index,
          (r) =>
            ids.has(r.customer) &&
            (!f.variant || r.arm === f.variant || r.arm === "Control"),
        );
        if (result.delta) {
          testCount++;
          incremental += result.delta.revenue;
          profit += result.delta.profit;
          investment += result.t.investment;
          lift = result.delta.lift;
        }
      }
      const rawTotals = sales.get(c.id) ?? {
        gross: 0,
        discount: 0,
        refund: 0,
        revenue: 0,
      };
      const totals = {
        gross: Math.round(rawTotals.gross),
        discount: Math.round(rawTotals.discount),
        refund: Math.round(rawTotals.refund),
        revenue: Math.round(rawTotals.revenue),
      };
      const messaging = costs.get(c.id) ?? 0,
        ai = period(c.start) ? c.aiCost : 0,
        cogs = Math.round((totals.revenue * db.settings.cogs) / 100);
      return {
        id: c.id,
        name: c.name,
        channel: c.channel,
        messages,
        conversions,
        rate: ratio(conversions, messages),
        ...totals,
        messaging,
        ai,
        cogs,
        attributedContribution: totals.revenue - cogs - messaging - ai,
        lift,
      };
    })
    .filter((r) => r.messages || r.gross || r.lift !== null)
    .sort((a, b) => b.revenue - a.revenue);
  const by = (key: "arm" | "channel", values: readonly string[]) =>
    values.map((name) => {
      const subset = recipients.filter(
        (r) =>
          period(r.at) &&
          (key === "arm"
            ? r.arm === name
            : campaignChannelById.get(r.campaign) === name),
      );
      return {
        name,
        assigned: subset.length,
        converted: subset.filter((r) => buyers.has(r.campaign + r.customer))
          .length,
      };
    });
  return {
    trend,
    events,
    revenue,
    attributed,
    active: activeIds.size,
    incremental,
    profit,
    investment,
    testCount,
    roi: ratio(profit, investment),
    spend,
    sent,
    unique: uniqueSenders.size,
    delivered,
    read,
    clicked,
    unsub,
    converted: buyers.size,
    conversion: ratio(buyers.size, sent),
    recovered: recovered.size,
    comparison,
    variants: by("arm", ["A", "B", "Control"] satisfies Arm[]),
    channels: by("channel", ["WhatsApp", "Email", "SMS"]),
    skuRecovery,
    segmentAsOf: useHistorical ? periodEnd : null,
    segmentMembers: members.length,
  };
}
