"use client";

import { useMemo, useState } from "react";
import { LoaderCircle, Shield, X } from "lucide-react";
import {
  participantLabel,
  updateVisibleToUserIds,
  type Participant,
} from "@/lib/crud";

type Props = {
  open: boolean;
  onClose: () => void;
  roomId: string;
  roomTitle?: string;
  self: Participant;
  participants: Participant[];
  allowSelfIdentify: boolean;
  disabled?: boolean;
};

function formatCutoff(value: Participant["historyAccessCutoff"]): string {
  const date =
    value && typeof (value as { toDate?: () => Date }).toDate === "function"
      ? (value as { toDate: () => Date }).toDate()
      : value instanceof Date
        ? value
        : new Date(value as unknown as string | number);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

export default function UserRoomConfigPanel({
  open,
  onClose,
  roomId,
  roomTitle,
  self,
  participants,
  allowSelfIdentify,
  disabled = false,
}: Props) {
  const [draftVisible, setDraftVisible] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const visible = draftVisible ?? self.visibleToUserIds;
  const allVisible = visible.includes("ALL");

  const others = useMemo(
    () =>
      participants
        .filter((entry) => entry.uid !== self.uid)
        .sort((a, b) =>
          participantLabel(a).localeCompare(participantLabel(b))
        ),
    [participants, self.uid]
  );

  if (!open) return null;

  async function handleSaveVisibility() {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      await updateVisibleToUserIds(roomId, self.uid, visible);
      setDraftVisible(null);
      setSuccess("Audience visibility saved.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save visibility."
      );
    } finally {
      setSaving(false);
    }
  }

  const perms = self.permissions;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 px-4 py-6 sm:items-center">
      <div className="panel flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b-2 border-slate-900 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 font-display text-xl text-ink">
              <Shield className="size-5" />
              Room Info & Privacy
            </h2>
            <p className="mt-1 text-sm font-medium text-muted">
              {roomTitle ?? roomId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost !px-2 !py-2"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-6 overflow-y-auto px-5 py-5">
          <section>
            <h3 className="text-xs font-bold tracking-[0.08em] text-muted uppercase">
              Your capabilities
            </h3>
            <ul className="panel mt-3 space-y-2 bg-accent-soft p-4 text-sm font-medium">
              <li>
                Images:{" "}
                {perms.allowImages
                  ? `up to ${perms.maxImageSizeMB} MB`
                  : "disabled"}
              </li>
              <li>
                Videos:{" "}
                {perms.allowVideos
                  ? `up to ${perms.maxVideoSizeMB} MB`
                  : "disabled"}
              </li>
              <li>
                Files:{" "}
                {perms.allowFiles
                  ? `up to ${perms.maxFileSizeMB} MB`
                  : "disabled"}
              </li>
              <li>Links: {perms.allowLinks ? "allowed" : "disabled"}</li>
              <li>
                History cutoff: {formatCutoff(self.historyAccessCutoff)}
              </li>
              <li>
                Display name:{" "}
                {allowSelfIdentify ? "editable" : "admin-restricted"}
              </li>
              <li>
                Identity:{" "}
                <span className="font-bold">
                  {participantLabel(self)}
                </span>
              </li>
            </ul>
          </section>

          <section>
            <h3 className="text-xs font-bold tracking-[0.08em] text-muted uppercase">
              Allow these users to see my messages
            </h3>
            <p className="mt-1 text-sm text-muted">
              Volunteer audience visibility. Admin can still read all messages.
            </p>

            <div className="panel mt-3 max-h-56 space-y-2 overflow-y-auto p-3">
              <label className="flex items-center gap-2 text-sm font-bold">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={allVisible}
                  onChange={(e) => {
                    setDraftVisible(e.target.checked ? ["ALL"] : []);
                    setSuccess(null);
                  }}
                />
                Everyone in the room
              </label>

              {!allVisible &&
                others.map((entry) => (
                  <label
                    key={entry.uid}
                    className="flex items-center gap-2 text-sm font-medium"
                  >
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={visible.includes(entry.uid)}
                      onChange={(e) => {
                        const withoutAll = visible.filter((id) => id !== "ALL");
                        const next = e.target.checked
                          ? Array.from(new Set([...withoutAll, entry.uid]))
                          : withoutAll.filter((id) => id !== entry.uid);
                        setDraftVisible(next);
                        setSuccess(null);
                      }}
                    />
                    {participantLabel(entry)}
                  </label>
                ))}

              {!allVisible && others.length === 0 && (
                <p className="text-sm text-muted">No other participants yet.</p>
              )}
            </div>

            <button
              type="button"
              disabled={disabled || saving || draftVisible === null}
              onClick={() => void handleSaveVisibility()}
              className="btn btn-primary mt-3"
            >
              {saving ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : null}
              {saving ? "Saving…" : "Save visibility"}
            </button>

            {success && (
              <p className="mt-2 text-sm font-medium" role="status">
                {success}
              </p>
            )}
            {error && (
              <p className="mt-2 text-sm text-danger" role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
