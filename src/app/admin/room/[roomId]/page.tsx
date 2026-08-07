"use client";

import { FormEvent, use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  copyInviteToClipboard,
  emailInvite,
  generateRoomKey,
  hashPassword,
  isAdminUser,
  watchAuth,
} from "@/lib/auth";
import {
  getChatroom,
  isRoomActive,
  rotateRoomPassword,
  subscribeParticipants,
  terminateChatroom,
  updateParticipantSettings,
  updateRoomSettings,
  type Chatroom,
  type Participant,
  type ParticipantPermissions,
} from "@/lib/crud";

function cutoffToInputValue(value: Participant["historyAccessCutoff"]): string {
  let date: Date;
  if (value && typeof (value as { toDate?: () => Date }).toDate === "function") {
    date = (value as { toDate: () => Date }).toDate();
  } else if (value instanceof Date) {
    date = value;
  } else {
    date = new Date(value as unknown as string | number);
  }

  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}

function inputValueToDate(value: string): Date {
  return new Date(value);
}

type EditorState = ParticipantPermissions & {
  historyAccessCutoff: string;
  displayName: string;
};

function participantToEditor(participant: Participant): EditorState {
  return {
    ...participant.permissions,
    historyAccessCutoff: cutoffToInputValue(participant.historyAccessCutoff),
    displayName: participant.displayName ?? "",
  };
}

export default function AdminRoomPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = use(params);
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [room, setRoom] = useState<Chatroom | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [rotatedKey, setRotatedKey] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = watchAuth((user) => {
      if (!isAdminUser(user)) {
        setAuthorized(false);
        setAuthReady(true);
        router.replace("/");
        return;
      }
      setAuthorized(true);
      setAuthReady(true);
    });
    return unsubscribe;
  }, [router]);

  useEffect(() => {
    if (!authorized) return;

    let cancelled = false;

    async function loadRoom() {
      try {
        const roomDoc = await getChatroom(roomId);
        if (cancelled) return;
        if (!roomDoc) {
          setError("Room not found.");
          return;
        }
        setRoom(roomDoc);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load room.");
        }
      }
    }

    void loadRoom();
    return () => {
      cancelled = true;
    };
  }, [authorized, roomId]);

  useEffect(() => {
    if (!authorized) return;
    return subscribeParticipants(roomId, (next) => {
      setParticipants(next.sort((a, b) => a.uid.localeCompare(b.uid)));
    });
  }, [authorized, roomId]);

  useEffect(() => {
    if (!selectedUid) {
      setEditor(null);
      return;
    }
    const selected = participants.find((entry) => entry.uid === selectedUid);
    if (selected) {
      setEditor(participantToEditor(selected));
    }
  }, [selectedUid, participants]);

  const otherUids = useMemo(
    () => participants.map((entry) => entry.uid),
    [participants]
  );

  function toggleListValue(
    key: "canReadFrom" | "canSendTo",
    value: string,
    checked: boolean
  ) {
    setEditor((prev) => {
      if (!prev) return prev;
      const current = prev[key];
      if (value === "ALL") {
        return { ...prev, [key]: checked ? ["ALL"] : [] };
      }
      const withoutAll = current.filter((item) => item !== "ALL");
      const next = checked
        ? Array.from(new Set([...withoutAll, value]))
        : withoutAll.filter((item) => item !== value);
      return { ...prev, [key]: next };
    });
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!selectedUid || !editor) return;

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      if (!editor.historyAccessCutoff) {
        throw new Error("History access cutoff is required.");
      }

      await updateParticipantSettings(roomId, selectedUid, {
        canReadFrom: editor.canReadFrom,
        canSendTo: editor.canSendTo,
        allowLinks: editor.allowLinks,
        allowFiles: editor.allowFiles,
        maxFileSizeMB: Number(editor.maxFileSizeMB),
        allowImages: editor.allowImages,
        maxImageSizeMB: Number(editor.maxImageSizeMB),
        allowVideos: editor.allowVideos,
        maxVideoSizeMB: Number(editor.maxVideoSizeMB),
        historyAccessCutoff: inputValueToDate(editor.historyAccessCutoff),
        displayName: editor.displayName.trim() || null,
      });
      setSuccess("Participant permissions saved.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save permissions."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleSelfIdentify(checked: boolean) {
    setError(null);
    try {
      await updateRoomSettings(roomId, { allowSelfIdentify: checked });
      setRoom((prev) =>
        prev ? { ...prev, allowSelfIdentify: checked } : prev
      );
      setSuccess(
        checked
          ? "Self-identify enabled."
          : "Self-identify disabled for this room."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update room setting."
      );
    }
  }

  async function handleRotateKey() {
    setError(null);
    const key = generateRoomKey();
    try {
      const passwordHash = await hashPassword(key);
      await rotateRoomPassword(roomId, passwordHash);
      setRotatedKey(key);
      setSuccess("Access key regenerated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rotate key.");
    }
  }

  async function handleKillRoom() {
    const confirmed = window.confirm(
      `Delete / kill chatroom “${roomId}”? Connected users will be ejected.`
    );
    if (!confirmed) return;

    setError(null);
    try {
      await terminateChatroom(roomId);
      setRoom((prev) =>
        prev ? { ...prev, status: "terminated" } : prev
      );
      setSuccess("Room terminated. Messages and members wiped.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to terminate room.");
    }
  }

  if (!authReady || !authorized) {
    return (
      <div className="app-shell flex items-center justify-center text-muted">
        Checking admin access…
      </div>
    );
  }

  const active = isRoomActive(room);

  return (
    <div className="app-shell">
      <header className="glass-header px-6 py-5">
        <div className="animate-fade-rise mx-auto flex w-full max-w-5xl flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-display text-3xl tracking-tight text-slate-800">
              Anonymous
            </p>
            <p className="mt-1 text-sm text-muted">
              Room permissions · {room?.title ?? roomId}
              {!active && <span className="ml-2 text-danger">terminated</span>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {active && (
              <Link
                href={`/chat/${encodeURIComponent(roomId)}`}
                className="btn-pill btn-pill-ghost"
              >
                Open chat
              </Link>
            )}
            <Link href="/admin/dashboard" className="btn-pill btn-pill-ghost">
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl px-6 py-8">
        <section className="glass-card animate-fade-rise mb-6">
          <h2 className="text-sm font-medium text-slate-800">Room controls</h2>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={room?.allowSelfIdentify !== false}
                disabled={!active}
                onChange={(e) => void handleToggleSelfIdentify(e.target.checked)}
                className="rounded border-slate-300 text-accent focus:ring-[#008069]"
              />
              allowSelfIdentify
            </label>
            <button
              type="button"
              disabled={!active}
              onClick={() => void handleRotateKey()}
              className="btn-pill btn-pill-ghost text-xs disabled:opacity-50"
            >
              Regenerate access key
            </button>
            <button
              type="button"
              disabled={!active}
              onClick={() => void handleKillRoom()}
              className="btn-pill btn-pill-danger text-xs disabled:opacity-50"
            >
              Delete / Kill Chatroom
            </button>
          </div>

          {rotatedKey && (
            <div className="mt-4 space-y-2 rounded-2xl border border-[#D0F2E5] bg-[#E7F8F2]/80 px-4 py-3 text-sm backdrop-blur-sm">
              <p>
                New key: <strong className="font-mono">{rotatedKey}</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyInviteToClipboard(roomId, rotatedKey)}
                  className="btn-pill btn-pill-primary text-xs"
                >
                  Copy Link + Key
                </button>
                <button
                  type="button"
                  onClick={() => emailInvite(roomId, rotatedKey)}
                  className="btn-pill btn-pill-soft text-xs"
                >
                  Email Invitation
                </button>
              </div>
            </div>
          )}

          {success && (
            <p className="mt-3 text-sm text-accent" role="status">
              {success}
            </p>
          )}
          {error && !selectedUid && (
            <p className="mt-3 text-sm text-danger" role="alert">
              {error}
            </p>
          )}
        </section>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <section className="glass-card animate-fade-rise !p-0 overflow-hidden">
            <h2 className="border-b border-slate-200/60 px-4 py-3 text-sm font-medium text-slate-800">
              Participants ({participants.length})
            </h2>
            {participants.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted">No participants yet.</p>
            ) : (
              <ul className="divide-y divide-slate-200/60">
                {participants.map((entry) => (
                  <li key={entry.uid}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedUid(entry.uid);
                        setSuccess(null);
                        setError(null);
                      }}
                      className={`w-full px-4 py-3 text-left transition-all ${
                        selectedUid === entry.uid
                          ? "bg-[#E7F8F2] text-foreground"
                          : "text-muted hover:bg-white/70 hover:text-foreground"
                      }`}
                    >
                      <p className="text-sm font-medium">
                        {entry.displayName?.trim() || "Unnamed"}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs opacity-70">
                        {entry.uid}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="glass-card animate-fade-rise-delay">
            {!editor || !selectedUid ? (
              <p className="text-sm text-muted">
                Select a participant to edit authorization (
                <span className="font-mono text-xs">canReadFrom</span> /
                <span className="font-mono text-xs"> canSendTo</span>, media
                flags, historyAccessCutoff).
              </p>
            ) : (
              <form onSubmit={handleSave} className="flex flex-col gap-6">
                <div>
                  <h2 className="text-lg font-medium text-slate-800">
                    {editor.displayName.trim() || "Unnamed participant"}
                  </h2>
                  <p className="mt-1 font-mono text-xs text-muted">
                    {selectedUid}
                  </p>
                </div>

                <label className="flex flex-col gap-2">
                  <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                    Display name
                  </span>
                  <input
                    type="text"
                    value={editor.displayName}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev ? { ...prev, displayName: e.target.value } : prev
                      )
                    }
                    className="input-glass"
                  />
                </label>

                <fieldset className="flex flex-col gap-3">
                  <legend className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                    canReadFrom (readMessageFrom)
                  </legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={editor.canReadFrom.includes("ALL")}
                      onChange={(e) =>
                        toggleListValue("canReadFrom", "ALL", e.target.checked)
                      }
                      className="rounded border-slate-300 text-accent focus:ring-[#008069]"
                    />
                    ALL
                  </label>
                  {!editor.canReadFrom.includes("ALL") &&
                    otherUids.map((uid) => (
                      <label
                        key={`read-${uid}`}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={editor.canReadFrom.includes(uid)}
                          onChange={(e) =>
                            toggleListValue(
                              "canReadFrom",
                              uid,
                              e.target.checked
                            )
                          }
                          className="rounded border-slate-300 text-accent focus:ring-[#008069]"
                        />
                        <span className="font-mono text-xs">{uid}</span>
                      </label>
                    ))}
                </fieldset>

                <fieldset className="flex flex-col gap-3">
                  <legend className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                    canSendTo (sendMessageTo)
                  </legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={editor.canSendTo.includes("ALL")}
                      onChange={(e) =>
                        toggleListValue("canSendTo", "ALL", e.target.checked)
                      }
                      className="rounded border-slate-300 text-accent focus:ring-[#008069]"
                    />
                    ALL
                  </label>
                  {!editor.canSendTo.includes("ALL") &&
                    otherUids.map((uid) => (
                      <label
                        key={`send-${uid}`}
                        className="flex items-center gap-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={editor.canSendTo.includes(uid)}
                          onChange={(e) =>
                            toggleListValue(
                              "canSendTo",
                              uid,
                              e.target.checked
                            )
                          }
                          className="rounded border-slate-300 text-accent focus:ring-[#008069]"
                        />
                        <span className="font-mono text-xs">{uid}</span>
                      </label>
                    ))}
                </fieldset>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {(
                    [
                      ["allowLinks", "Allow links"],
                      ["allowFiles", "Allow files"],
                      ["allowImages", "Allow images"],
                      ["allowVideos", "Allow videos"],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={editor[key]}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, [key]: e.target.checked }
                              : prev
                          )
                        }
                        className="rounded border-slate-300 text-accent focus:ring-[#008069]"
                      />
                      {label}
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  {(
                    [
                      ["maxFileSizeMB", editor.maxFileSizeMB],
                      ["maxImageSizeMB", editor.maxImageSizeMB],
                      ["maxVideoSizeMB", editor.maxVideoSizeMB],
                    ] as const
                  ).map(([key, value]) => (
                    <label key={key} className="flex flex-col gap-2">
                      <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                        {key}
                      </span>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={value}
                        onChange={(e) =>
                          setEditor((prev) =>
                            prev
                              ? { ...prev, [key]: Number(e.target.value) }
                              : prev
                          )
                        }
                        className="input-glass"
                      />
                    </label>
                  ))}
                </div>

                <label className="flex flex-col gap-2">
                  <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                    historyAccessCutoff
                  </span>
                  <input
                    type="datetime-local"
                    value={editor.historyAccessCutoff}
                    onChange={(e) =>
                      setEditor((prev) =>
                        prev
                          ? {
                              ...prev,
                              historyAccessCutoff: e.target.value,
                            }
                          : prev
                      )
                    }
                    className="input-glass"
                    required
                  />
                </label>

                <button
                  type="submit"
                  disabled={saving || !active}
                  className="btn-pill btn-pill-primary py-3"
                >
                  {saving ? "Saving…" : "Save permissions"}
                </button>

                {selectedUid && success && (
                  <p className="text-sm text-accent" role="status">
                    {success}
                  </p>
                )}
                {selectedUid && error && (
                  <p className="text-sm text-danger" role="alert">
                    {error}
                  </p>
                )}
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
