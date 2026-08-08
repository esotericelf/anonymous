"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Copy,
  Hash,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Trash2,
  Type,
  UnlockKeyhole,
} from "lucide-react";
import {
  buildInviteLink,
  copyInviteToClipboard,
  emailInvite,
  generateRoomId,
  generateRoomKey,
  hashPassword,
  isAdminUser,
  logout,
  watchAuth,
} from "@/lib/auth";
import {
  createRoom,
  getChatroom,
  isRoomLocked,
  listChatrooms,
  lockChatroom,
  terminateChatroom,
  unlockChatroom,
  type Chatroom,
} from "@/lib/crud";
import { purgeRoomPermanently } from "@/lib/deleteRoomPermanently";

export default function AdminDashboardPage() {
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [rooms, setRooms] = useState<Chatroom[]>([]);
  const [roomId, setRoomId] = useState("");
  const [title, setTitle] = useState("");
  const [password, setPassword] = useState(() => generateRoomKey());
  const [allowSelfIdentify, setAllowSelfIdentify] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<{
    roomId: string;
    key: string;
  } | null>(null);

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

    async function loadRooms() {
      try {
        const nextRooms = await listChatrooms();
        if (!cancelled) {
          setRooms(nextRooms.sort((a, b) => a.id.localeCompare(b.id)));
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Failed to load rooms."
          );
        }
      }
    }

    void loadRooms();

    return () => {
      cancelled = true;
    };
  }, [authorized]);

  async function allocateRoomId(preferred: string): Promise<string> {
    if (preferred) {
      const existing = await getChatroom(preferred);
      if (existing) {
        throw new Error(`Room ID “${preferred}” is already in use.`);
      }
      return preferred;
    }

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = generateRoomId();
      const existing = await getChatroom(candidate);
      if (!existing) return candidate;
    }

    throw new Error("Could not allocate a unique room ID. Try again.");
  }

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setCreatedInvite(null);
    setLoading(true);

    try {
      const trimmedTitle = title.trim();
      const key = password.trim() || generateRoomKey();

      if (!trimmedTitle) {
        throw new Error("Room title is required.");
      }

      const allocatedId = await allocateRoomId(roomId.trim());
      const passwordHash = await hashPassword(key);
      await createRoom(allocatedId, trimmedTitle, passwordHash, {
        allowSelfIdentify,
      });

      setCreatedInvite({ roomId: allocatedId, key });
      setSuccess(`Room “${allocatedId}” created.`);
      setRoomId("");
      setTitle("");
      setPassword(generateRoomKey());

      const nextRooms = await listChatrooms();
      setRooms(nextRooms.sort((a, b) => a.id.localeCompare(b.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create room.");
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleLock(room: Chatroom) {
    setError(null);
    setSuccess(null);
    try {
      if (isRoomLocked(room)) {
        await unlockChatroom(room.id);
        setRooms((prev) =>
          prev.map((entry) =>
            entry.id === room.id ? { ...entry, status: "active" } : entry
          )
        );
        setSuccess(`Room “${room.id}” unlocked. Chat activity restored.`);
      } else {
        await lockChatroom(room.id);
        setRooms((prev) =>
          prev.map((entry) =>
            entry.id === room.id ? { ...entry, status: "locked" } : entry
          )
        );
        setSuccess(
          `Room “${room.id}” locked. Participants stay connected; chat activity is paused.`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update room lock."
      );
    }
  }

  async function handleKillRoom(id: string) {
    const confirmed = window.confirm(
      `Delete / kill chatroom “${id}”? This permanently wipes all chat history, members, secrets, and media in Storage. This cannot be undone.`
    );
    if (!confirmed) return;

    setError(null);
    try {
      await terminateChatroom(id);
      setRooms((prev) => prev.filter((room) => room.id !== id));
      setSuccess(
        `Room “${id}” killed. Firestore history and Storage media were purged.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to kill room.");
    }
  }

  async function handlePurgeTerminatedRoom(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to permanently delete this room and all its stored message history?"
    );
    if (!confirmed) return;

    setError(null);
    setSuccess(null);
    try {
      await purgeRoomPermanently(id);
      setRooms((prev) => prev.filter((room) => room.id !== id));
      setSuccess(
        `Room “${id}” permanently deleted. Remnant Firestore docs and Storage media were purged.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to permanently delete room."
      );
    }
  }

  async function handleLogout() {
    await logout();
    router.replace("/");
  }

  if (!authReady || !authorized) {
    return (
      <div className="app-shell flex items-center justify-center gap-2 text-muted">
        <LoaderCircle className="size-4 animate-spin" />
        Checking admin access…
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="sticky top-0 z-40 px-6 py-4">
        <div className="floating-nav mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="brand-mark !h-10 !w-10">
              <ShieldCheck className="size-5" strokeWidth={2.25} />
            </span>
            <div>
              <p className="font-display text-2xl tracking-tight text-ink">
                Anonymous
              </p>
              <p className="text-sm text-muted">Admin dashboard</p>
            </div>
          </div>
          <button type="button" onClick={handleLogout} className="btn btn-ghost">
            <LogOut className="size-4" />
            Sign out
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl px-6 py-10">
        <section className="panel animate-fade-rise p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-lg font-medium">
            <Plus className="size-4 text-accent" />
            Create chatroom
          </h2>
          <form
            onSubmit={handleCreateRoom}
            className="mt-6 grid gap-5 sm:grid-cols-2"
          >
            <label className="flex flex-col gap-2 sm:col-span-1">
              <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                Room ID
                <span className="ml-1 normal-case tracking-normal opacity-70">
                  optional
                </span>
              </span>
              <span className="relative">
                <Hash className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  placeholder="Leave blank for random"
                  autoComplete="off"
                  className="field"
                />
              </span>
            </label>

            <label className="flex flex-col gap-2 sm:col-span-1">
              <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                Room title
              </span>
              <span className="relative">
                <Type className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  className="field"
                />
              </span>
            </label>

            <label className="flex flex-col gap-2 sm:col-span-2">
              <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                Access key
              </span>
              <div className="flex gap-2">
                <span className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="field font-mono"
                  />
                </span>
                <button
                  type="button"
                  onClick={() => setPassword(generateRoomKey())}
                  className="btn btn-ghost shrink-0"
                >
                  <RefreshCw className="size-4" />
                  Regenerate
                </button>
              </div>
            </label>

            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={allowSelfIdentify}
                onChange={(e) => setAllowSelfIdentify(e.target.checked)}
              />
              Allow self-identify (display names)
            </label>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary sm:col-span-2 py-3"
            >
              {loading ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              {loading ? "Creating…" : "Create room"}
            </button>
          </form>

          {createdInvite && (
            <div className="mt-5 space-y-3 panel bg-accent-soft px-4 py-3 text-sm">
              <p role="status">
                Share Room ID <strong>{createdInvite.roomId}</strong> and key{" "}
                <strong className="font-mono">{createdInvite.key}</strong>
              </p>
              <p className="break-all font-mono text-xs text-muted">
                {buildInviteLink(createdInvite.roomId, createdInvite.key)}
              </p>
              <p className="text-xs text-muted">
                Recipients who open the invite link are signed in anonymously and
                admitted to the room automatically.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void copyInviteToClipboard(
                      createdInvite.roomId,
                      createdInvite.key
                    )
                  }
                  className="btn btn-primary !px-3 !py-2 text-xs"
                >
                  <Copy className="size-3.5" />
                  Copy invite link
                </button>
                <button
                  type="button"
                  onClick={() =>
                    emailInvite(createdInvite.roomId, createdInvite.key)
                  }
                  className="btn btn-soft !px-3 !py-2 text-xs"
                >
                  <Mail className="size-3.5" />
                  Email invitation
                </button>
              </div>
            </div>
          )}

          {success && !createdInvite && (
            <p className="mt-5 text-sm text-accent" role="status">
              {success}
            </p>
          )}
          {error && (
            <p className="mt-5 text-sm text-danger" role="alert">
              {error}
            </p>
          )}
        </section>

        <section className="animate-fade-rise-delay mt-10">
          <h2 className="flex items-center gap-2 text-lg font-medium">
            <MessageCircle className="size-4 text-accent" />
            Existing rooms
          </h2>
          {rooms.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No rooms yet.</p>
          ) : (
            <ul className="panel mt-4 divide-y divide-border overflow-hidden">
              {rooms.map((room) => (
                <li
                  key={room.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div>
                    <p className="text-sm font-medium">{room.title}</p>
                    <p className="mt-0.5 font-mono text-xs text-muted">
                      {room.id}
                      {isRoomLocked(room) && (
                        <span className="ml-2 text-accent">locked</span>
                      )}
                      {room.status === "terminated" && (
                        <span className="ml-2 text-danger">terminated</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {room.status === "terminated" ? (
                      <button
                        type="button"
                        title="Purge / Delete Permanently"
                        aria-label={`Purge / Delete Permanently room ${room.id}`}
                        onClick={() => void handlePurgeTerminatedRoom(room.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg p-1.5 text-sm text-red-500 hover:bg-red-50"
                      >
                        <Trash2 className="size-4" />
                        Purge
                      </button>
                    ) : (
                      <>
                        <Link
                          href={`/chat/${encodeURIComponent(room.id)}`}
                          className="btn btn-ghost !px-3 !py-1.5 text-xs"
                        >
                          <MessageCircle className="size-3.5" />
                          Open chat
                        </Link>
                        <Link
                          href={`/admin/room/${encodeURIComponent(room.id)}`}
                          className="btn btn-soft !px-3 !py-1.5 text-xs"
                        >
                          <Settings2 className="size-3.5" />
                          Manage
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleToggleLock(room)}
                          className={`btn !px-3 !py-1.5 text-xs ${
                            isRoomLocked(room) ? "btn-soft" : "btn-ghost"
                          }`}
                        >
                          {isRoomLocked(room) ? (
                            <UnlockKeyhole className="size-3.5" />
                          ) : (
                            <LockKeyhole className="size-3.5" />
                          )}
                          {isRoomLocked(room) ? "Unlock" : "Lock"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleKillRoom(room.id)}
                          className="btn btn-danger !px-3 !py-1.5 text-xs"
                        >
                          <Trash2 className="size-3.5" />
                          Kill
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
