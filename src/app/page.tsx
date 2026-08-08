"use client";

import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  DoorOpen,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import {
  joinRoomSecure,
  loginAnonymously,
  loginAsAdmin,
  formatAuthError,
} from "@/lib/auth";
import HaloTop from "@/components/HaloTop";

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
      }
    })();
  }, [searchParams, router]);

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
    <div className="flex min-h-screen flex-col items-center justify-start bg-[#F8FAFC] px-4 pt-24 pb-12 space-y-6 [background-image:var(--ambient)]">
      <HaloTop
        subtitle="Private rooms for quiet conversations"
        accessKey={roomId.trim() || undefined}
      />

      <main className="mx-auto flex w-full max-w-md animate-fade-rise flex-col items-center space-y-6 pt-2 sm:pt-4">
        {/* 1. Header Section */}
        <div className="space-y-2 text-center">
          <div className="mb-2 inline-flex items-center justify-center rounded-2xl border border-emerald-100 bg-emerald-50 p-3 text-emerald-600 shadow-sm">
            <ShieldCheck className="h-8 w-8" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Anonymous
          </h1>
          <p className="text-sm font-medium text-slate-500">
            Private rooms for quiet conversations
          </p>
        </div>

        {/* 2. Login Tab / Access Box — attached directly below header */}
        <div className="w-full space-y-4 rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xl shadow-slate-200/50 sm:p-6">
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

          {autoJoining ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-muted">
              <LoaderCircle className="size-5 animate-spin text-accent" />
              <p>Opening your invite and admitting you to the room…</p>
            </div>
          ) : tab === "user" ? (
            <form onSubmit={handleUserJoin} className="flex flex-col gap-4">
              <label className="flex flex-col gap-2">
                <span className="font-mono text-[11px] tracking-wide text-slate-500 uppercase">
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
                    className="field font-mono"
                  />
                </span>
              </label>

              <label className="flex flex-col gap-2">
                <span className="font-mono text-[11px] tracking-wide text-slate-500 uppercase">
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
                    className="field font-mono"
                  />
                </span>
              </label>

              <label className="flex flex-col gap-2">
                <span className="font-mono text-[11px] tracking-wide text-slate-500 uppercase">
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
                className="btn btn-primary mt-1 w-full py-2.5"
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
                className="btn btn-primary w-full py-2.5"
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
              className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-ink"
              role="status"
            >
              {notice}
            </p>
          )}
          {error && (
            <p className="text-sm text-danger" role="alert">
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
        <div className="flex min-h-screen items-center justify-center gap-2 bg-[#F8FAFC] text-muted [background-image:var(--ambient)]">
          <LoaderCircle className="size-4 animate-spin" />
          Loading…
        </div>
      }
    >
      <HomePageContent />
    </Suspense>
  );
}
