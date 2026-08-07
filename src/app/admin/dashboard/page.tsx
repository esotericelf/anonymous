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
      `Delete / kill chatroom “${id}”? This terminates the room and wipes messages + members.`
    );
    if (!confirmed) return;

    setError(null);
    try {
      await terminateChatroom(id);
      setRooms((prev) =>
        prev.map((room) =>
          room.id === id ? { ...room, status: "terminated" } : room
        )
      );
      setSuccess(`Room “${id}” terminated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to terminate room.");
    }
  }

  async function handleLogout() {
    await logout();
    router.replace("/");
  }

  if (!authReady || !authorized) {
    return (
      <div className="app-shell flex items-center justify-center text-muted">
        Checking admin access…
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="glass-header px-6 py-5">
        <div className="animate-fade-rise mx-auto flex w-full max-w-3xl flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-display text-3xl tracking-tight text-slate-800">
              Anonymous
            </p>
            <p className="mt-1 text-sm text-muted">Admin dashboard</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="btn-pill btn-pill-ghost"
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-3xl px-6 py-10">
        <section className="glass-card animate-fade-rise">
          <h2 className="text-lg font-medium text-slate-800">Create chatroom</h2>
          <form
            onSubmit={handleCreateRoom}
            className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2"
          >
            <label className="flex flex-col gap-2">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                Room ID
              </span>
              <input
                type="text"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                required
                className="input-glass"
              />
            </label>

            <label className="flex flex-col gap-2">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                Room Title
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="input-glass"
              />
            </label>

            <label className="flex flex-col gap-2 sm:col-span-2">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                Access Key (auto-generated)
              </span>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="input-glass flex-1 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setPassword(generateRoomKey())}
                  className="btn-pill btn-pill-ghost shrink-0"
                >
                  Regenerate
                </button>
              </div>
            </label>

            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={allowSelfIdentify}
                onChange={(e) => setAllowSelfIdentify(e.target.checked)}
                className="rounded border-slate-300 text-accent focus:ring-[#008069]"
              />
              Allow self-identify (display names)
            </label>

            <button
              type="submit"
              disabled={loading}
              className="btn-pill btn-pill-primary py-3 sm:col-span-2"
            >
              {loading ? "Creating…" : "Create Room"}
            </button>
          </form>

          {createdInvite && (
            <div className="mt-5 space-y-3 rounded-2xl border border-[#D0F2E5] bg-[#E7F8F2]/80 px-4 py-3 text-sm backdrop-blur-sm">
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
                  className="btn-pill btn-pill-primary text-xs"
                >
                  Copy Link + Key
                </button>
                <button
                  type="button"
                  onClick={() =>
                    emailInvite(createdInvite.roomId, createdInvite.key)
                  }
                  className="btn-pill btn-pill-soft text-xs"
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

        <section className="animate-fade-rise-delay mt-10">
          <h2 className="text-lg font-medium text-slate-800">Existing rooms</h2>
          {rooms.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No rooms yet.</p>
          ) : (
            <ul className="glass-card mt-4 divide-y divide-slate-200/60 !p-0 overflow-hidden">
              {rooms.map((room) => (
                <li
                  key={room.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-800">
                      {room.title}
                    </p>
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
                          className="btn-pill btn-pill-ghost text-xs"
                        >
                          Open chat
                        </Link>
                        <Link
                          href={`/admin/room/${encodeURIComponent(room.id)}`}
                          className="btn-pill btn-pill-soft text-xs"
                        >
                          Manage
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleKillRoom(room.id)}
                          className="btn-pill btn-pill-danger text-xs"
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
