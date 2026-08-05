"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { hashPassword, loginAnonymously, loginAsAdmin } from "@/lib/auth";
import {
  DEFAULT_PARTICIPANT_PERMISSIONS,
  getChatroom,
  isRoomActive,
  joinRoomAsParticipant,
  participantExists,
  updateDisplayName,
} from "@/lib/crud";

type PortalTab = "user" | "admin";

function HomePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<PortalTab>("user");
  const [roomId, setRoomId] = useState("");
  const [roomPassword, setRoomPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fromQuery = searchParams.get("room");
    if (fromQuery) setRoomId(fromQuery);
  }, [searchParams]);

  async function handleUserJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const trimmedRoomId = roomId.trim();
      if (!trimmedRoomId || !roomPassword) {
        throw new Error("Room ID and password are required.");
      }

      const user = await loginAnonymously();
      const room = await getChatroom(trimmedRoomId);

      if (!room) {
        throw new Error("Room not found.");
      }
      if (!isRoomActive(room)) {
        throw new Error("This room has been terminated.");
      }

      const passwordHash = await hashPassword(roomPassword);
      if (room.passwordHash !== passwordHash) {
        throw new Error("Incorrect room password.");
      }

      const alreadyJoined = await participantExists(trimmedRoomId, user.uid);
      if (!alreadyJoined) {
        await joinRoomAsParticipant(
          trimmedRoomId,
          user.uid,
          DEFAULT_PARTICIPANT_PERMISSIONS,
          new Date()
        );
      }

      const name = displayName.trim();
      if (name) {
        if (room.allowSelfIdentify === false) {
          throw new Error("Self-identification is disabled for this room.");
        }
        await updateDisplayName(trimmedRoomId, user.uid, name);
      }

      router.push(`/chat/${encodeURIComponent(trimmedRoomId)}`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to join room.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAdminLogin() {
    setError(null);
    setLoading(true);

    try {
      await loginAsAdmin();
      router.push("/admin/dashboard");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Admin sign-in failed.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-full flex-1 flex-col bg-background">
      <header className="bg-header px-6 py-5 text-white">
        <p className="font-display text-3xl tracking-tight sm:text-4xl">
          Anonymous
        </p>
        <p className="mt-1 text-sm text-white/80">
          Enter a private room, or open the admin portal.
        </p>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-6 py-10">
        <div className="flex gap-1 border-b border-border">
          <button
            type="button"
            onClick={() => {
              setTab("user");
              setError(null);
            }}
            className={`px-4 py-2.5 text-sm transition-colors ${
              tab === "user"
                ? "border-b-2 border-accent text-accent"
                : "text-muted hover:text-foreground"
            }`}
          >
            User Join
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("admin");
              setError(null);
            }}
            className={`px-4 py-2.5 text-sm transition-colors ${
              tab === "admin"
                ? "border-b-2 border-accent text-accent"
                : "text-muted hover:text-foreground"
            }`}
          >
            Admin Portal
          </button>
        </div>

        <div className="mt-6 border border-border bg-surface p-6 shadow-sm sm:p-8">
          {tab === "user" ? (
            <form onSubmit={handleUserJoin} className="flex flex-col gap-5">
              <label className="flex flex-col gap-2">
                <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                  Room ID
                </span>
                <input
                  type="text"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                  autoComplete="off"
                  required
                  className="rounded-md border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                  Room Password
                </span>
                <input
                  type="password"
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  className="rounded-md border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
                />
              </label>

              <label className="flex flex-col gap-2">
                <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted">
                  Display Name / Identity
                  <span className="ml-1 normal-case tracking-normal opacity-70">
                    (optional)
                  </span>
                </span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  autoComplete="nickname"
                  className="rounded-md border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
                />
              </label>

              <button
                type="submit"
                disabled={loading}
                className="mt-1 rounded-md bg-accent px-4 py-3 text-sm font-medium text-white transition hover:bg-accent-hover disabled:opacity-60"
              >
                {loading ? "Joining…" : "Join Room"}
              </button>
            </form>
          ) : (
            <div className="flex flex-col gap-5">
              <p className="text-sm leading-relaxed text-muted">
                Sign in with the authorized Google account (
                <span className="font-mono text-xs">esoteric.elf@gmail.com</span>
                ) to manage rooms.
              </p>
              <button
                type="button"
                onClick={handleAdminLogin}
                disabled={loading}
                className="rounded-md bg-accent px-4 py-3 text-sm font-medium text-white transition hover:bg-accent-hover disabled:opacity-60"
              >
                {loading ? "Signing in…" : "Sign in with Google"}
              </button>
            </div>
          )}

          {error && (
            <p className="mt-5 text-sm text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-full flex-1 items-center justify-center text-muted">
          Loading…
        </div>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}
