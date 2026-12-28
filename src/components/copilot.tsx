"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Sparkles } from "lucide-react";
import { useForm } from "react-hook-form";
import { propose } from "@/lib/copilot";
import { validate } from "@/lib/segments";
import { type Draft, campaign } from "@/lib/model";
import { Builder } from "./campaigns";
import { Preview } from "./segments";
import { Panel } from "./ui/common";
import { Button } from "./ui/button";
import { useWorkspace } from "./context";

const PROMPT_EXAMPLES = [
  {
    label: "Cart recovery",
    prompt:
      "Create a WhatsApp campaign for previous customers who abandoned carts worth more than 3000 rupees in the last seven days. Offer a 10% discount.",
  },
  {
    label: "Win back shoppers",
    prompt: "Reactivate customers inactive for 60 days by email",
  },
  {
    label: "VIP launch",
    prompt: "Launch a collection for VIP customers via SMS",
  },
];

export function Copilot() {
  const { db, api, notify, groq } = useWorkspace(),
    query = useSearchParams(),
    [draftProposal, setDraftProposal] = useState<Draft>(),
    {
      register,
      handleSubmit,
      setValue,
      formState: { isSubmitting },
    } = useForm({
      defaultValues: { goal: query.get("goal") ?? PROMPT_EXAMPLES[0].prompt },
    });

  return (
    <>
      <div>
        <h1>AI Copilot</h1>
        <p className="text-xs mt-1">
          Convert a retention brief into auditable audience rules, experiment
          splits, and editable variants
        </p>
      </div>
      <Panel title={`Describe your goal · ${groq ? "Groq" : "Mock AI"}`}>
        <form
          className="stack"
          onSubmit={handleSubmit(async ({ goal }) => {
            try {
              const result = propose(
                goal,
                db.settings,
                groq ? await api("ai/campaign", { brief: goal }) : undefined,
              );
              const parsed = campaign.parse(result);
              validate(parsed.rule);
              setDraftProposal(parsed);
            } catch {
              notify(
                "Unable to validate the proposal. Refine the objective or try again.",
              );
            }
          })}
        >
          <textarea
            aria-label="Business goal"
            {...register("goal", { required: true, maxLength: 1500 })}
          />
          <div className="row">
            {PROMPT_EXAMPLES.map(({ label, prompt }) => (
              <button
                type="button"
                key={label}
                className="badge hover:bg-[#fadfd6]"
                onClick={() => setValue("goal", prompt)}
              >
                {label}
              </button>
            ))}
          </div>
          <div>
            <Button disabled={isSubmitting}>
              <Sparkles />
              {isSubmitting ? "Preparing proposal…" : "Generate proposal"}
            </Button>
          </div>
        </form>
      </Panel>
      {draftProposal && (
        <>
          <Panel title={draftProposal.name}>
            <div className="stack">
              <p className="text-sm">
                Editable assumptions · {draftProposal.objective} ·{" "}
                {draftProposal.channel} · {draftProposal.discount}% discount ·{" "}
                {draftProposal.cta} · Immediate simulation after approval
              </p>
              <div className="row">
                {("rules" in draftProposal.rule
                  ? draftProposal.rule.rules
                  : [draftProposal.rule]
                ).map(
                  (rule, i) =>
                    "field" in rule && (
                      <span key={i} className="badge mono">
                        {rule.field} · {rule.op.toLowerCase()} {rule.value}
                      </span>
                    ),
                )}
              </div>
              <div className="cols">
                <div className="surface-warm p-4">
                  <span className="mono text-[11px] uppercase tracking-wider text-[#6b6258] block mb-1">
                    Variant A
                  </span>
                  <p className="text-sm text-[#1c1917]">{draftProposal.a}</p>
                </div>
                <div className="surface-accent p-4">
                  <span className="mono text-[11px] uppercase tracking-wider text-[#9e2f1e] block mb-1">
                    Variant B
                  </span>
                  <p className="text-sm text-[#1c1917]">{draftProposal.b}</p>
                </div>
              </div>
              <p className="text-xs">
                Test: {draftProposal.hypothesis} · {draftProposal.control}%
                control · {draftProposal.metric} · Guardrail:{" "}
                {draftProposal.guardrail}
              </p>
            </div>
          </Panel>
          <Preview
            rule={draftProposal.rule}
            channel={draftProposal.channel}
            d={draftProposal}
          />
          <Builder key={draftProposal.id} initial={draftProposal} />
        </>
      )}
    </>
  );
}
