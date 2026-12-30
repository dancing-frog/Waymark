"use client";
import { AlertDialog, Dialog } from "radix-ui";
import { useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "./button";

const BACKDROP_CLASS =
  "fixed inset-0 z-50 bg-[#161412]/55 backdrop-blur-xs";
const CONTENT_CLASS =
  "fixed left-1/2 top-1/2 z-50 w-[min(94vw,480px)] max-h-[88vh] -translate-x-1/2 -translate-y-1/2 overflow-auto panel stack shadow-2xl focus:outline-none";

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "default",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "danger";
  onConfirm: () => void | Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);

  async function handleConfirm() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={BACKDROP_CLASS} />
        <AlertDialog.Content className={CONTENT_CLASS}>
          <div className="stack !gap-2">
            <AlertDialog.Title asChild>
              <h2>{title}</h2>
            </AlertDialog.Title>
            {description && (
              <AlertDialog.Description className="text-sm">
                {description}
              </AlertDialog.Description>
            )}
          </div>
          {children}
          <div className="row justify-end pt-2 border-t border-[#efe9df]">
            <AlertDialog.Cancel asChild>
              <Button type="button" variant="outline" disabled={submitting}>
                {cancelLabel}
              </Button>
            </AlertDialog.Cancel>
            <Button
              type="button"
              variant={variant}
              disabled={submitting}
              onClick={handleConfirm}
            >
              {submitting ? "Working…" : confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function PromptDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  placeholder,
  confirmLabel = "Save",
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label: string;
  placeholder?: string;
  confirmLabel?: string;
  onSubmit: (value: string) => void | Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
      setValue("");
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setValue("");
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={BACKDROP_CLASS} />
        <Dialog.Content className={CONTENT_CLASS}>
          <div className="row between">
            <Dialog.Title asChild>
              <h2>{title}</h2>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="header-icon-btn"
                aria-label="Close dialog"
              >
                <X />
              </button>
            </Dialog.Close>
          </div>
          {description && (
            <Dialog.Description className="text-sm">
              {description}
            </Dialog.Description>
          )}
          <form className="stack" onSubmit={handleSubmit}>
            <label>
              {label}
              <input
                autoFocus
                placeholder={placeholder}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </label>
            <div className="row justify-end pt-2 border-t border-[#efe9df]">
              <Dialog.Close asChild>
                <Button type="button" variant="outline" disabled={submitting}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button
                type="submit"
                disabled={!value.trim() || submitting}
              >
                {submitting ? "Saving…" : confirmLabel}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
