"use client";
import { useState } from "react";
import {
  uid,
  channels,
  type Template,
  type Draft,
  type Channel,
} from "@/lib/model";
import {
  render,
  validBody,
  variables,
  tones,
  languages,
} from "@/lib/templates";
import { audience } from "@/lib/segments";
import { useWorkspace } from "./context";
import { Panel, Select } from "./ui/common";
import { Button } from "./ui/button";

export function Message({
  body,
  channel,
  d,
}: {
  body: string;
  channel: Channel;
  d?: Draft;
}) {
  const { db, people } = useWorkspace(),
    c = d
      ? audience(db, people, d.rule, channel, d).eligible[0]
      : people.find((x) => x.open),
    message = render(body, c, db, d);

  const bubbleClass =
    channel === "WhatsApp"
      ? "bg-[#e7f3e4] border border-[#c8dfc2] rounded-xl p-4 max-w-sm"
      : "bg-[#fffdf9] border border-[#e3dbd0] p-4 rounded-xl";

  return (
    <div className="stack surface-warm p-4 !gap-3">
      <div className="row between">
        <b className="text-xs uppercase tracking-wider mono text-[#5c534b]">
          {channel} preview · {db.settings.name}
        </b>
        <span className="badge badge-neutral mono">
          {message.length} chars
        </span>
      </div>
      <div className={bubbleClass}>
        {channel === "Email" && (
          <h3 className="border-b border-[#ece5db] pb-2.5 mb-3 text-sm">
            Subject: {d?.name ?? db.settings.name}
          </h3>
        )}
        <div className="whitespace-pre-line break-words text-sm text-[#1c1917]">
          {message}
        </div>
        {d?.cta && (
          <div className="border-t border-[#e5ded4] mt-3 pt-2.5 text-center font-semibold text-[#c2412d]">
            {render(d.cta, c, db, d)}
          </div>
        )}
      </div>
      <small className="mono text-[11px]">
        {message.length} characters · Simulated only
      </small>
    </div>
  );
}

export function Body({
  value,
  onChange,
  title = "Message",
}: {
  value: string;
  onChange: (s: string) => void;
  title?: string;
}) {
  return (
    <div>
      <label>
        {title}
        <textarea
          aria-label={title}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {!validBody(value) && (
        <p className="text-[#b42318] text-xs font-semibold mt-1">
          Invalid variable
        </p>
      )}
      <div className="row mt-2.5 !gap-1.5">
        {variables.map((v) => (
          <button
            type="button"
            className="mono text-[11px] px-2 py-1 rounded-md bg-[#f5efe6] border border-[#e3dbd0] text-[#9e2f1e] hover:bg-[#fdeee9] hover:border-[#e6bfb2]"
            key={v}
            onClick={() => onChange(value + `{{${v}}}`)}
          >{`{{${v}}}`}</button>
        ))}
      </div>
    </div>
  );
}

export function Templates() {
  const { db, save } = useWorkspace(),
    [current, setCurrent] = useState<Template>(),
    [query, setQuery] = useState("");

  return (
    <>
      <div className="row between">
        <div>
          <h1>Message templates</h1>
          <p className="text-xs mt-1">
            Reusable copy across WhatsApp, Email, and SMS with safe merge tags
          </p>
        </div>
        <Button
          onClick={() =>
            setCurrent({ ...db.templates[0], id: uid(), name: "", body: "" })
          }
        >
          New template
        </Button>
      </div>
      {current && (
        <Panel title="Template editor">
          <div className="cols">
            <div className="stack">
              <label>
                Name
                <input
                  value={current.name}
                  onChange={(e) =>
                    setCurrent({ ...current, name: e.target.value })
                  }
                />
              </label>
              <div className="row">
                {(["channel", "category", "language", "tone"] as const).map(
                  (k) => (
                    <Select
                      key={k}
                      label={k}
                      value={current[k]}
                      options={
                        {
                          channel: channels,
                          category: [
                            ...new Set(db.templates.map((t) => t.category)),
                          ],
                          language: languages,
                          tone: tones,
                        }[k]
                      }
                      onChange={(v) => setCurrent({ ...current, [k]: v })}
                    />
                  ),
                )}
              </div>
              <Body
                value={current.body}
                onChange={(body) => setCurrent({ ...current, body })}
              />
              <div className="row">
                <Button
                  onClick={async () => {
                    if (await save("template", current)) setCurrent(undefined);
                  }}
                >
                  Save template
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setCurrent(undefined)}
                >
                  Cancel
                </Button>
              </div>
            </div>
            <Message {...current} />
          </div>
        </Panel>
      )}
      <input
        placeholder="Search templates…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="tiles">
        {db.templates
          .filter((x) =>
            `${x.name} ${x.body} ${x.channel}`
              .toLowerCase()
              .includes(query.toLowerCase()),
          )
          .map((t) => (
            <Panel
              key={t.id}
              title={t.name}
              extra={<span className="badge badge-neutral">{t.channel}</span>}
            >
              <p className="text-sm">{t.body}</p>
              <div className="row mt-4 pt-3 border-t border-[#efe9df]">
                <Button
                  variant="outline"
                  onClick={() => {
                    setCurrent(t);
                    window.scrollTo(0, 0);
                  }}
                >
                  Edit & preview
                </Button>
                <button
                  className="link text-xs"
                  onClick={() =>
                    save("template", {
                      ...t,
                      id: uid(),
                      name: t.name + " copy",
                    })
                  }
                >
                  Duplicate
                </button>
              </div>
            </Panel>
          ))}
      </div>
    </>
  );
}
