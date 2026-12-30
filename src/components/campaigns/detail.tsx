"use client";
import type { Campaign } from "@/lib/model";
import { useWorkspace } from "../context";
import { Panel } from "../ui/common";
import { Button } from "../ui/button";
import { Message } from "../templates";
import { Execution } from "../clock";

export function campaignStatusBadge(status: Campaign["status"]) {
  if (status === "Completed") return "badge badge-olive";
  if (status === "Running") return "badge";
  if (status === "Scheduled" || status === "Paused")
    return "badge badge-ochre";
  if (status === "Cancelled") return "badge badge-danger";
  return "badge badge-neutral";
}

export function CampaignDetail({
  campaign,
  onDuplicate,
}: {
  campaign: Campaign;
  onDuplicate: (campaign: Campaign) => void;
}) {
  const { when } = useWorkspace();

  return (
    <>
      <div className="row between">
        <div>
          <h1>{campaign.name}</h1>
          <p className="text-xs mt-1">
            {campaign.channel} · {campaign.objective} ·{" "}
            {when(campaign.start, true)}
          </p>
        </div>
        <Button variant="outline" onClick={() => onDuplicate(campaign)}>
          Duplicate
        </Button>
      </div>
      <Panel
        title={campaign.status}
        extra={
          <span className={campaignStatusBadge(campaign.status)}>
            {campaign.status}
          </span>
        }
      >
        <div className="cols">
          <Message d={campaign} channel={campaign.channel} body={campaign.a} />
          {campaign.experiment && (
            <Message
              d={campaign}
              channel={campaign.channel}
              body={campaign.b}
            />
          )}
        </div>
      </Panel>
      <Execution c={campaign} />
    </>
  );
}
