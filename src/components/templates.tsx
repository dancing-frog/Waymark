"use client";
import { useMemo, useRef, useState } from "react";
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
import { ConfirmDialog } from "./ui/dialog";
import { useUnsavedGuard } from "./ui/use-unsaved-guard";

const SMS_GSM_SEGMENT = 160;
const SMS_UNICODE_SEGMENT = 70;

function smsSegmentCount(text: string) {
  const isUnicode = /[^\x20-\x7E\r\n]/.test(text);
  const limit = isUnicode ? SMS_UNICODE_SEGMENT : SMS_GSM_SEGMENT;
  return {
    segments: Math.max(1, Math.ceil(text.length / limit)),
    limit,
    isUnicode,
  };
}

export function Message({
  body,
  channel,
  d,
}: {
  body: string;
  channel: Channel;
  d?: Draft;
}) {
  const { db, people } = useWorkspace();
  const sampleCustomer = useMemo(
    () =>
      d
        ? audience(db, people, d.rule, channel, d).eligible[0]
        : people.find((x) => x.open),
    // Depend only on audience-affecting fields so typing in message copy does not re-evaluate 2,000 profiles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      db,
      people,
      channel,
      d?.rule,
      d?.exclude,
      d?.objective,
      d?.start,
      d?.zone,
      d?.quiet,
      d?.wake,
    ],
  );
  const message = render(body, sampleCustomer, db, d);

  const bubbleClass =
    channel === "WhatsApp"
      ? "bg-[var(--badge-olive-bg)] border border-[var(--badge-olive-border)] rounded-xl p-4 max-w-sm"
      : "bg-[var(--color-surface)] border border-[var(--color-border)] p-4 rounded-xl";

  const smsInfo = channel === "SMS" ? smsSegmentCount(message) : null;

  return (
    <div className="stack surface-warm p-4 !gap-3">
      <div className="row between">
        <b className="text-xs uppercase tracking-wider mono text-[var(--color-muted)]">
          {channel} preview · {db.settings.name}
        </b>
        <div className="row !gap-1.5">
          {smsInfo && (
            <span
              className={
                smsInfo.segments > 1
                  ? "badge badge-ochre mono"
                  : "badge badge-neutral mono"
              }
            >
              {smsInfo.segments} SMS {smsInfo.segments > 1 ? "segments" : "segment"}
            </span>
          )}
          <span className="badge badge-neutral mono">
            {message.length} chars
          </span>
        </div>
      </div>
      <div className={bubbleClass}>
        {channel === "Email" && (
          <h3 className="border-b border-[var(--border-subtle)] pb-2.5 mb-3 text-sm">
            Subject: {d?.name ?? db.settings.name}
          </h3>
        )}
        <div className="whitespace-pre-line break-words text-sm text-[var(--color-ink)]">
          {message}
        </div>
        {d?.cta && (
          <div className="border-t border-[var(--border-subtle)] mt-3 pt-2.5 text-center font-semibold text-[var(--color-primary)]">
            {render(d.cta, sampleCustomer, db, d)}
          </div>
        )}
      </div>
      <small className="mono text-[11px]">
        {message.length} characters
        {smsInfo
          ? ` · ${smsInfo.isUnicode ? "Unicode" : "GSM-7"} (${smsInfo.limit}/seg)`
          : ""}{" "}
        · Simulated only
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
  const inputRef = useRef<HTMLTextAreaElement>(null);

  function insertVariable(variable: string) {
    const token = `{{${variable}}}`;
    const el = inputRef.current;
    if (!el) {
      onChange(value + token);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  return (
    <div>
      <label>
        {title}
        <textarea
          ref={inputRef}
          aria-label={title}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      {!validBody(value) && (
        <p className="text-[var(--color-danger)] text-xs font-semibold mt-1">
          Invalid variable
        </p>
      )}
      <div className="row mt-2.5 !gap-1.5">
        {variables.map((v) => (
          <button
            type="button"
            className="mono text-[11px] px-2 py-1 rounded-md bg-[var(--table-head-bg)] border border-[var(--color-border)] text-[var(--badge-ink)] hover:bg-[var(--color-primary-soft)] hover:border-[var(--badge-border)]"
            key={v}
            onClick={() => insertVariable(v)}
          >{`{{${v}}}`}</button>
        ))}
      </div>
    </div>
  );
}

export function Templates() {
  const { db, save } = useWorkspace(),
    [current, setCurrent] = useState<Template>(),
    [deleteTarget, setDeleteTarget] = useState<Template | null>(null),
    [query, setQuery] = useState("");

  useUnsavedGuard(Boolean(current));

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
            setCurrent({
              channel: db.templates[0]?.channel ?? "WhatsApp",
              category: db.templates[0]?.category ?? "Abandoned cart",
              language: db.settings.language,
              tone: db.settings.tone,
              id: uid(),
              name: "",
              body: "",
            })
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
              <div className="row mt-4 pt-3 border-t border-[var(--border-subtle)]">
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
                <button
                  className="link text-xs !text-[var(--color-danger)] ml-auto"
                  onClick={() => setDeleteTarget(t)}
                >
                  Delete
                </button>
              </div>
            </Panel>
          ))}
      </div>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete template?"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.name}" from your template library. Existing campaigns keep their own copy.`
            : ""
        }
        confirmLabel="Delete"
        variant="danger"
        onConfirm={async () => {
          if (deleteTarget) {
            if (current?.id === deleteTarget.id) setCurrent(undefined);
            await save("deleteTemplate", deleteTarget.id, "Template deleted");
          }
        }}
      />
    </>
  );
}
