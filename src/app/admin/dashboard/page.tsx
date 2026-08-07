"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  copyInviteToClipboard,
  emailInvite,
  generateRoomKey,
  hashPassword,
  isAdminUser,
  logout,
  watchAuth,
} from "@/lib/auth";
import {
  createRoom,
  listChatrooms,
  terminateChatroom,
  type Chatroom,
} from "@/lib/crud";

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

  async function handleCreateRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setCreatedInvite(null);
    setLoading(true);

    try {
      const trimmedId = roomId.trim();
      const trimmedTitle = title.trim();
      const key = password.trim() || generateRoomKey();

      if (!trimmedId || !trimmedTitle) {
        throw new Error("Room ID and title are required.");
      }

      const passwordHash = await hashPassword(key);
      await createRoom(trimmedId, trimmedTitle, passwordHash, {
        allowSelfIdentify,
      });

      setCreatedInvite({ roomId: trimmedId, key });
      setSuccess(`Room “${trimmedId}” created.`);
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

  async function handleLogout() {
    await logout();
    router.replace("/");
  }

  if (!authReady || !authorized) {
    return (
      <div className="flex min-h-full flex-1 items-center justify-center bg-background text-muted">
        Checking admin access…
      </div>
    );
  }

  return (
    <div className="min-h-full flex-1 bg-background">
      <header className="bg-header px-6 py-5 text-white">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-display text-3xl tracking-tight">Anonymous</p>
            <p className="mt-1 text-sm text-white/80">Admin dashboard</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-md border border-white/30 px-3 py-2 text-sm text-white/90 transition hover:bg-white/10"
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl px-6 py-10">
        <section className="border border-border bg-surface p-6 shadow-sm sm:p-8">
          <h2 className="text-lg font-medium">Create chatroom</h2>
          <form
            onSubmit={handleCreateRoom}
            className="mt-6 grid gap-5 sm:grid-cols-2"
          >
            <label className="flex flex-col gap-2 sm:col-span-1">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                Room ID
              </span>
              <input
                type="text"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                required
                className="rounded-md border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
              />
            </label>

            <label className="flex flex-col gap-2 sm:col-span-1">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                Room Title
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="rounded-md border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
              />
            </label>

            <label className="flex flex-col gap-2 sm:col-span-2">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                Access Key (auto-generated)
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="flex-1 rounded-md border border-border bg-background px-3 py-2.5 font-mono text-sm outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={() => setPassword(generateRoomKey())}
                  className="rounded-md border border-border px-3 py-2 text-sm text-muted hover:text-foreground"
                >
                  Regenerate
                </button>
              </div>
            </label>

            <label className="flex items-center gap-2 sm:col-span-2 text-sm">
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
              className="sm:col-span-2 rounded-md bg-accent px-4 py-3 text-sm font-medium text-white transition hover:bg-accent-hover disabled:opacity-60"
            >
              {loading ? "Creating…" : "Create Room"}
            </button>
          </form>

          {createdInvite && (
            <div className="mt-5 space-y-3 border border-accent/30 bg-[#e7f8f2] px-4 py-3 text-sm">
              <p role="status">
                Share Room ID <strong>{createdInvite.roomId}</strong> and key{" "}
                <strong className="font-mono">{createdInvite.key}</strong>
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
                  className="rounded-md bg-accent px-3 py-2 text-xs font-medium text-white"
                >
                  Copy Link + Key
                </button>
                <button
                  type="button"
                  onClick={() =>
                    emailInvite(createdInvite.roomId, createdInvite.key)
                  }
                  className="rounded-md border border-accent px-3 py-2 text-xs font-medium text-accent"
                >
                  Email Invitation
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

        <section className="mt-10">
          <h2 className="text-lg font-medium">Existing rooms</h2>
          {rooms.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No rooms yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border border border-border bg-surface">
              {rooms.map((room) => (
                <li
                  key={room.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div>
                    <p className="text-sm font-medium">{room.title}</p>
                    <p className="mt-0.5 font-mono text-xs text-muted">
                      {room.id}
                      {room.status === "terminated" && (
                        <span className="ml-2 text-danger">terminated</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {room.status !== "terminated" && (
                      <>
                        <Link
                          href={`/chat/${encodeURIComponent(room.id)}`}
                          className="rounded-md border border-border px-3 py-1.5 text-xs text-muted transition hover:border-accent hover:text-accent"
                        >
                          Open chat
                        </Link>
                        <Link
                          href={`/admin/room/${encodeURIComponent(room.id)}`}
                          className="rounded-md bg-accent/10 px-3 py-1.5 text-xs text-accent"
                        >
                          Manage
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleKillRoom(room.id)}
                          className="rounded-md border border-danger/40 px-3 py-1.5 text-xs text-danger"
                        >
                          Delete / Kill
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
