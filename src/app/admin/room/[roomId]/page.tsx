"use client";

import { FormEvent, use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Copy,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MessageCircle,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Trash2,
  UnlockKeyhole,
  Users,
} from "lucide-react";
import {
  copyInviteToClipboard,
  emailInvite,
  generateRoomKey,
  hashPassword,
  isAdminUser,
  watchAuth,
} from "@/lib/auth";
import {
  canRemainInRoom,
  getChatroom,
  isRoomActive,
  isRoomLocked,
  lockChatroom,
  rotateRoomPassword,
  subscribeParticipants,
  terminateChatroom,
  unlockChatroom,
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

  async function handleToggleLock() {
    setError(null);
    setSuccess(null);
    try {
      if (isRoomLocked(room)) {
        await unlockChatroom(roomId);
        setRoom((prev) => (prev ? { ...prev, status: "active" } : prev));
        setSuccess("Room unlocked. Chat activity restored.");
      } else {
        await lockChatroom(roomId);
        setRoom((prev) => (prev ? { ...prev, status: "locked" } : prev));
        setSuccess(
          "Room locked. Admitted participants stay connected; chat activity is paused."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update room lock."
      );
    }
  }

  async function handleKillRoom() {
    const confirmed = window.confirm(
      `Delete / kill chatroom “${roomId}”? This permanently wipes all chat history, members, secrets, and media in Storage. Connected users will be ejected.`
    );
    if (!confirmed) return;

    setError(null);
    try {
      await terminateChatroom(roomId);
      setRoom(null);
      setParticipants([]);
      setSelectedUid(null);
      setEditor(null);
      setSuccess(
        "Room killed. Firestore history and Storage media were purged."
      );
      router.replace("/admin/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to kill room.");
    }
  }

  if (!authReady || !authorized) {
    return (
      <div className="app-shell flex items-center justify-center gap-2 text-muted">
        <LoaderCircle className="size-4 animate-spin" />
        Checking admin access…
      </div>
    );
  }

  const active = isRoomActive(room);
  const locked = isRoomLocked(room);
  const stayable = canRemainInRoom(room);

  return (
    <div className="app-shell">
      <header className="sticky top-0 z-40 border-b border-border bg-[rgba(255,255,255,0.86)] px-6 py-4 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="brand-mark !h-10 !w-10 !rounded-xl !shadow-none">
              <Settings2 className="size-5" strokeWidth={1.75} />
            </span>
            <div>
              <p className="font-display text-2xl tracking-tight text-ink">
                Anonymous
              </p>
              <p className="text-sm text-muted">
                Room permissions · {room?.title ?? roomId}
                {locked && <span className="ml-2 text-accent">locked</span>}
                {!stayable && room && (
                  <span className="ml-2 text-danger">terminated</span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {stayable && (
              <Link
                href={`/chat/${encodeURIComponent(roomId)}`}
                className="btn btn-soft"
              >
                <MessageCircle className="size-4" />
                Open chat
              </Link>
            )}
            <Link href="/admin/dashboard" className="btn btn-ghost">
              <ArrowLeft className="size-4" />
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl px-6 py-8">
        <section className="panel mb-6 p-5">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <ShieldCheck className="size-4 text-accent" />
            Room controls
          </h2>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={room?.allowSelfIdentify !== false}
                disabled={!stayable}
                onChange={(e) => void handleToggleSelfIdentify(e.target.checked)}
              />
              Allow self-identify
            </label>
            <button
              type="button"
              disabled={!stayable}
              onClick={() => void handleToggleLock()}
              className={`btn !px-3 !py-2 text-xs ${
                locked ? "btn-soft" : "btn-ghost"
              }`}
            >
              {locked ? (
                <UnlockKeyhole className="size-3.5" />
              ) : (
                <LockKeyhole className="size-3.5" />
              )}
              {locked ? "Unlock room" : "Lock room"}
            </button>
            <button
              type="button"
              disabled={!stayable}
              onClick={() => void handleRotateKey()}
              className="btn btn-ghost !px-3 !py-2 text-xs"
            >
              <RefreshCw className="size-3.5" />
              Regenerate access key
            </button>
            <button
              type="button"
              disabled={!stayable}
              onClick={() => void handleKillRoom()}
              className="btn btn-danger !px-3 !py-2 text-xs"
            >
              <Trash2 className="size-3.5" />
              Kill chatroom
            </button>
          </div>

          {rotatedKey && (
            <div className="mt-4 space-y-2 rounded-xl border border-accent/20 bg-accent-soft px-4 py-3 text-sm">
              <p className="flex items-center gap-2">
                <KeyRound className="size-3.5 text-accent" />
                New key: <strong className="font-mono">{rotatedKey}</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyInviteToClipboard(roomId, rotatedKey)}
                  className="btn btn-primary !px-3 !py-1.5 text-xs"
                >
                  <Copy className="size-3.5" />
                  Copy link + key
                </button>
                <button
                  type="button"
                  onClick={() => emailInvite(roomId, rotatedKey)}
                  className="btn btn-soft !px-3 !py-1.5 text-xs"
                >
                  <Mail className="size-3.5" />
                  Email invitation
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

        <div className="grid gap-6 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <section className="panel overflow-hidden">
            <h2 className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-medium">
              <Users className="size-4 text-accent" />
              Participants ({participants.length})
            </h2>
            {participants.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted">No participants yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {participants.map((entry) => (
                  <li key={entry.uid}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedUid(entry.uid);
                        setSuccess(null);
                        setError(null);
                      }}
                      className={`w-full px-4 py-3 text-left transition ${
                        selectedUid === entry.uid
                          ? "bg-accent-soft text-foreground"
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

          <section className="panel p-5 sm:p-6">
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
                  <h2 className="text-lg font-medium">
                    {editor.displayName.trim() || "Unnamed participant"}
                  </h2>
                  <p className="mt-1 font-mono text-xs text-muted">
                    {selectedUid}
                  </p>
                </div>

                <label className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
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
                    className="field field-plain"
                  />
                </label>

                <fieldset className="flex flex-col gap-3">
                  <legend className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                    canReadFrom (readMessageFrom)
                  </legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={editor.canReadFrom.includes("ALL")}
                      onChange={(e) =>
                        toggleListValue("canReadFrom", "ALL", e.target.checked)
                      }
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
                        />
                        <span className="font-mono text-xs">{uid}</span>
                      </label>
                    ))}
                </fieldset>

                <fieldset className="flex flex-col gap-3">
                  <legend className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                    canSendTo (sendMessageTo)
                  </legend>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={editor.canSendTo.includes("ALL")}
                      onChange={(e) =>
                        toggleListValue("canSendTo", "ALL", e.target.checked)
                      }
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
                        />
                        <span className="font-mono text-xs">{uid}</span>
                      </label>
                    ))}
                </fieldset>

                <div className="grid gap-4 sm:grid-cols-2">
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
                      />
                      {label}
                    </label>
                  ))}
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  {(
                    [
                      ["maxFileSizeMB", editor.maxFileSizeMB],
                      ["maxImageSizeMB", editor.maxImageSizeMB],
                      ["maxVideoSizeMB", editor.maxVideoSizeMB],
                    ] as const
                  ).map(([key, value]) => (
                    <label key={key} className="flex flex-col gap-2">
                      <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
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
                        className="field field-plain"
                      />
                    </label>
                  ))}
                </div>

                <label className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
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
                    className="field field-plain"
                    required
                  />
                </label>

                <button
                  type="submit"
                  disabled={saving || !stayable}
                  className="btn btn-primary py-3"
                >
                  {saving ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="size-4" />
                  )}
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
