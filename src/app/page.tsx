"use client";

import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DoorOpen,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import {
  joinRoomSecure,
  loginAnonymously,
  loginAsAdmin,
  formatAuthError,
} from "@/lib/auth";

type PortalTab = "user" | "admin";

function HomePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<PortalTab>("user");
  const [roomId, setRoomId] = useState("");
  const [roomPassword, setRoomPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [autoJoining, setAutoJoining] = useState(false);
  const autoJoinStarted = useRef(false);

  useEffect(() => {
    const fromQuery = searchParams.get("room");
    const keyFromQuery = searchParams.get("key");
    if (fromQuery) setRoomId(fromQuery);
    if (keyFromQuery) setRoomPassword(keyFromQuery);
  }, [searchParams]);

  /** Invite links: /?room=ID&key=KEY → anonymous auth + trusted join + chat. */
  useEffect(() => {
    const fromQuery = searchParams.get("room")?.trim();
    const keyFromQuery = searchParams.get("key") ?? "";
    if (!fromQuery || !keyFromQuery || autoJoinStarted.current) return;

    autoJoinStarted.current = true;
    setTab("user");
    setAutoJoining(true);
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        await loginAnonymously();
        await joinRoomSecure({
          roomId: fromQuery,
          password: keyFromQuery,
        });
        router.replace(`/chat/${encodeURIComponent(fromQuery)}`);
      } catch (err) {
        setError(formatAuthError(err, "Failed to join room from invite link."));
        setAutoJoining(false);
        setLoading(false);
        // Keep room/key filled so the recipient can retry or edit.
      }
    })();
  }, [searchParams, router]);

  /** User Join — Anonymous Auth only, then trusted joinRoom callable. */
  async function handleUserJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      const trimmedRoomId = roomId.trim();
      const requestedName = displayName.trim();
      if (!trimmedRoomId || !roomPassword) {
        throw new Error("Room ID and password are required.");
      }

      // Path A: anonymous room entry (never Google / never Admin SDK on client)
      const user = await loginAnonymously();

      const joinResult = await joinRoomSecure({
        roomId: trimmedRoomId,
        password: roomPassword,
        displayName: requestedName,
      });

      if (joinResult.displayNameRestricted && requestedName) {
        const fallback =
          joinResult.assignedDisplayName ||
          `User_${user.uid.slice(0, 5)}`;
        setDisplayName(fallback);
        setNotice(
          "Custom display names are restricted by the admin. You will enter as an anonymous UID."
        );
        await new Promise((resolve) => window.setTimeout(resolve, 1400));
      }

      router.push(`/chat/${encodeURIComponent(trimmedRoomId)}`);
    } catch (err) {
      setError(formatAuthError(err, "Failed to join room."));
    } finally {
      setLoading(false);
    }
  }

  /** Admin Portal — Google OAuth only. */
  async function handleAdminLogin() {
    setError(null);
    setLoading(true);

    try {
      await loginAsAdmin();
      router.push("/admin/dashboard");
    } catch (err) {
      setError(formatAuthError(err, "Admin sign-in failed."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-shell overflow-hidden">
      <main className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-10 sm:max-w-lg sm:px-6 sm:py-14">
        <div className="animate-fade-rise flex flex-col items-start gap-4">
          <span className="brand-mark" aria-hidden>
            <MessageCircle className="size-6" strokeWidth={2.25} />
          </span>
          <div>
            <h1 className="font-display text-[3.25rem] leading-[0.95] text-ink sm:text-6xl">
              Anonymous
            </h1>
            <p className="mt-3 max-w-sm text-[0.95rem] font-medium leading-relaxed text-muted sm:text-base">
              Private rooms for quiet conversations.
            </p>
          </div>
        </div>

        <div className="animate-fade-rise-delay mt-8 space-y-4 sm:mt-9 sm:space-y-5">
          <div className="segment" role="tablist" aria-label="Portal mode">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "user"}
              data-active={tab === "user"}
              onClick={() => {
                setTab("user");
                setError(null);
              }}
              className="segment-btn"
            >
              <DoorOpen className="size-4" />
              Join room
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "admin"}
              data-active={tab === "admin"}
              onClick={() => {
                setTab("admin");
                setError(null);
              }}
              className="segment-btn"
            >
              <ShieldCheck className="size-4" />
              Admin
            </button>
          </div>

          <div className="panel p-6 sm:p-7">
            {autoJoining ? (
              <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-muted">
                <LoaderCircle className="size-5 animate-spin text-accent" />
                <p>Opening your invite and admitting you to the room…</p>
              </div>
            ) : tab === "user" ? (
              <form onSubmit={handleUserJoin} className="flex flex-col gap-4">
                <label className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                    Room ID
                  </span>
                  <span className="relative">
                    <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                    <input
                      type="text"
                      value={roomId}
                      onChange={(e) => setRoomId(e.target.value)}
                      autoComplete="off"
                      required
                      placeholder="room-id"
                      className="field"
                    />
                  </span>
                </label>

                <label className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                    Room password
                  </span>
                  <span className="relative">
                    <LockKeyhole className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                    <input
                      type="password"
                      value={roomPassword}
                      onChange={(e) => setRoomPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                      placeholder="Access key"
                      className="field"
                    />
                  </span>
                </label>

                <label className="flex flex-col gap-2">
                  <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                    Display name
                    <span className="ml-1 normal-case tracking-normal opacity-70">
                      optional
                    </span>
                  </span>
                  <span className="relative">
                    <UserRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      autoComplete="nickname"
                      placeholder="How others see you"
                      className="field"
                    />
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary mt-1 py-3"
                >
                  {loading ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <DoorOpen className="size-4" />
                  )}
                  {loading ? "Joining…" : "Enter room"}
                </button>
              </form>
            ) : (
              <div className="flex flex-col gap-5">
                <p className="text-sm leading-relaxed text-muted">
                  Sign in with the authorized Google account to create rooms and
                  manage participant permissions.
                </p>
                <button
                  type="button"
                  onClick={handleAdminLogin}
                  disabled={loading}
                  className="btn btn-primary py-3"
                >
                  {loading ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="size-4" />
                  )}
                  {loading ? "Signing in…" : "Sign in with Google"}
                </button>
              </div>
            )}

            {notice && (
              <p
                className="panel mt-5 bg-accent-soft px-3 py-2 text-sm font-medium text-ink"
                role="status"
              >
                {notice}
              </p>
            )}
            {error && (
              <p className="mt-5 text-sm text-danger" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="app-shell flex items-center justify-center gap-2 text-muted">
          <LoaderCircle className="size-4 animate-spin" />
          Loading…
        </div>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}
