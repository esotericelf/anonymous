"use client";

import { use, useEffect, useState } from "react";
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
  isRoomLocked,
  lockChatroom,
  rotateRoomPassword,
  subscribeParticipants,
  terminateChatroom,
  unlockChatroom,
  updateRoomSettings,
  type Chatroom,
  type Participant,
} from "@/lib/crud";
import AdminPermissionMatrix from "@/components/AdminPermissionMatrix";
import HaloTop from "@/components/HaloTop";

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
      `Delete / kill chatroom “${roomId}”? This permanently wipes all chat history, members, secrets, and media in Storage. Connected users will be ejected.`
    );
    if (!confirmed) return;

    setError(null);
    try {
      await terminateChatroom(roomId);
      setRoom(null);
      setParticipants([]);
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
      <div className="workspace flex items-center justify-center gap-2 text-muted">
        <LoaderCircle className="size-4 animate-spin" />
        Checking admin access…
      </div>
    );
  }

  const locked = isRoomLocked(room);
  const stayable = canRemainInRoom(room);

  return (
    <div className="workspace !justify-start gap-6">
      <HaloTop
        shellClassName="max-w-6xl"
        subtitle={
          <>
            {room?.title ?? roomId}
            {locked && <span className="ml-2 text-accent">locked</span>}
            {!stayable && room && (
              <span className="ml-2 text-danger">terminated</span>
            )}
          </>
        }
        accessKey={roomId}
        actions={
          <>
            {stayable && (
              <Link
                href={`/chat/${encodeURIComponent(roomId)}`}
                className="icon-btn"
                title="Open chat"
                aria-label="Open chat"
              >
                <MessageCircle className="size-4" />
              </Link>
            )}
            <Link
              href="/admin/dashboard"
              className="btn btn-ghost !px-3 !py-1.5 text-xs"
            >
              <ArrowLeft className="size-3.5" />
              Dashboard
            </Link>
          </>
        }
      />

      <section className="deck animate-fade-rise space-y-4 !max-w-6xl">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="size-4 text-accent" />
          Room controls
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-medium">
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
          <div className="panel space-y-2 bg-accent-soft px-4 py-3 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <KeyRound className="size-3.5" />
              New key: <strong className="font-mono">{rotatedKey}</strong>
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyInviteToClipboard(roomId, rotatedKey)}
                className="btn btn-primary !px-3 !py-1.5 text-xs"
              >
                <Copy className="size-3.5" />
                Copy invite link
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
          <p className="text-sm font-medium" role="status">
            {success}
          </p>
        )}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="deck animate-fade-rise-delay space-y-4 !max-w-6xl">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl">
            <Users className="size-5" />
            Participant permission matrix
          </h2>
          <p className="mt-2 text-sm text-muted">
            Live from{" "}
            <span className="font-mono">chatrooms/{roomId}/participants</span>.
            Changes save to each member document.
          </p>
        </div>
        <AdminPermissionMatrix
          roomId={roomId}
          participants={participants}
          disabled={!stayable}
        />
      </section>
    </div>
  );
}
