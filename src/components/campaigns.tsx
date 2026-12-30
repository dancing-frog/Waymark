"use client";
import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type Campaign, uid } from "@/lib/model";
import { useWorkspace } from "./context";
import { Panel, Table } from "./ui/common";
import { Create } from "./shell";
import { Clock } from "./clock";
import { Builder } from "./campaigns/builder";
import { CampaignDetail, campaignStatusBadge } from "./campaigns/detail";

export { Builder };

export function Campaigns({ id }: { id?: string }) {
  const { db, when, save } = useWorkspace(),
    c = db.campaigns.find((x) => x.id === id),
    router = useRouter();

  const recipientCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const recipient of db.recipients)
      counts.set(
        recipient.campaign,
        (counts.get(recipient.campaign) ?? 0) + 1,
      );
    return counts;
  }, [db.recipients]);

  async function duplicate(campaign: Campaign) {
    const copyId = uid();
    if (
      await save("draft", {
        ...campaign,
        id: copyId,
        start: 0,
        name: campaign.name + " copy",
      })
    )
      router.push("/dashboard/campaigns/" + copyId);
  }

  if (id === "new" || c?.status === "Draft") return <Builder initial={c} />;
  if (id)
    return c ? (
      <CampaignDetail campaign={c} onDuplicate={duplicate} />
    ) : (
      <p>Campaign not found</p>
    );

  return (
    <>
      <div className="row between">
        <div>
          <h1>Campaigns</h1>
          <p className="text-xs mt-1">
            Draft, schedule, and inspect controlled outreach simulations
          </p>
        </div>
        <Create />
      </div>
      <Clock />
      <Panel>
        <Table
          items={db.campaigns}
          rowKey={(x) => x.id}
          search={(x) => x.name + x.channel + x.objective + x.status}
          sortBy={{
            Campaign: (x) => x.name,
            Status: (x) => x.status,
            Channel: (x) => x.channel,
            Objective: (x) => x.objective,
            Schedule: (x) => x.start,
            Recipients: (x) => recipientCounts.get(x.id) ?? 0,
          }}
          columns={{
            Campaign: (x) => (
              <Link className="link" href={"/dashboard/campaigns/" + x.id}>
                {x.name}
              </Link>
            ),
            Status: (x) => (
              <span className={campaignStatusBadge(x.status)}>{x.status}</span>
            ),
            Channel: (x) => x.channel,
            Objective: (x) => x.objective,
            Schedule: (x) => when(x.start, true),
            Recipients: (x) => recipientCounts.get(x.id) ?? 0,
            Action: (x) => (
              <button className="link text-xs" onClick={() => duplicate(x)}>
                Duplicate
              </button>
            ),
          }}
        />
      </Panel>
    </>
  );
}
