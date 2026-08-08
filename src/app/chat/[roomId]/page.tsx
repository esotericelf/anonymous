"use client";

import {
  FormEvent,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import {
  ArrowLeft,
  FileIcon,
  ImageIcon,
  LinkIcon,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  Printer,
  Search,
  Send,
  Settings2,
  Shield,
  Star,
  UserRound,
  Video,
  X,
  Download,
} from "lucide-react";
import {
  ADMIN_EMAIL,
  isAdminUser,
  purgeClientSession,
  watchAuth,
} from "@/lib/auth";
import {
  DEFAULT_PARTICIPANT_PERMISSIONS,
  assertSendAuthorization,
  canRemainInRoom,
  getParticipant,
  isRoomLocked,
  participantLabel,
  sendMessage,
  subscribeChatroom,
  subscribeMessages,
  subscribeParticipants,
  toggleFavoriteMessage,
  updateDisplayName,
  uploadMedia,
  type Chatroom,
  type Message,
  type Participant,
  type ParticipantPermissions,
} from "@/lib/crud";
import UserRoomConfigPanel from "@/components/UserRoomConfigPanel";
import type { User } from "firebase/auth";

function fileSizeMB(file: File): number {
  return file.size / (1024 * 1024);
}

function formatTimestamp(value: Message["timestamp"]): string {
  if (!value) return "";
  const date =
    typeof value?.toDate === "function"
      ? value.toDate()
      : value instanceof Date
        ? value
        : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString();
}

export default function ChatRoomPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = use(params);
  const router = useRouter();
  const threadRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [room, setRoom] = useState<Chatroom | null>(null);
  const [permissions, setPermissions] = useState<ParticipantPermissions>(
    DEFAULT_PARTICIPANT_PERMISSIONS
  );
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [linkMode, setLinkMode] = useState(false);
  const [selectedRecipients, setSelectedRecipients] = useState<string[]>([
    "ALL",
  ]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showIdentity, setShowIdentity] = useState(false);
  const [showRoomConfig, setShowRoomConfig] = useState(false);
  const [identityDraft, setIdentityDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bootingOut, setBootingOut] = useState(false);

  const admin = isAdminUser(user);
  const allowSelfIdentify = room?.allowSelfIdentify !== false;

  const selfParticipant = useMemo(
    () => participants.find((entry) => entry.uid === user?.uid) ?? null,
    [participants, user?.uid]
  );

  useEffect(() => {
    if (!selfParticipant) return;
    setPermissions(selfParticipant.permissions);
    setIdentityDraft(selfParticipant.displayName ?? "");
  }, [selfParticipant]);

  const participantNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of participants) {
      map.set(entry.uid, participantLabel(entry));
    }
    return map;
  }, [participants]);

  const canSendToAll = permissions.canSendTo.includes("ALL");
  const restrictedRecipients = permissions.canSendTo.filter(
    (id) => id !== "ALL"
  );

  useEffect(() => {
    const unsubscribe = watchAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser && !bootingOut) {
        router.replace("/");
      }
    });
    return unsubscribe;
  }, [router, bootingOut]);

  useEffect(() => {
    if (!authReady || !user) return;

    let cancelled = false;

    async function bootstrap() {
      try {
        const self = await getParticipant(roomId, user!.uid);
        if (cancelled) return;

        if (self) {
          setPermissions(self.permissions);
          setIdentityDraft(self.displayName ?? "");
          setSelectedRecipients(
            self.permissions.canSendTo.includes("ALL")
              ? ["ALL"]
              : self.permissions.canSendTo.slice(0, 1)
          );
        } else if (user!.email === ADMIN_EMAIL) {
          setPermissions(DEFAULT_PARTICIPANT_PERMISSIONS);
          setSelectedRecipients(["ALL"]);
        } else {
          setLoadError("You are not a participant in this room.");
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Failed to load room."
          );
        }
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [authReady, roomId, user]);

  useEffect(() => {
    if (!authReady || !user || loadError) return;

    return subscribeChatroom(roomId, (nextRoom) => {
      // Kill / missing room: leave. Locked rooms keep admitted sessions.
      if (!canRemainInRoom(nextRoom)) {
        setBootingOut(true);
        void (async () => {
          await purgeClientSession();
          router.replace(`/?room=${encodeURIComponent(roomId)}`);
        })();
        return;
      }

      setRoom(nextRoom);
    });
  }, [authReady, user, roomId, loadError, router]);

  useEffect(() => {
    if (!authReady || !user || loadError || bootingOut) return;
    return subscribeMessages(roomId, setMessages);
  }, [authReady, user, roomId, loadError, bootingOut]);

  useEffect(() => {
    if (!authReady || !user || loadError || bootingOut) return;
    return subscribeParticipants(roomId, setParticipants);
  }, [authReady, user, roomId, loadError, bootingOut]);

  const filteredMessages = useMemo(() => {
    let list = messages;

    if (admin && showFavoritesOnly) {
      list = list.filter((message) => message.isBookmarkedByAdmin);
    }

    if (admin && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (message) =>
          message.text?.toLowerCase().includes(q) ||
          message.senderId.toLowerCase().includes(q) ||
          (participantNameByUid.get(message.senderId) ?? "")
            .toLowerCase()
            .includes(q)
      );
    }

    return list;
  }, [
    messages,
    admin,
    showFavoritesOnly,
    searchQuery,
    participantNameByUid,
  ]);

  const resolveRecipients = useCallback((): string[] => {
    if (canSendToAll && selectedRecipients.includes("ALL")) {
      return ["ALL"];
    }
    const chosen = selectedRecipients.filter((id) => id !== "ALL");
    if (chosen.length === 0) {
      throw new Error("Select at least one recipient.");
    }
    return chosen;
  }, [canSendToAll, selectedRecipients]);

  async function handleSendText(event: FormEvent) {
    event.preventDefault();
    if (!user || !text.trim()) return;

    setError(null);
    setSending(true);

    try {
      if (isRoomLocked(room)) {
        throw new Error("This room is locked. Chat activity is disabled.");
      }

      const recipientIds = resolveRecipients();
      const trimmed = text.trim();
      const type = linkMode ? "link" : "text";

      assertSendAuthorization({
        permissions,
        recipientIds,
        type,
        isAdmin: admin,
      });

      await sendMessage(roomId, {
        senderId: user.uid,
        recipientIds,
        type,
        text: trimmed,
      });
      setText("");
      setLinkMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  }

  async function handleMediaUpload(
    file: File | undefined,
    mediaType: "images" | "videos" | "files",
    messageType: "image" | "video" | "file"
  ) {
    if (!user || !file) return;
    setError(null);

    try {
      if (isRoomLocked(room)) {
        throw new Error("This room is locked. Chat activity is disabled.");
      }

      const recipientIds = resolveRecipients();
      const size = fileSizeMB(file);

      // Cascade: recipients first, then media flags + size — fail before upload
      assertSendAuthorization({
        permissions,
        recipientIds,
        type: messageType,
        fileSizeMB: size,
        isAdmin: admin,
      });

      setSending(true);
      const mediaUrl = await uploadMedia(roomId, file, mediaType);
      await sendMessage(roomId, {
        senderId: user.uid,
        recipientIds,
        type: messageType,
        text: file.name,
        mediaUrl,
        fileSizeMB: Number(size.toFixed(3)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setSending(false);
    }
  }

  async function handleExportPdf() {
    if (!threadRef.current) return;
    setExporting(true);
    setError(null);

    try {
      const canvas = await html2canvas(threadRef.current, {
        backgroundColor: "#F0F2F5",
        scale: 2,
        useCORS: true,
      });
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
      });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 10;
      const imgWidth = pageWidth - margin * 2;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      let heightLeft = imgHeight;
      let position = margin;

      pdf.addImage(imgData, "PNG", margin, position, imgWidth, imgHeight);
      heightLeft -= pageHeight - margin * 2;

      while (heightLeft > 0) {
        position = margin - (imgHeight - heightLeft);
        pdf.addPage();
        pdf.addImage(imgData, "PNG", margin, position, imgWidth, imgHeight);
        heightLeft -= pageHeight - margin * 2;
      }

      pdf.save(`chat-history-${roomId}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function handleSaveIdentity(event: FormEvent) {
    event.preventDefault();
    if (!user) return;
    setError(null);

    try {
      if (!allowSelfIdentify && !admin) {
        throw new Error("Self-identification is disabled for this room.");
      }
      const nextName = identityDraft.trim() || null;
      await updateDisplayName(roomId, user.uid, nextName);
      setShowIdentity(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update display name."
      );
    }
  }

  async function handleToggleFavorite(messageId: string, isFavorite: boolean) {
    try {
      await toggleFavoriteMessage(roomId, messageId, isFavorite);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update favorite."
      );
    }
  }

  const locked = isRoomLocked(room);

  if (bootingOut) {
    return (
      <div className="app-shell flex items-center justify-center gap-2 text-muted">
        <LoaderCircle className="size-4 animate-spin" />
        Room unavailable. Returning to join screen…
      </div>
    );
  }

  if (!authReady || (!user && !loadError)) {
    return (
      <div className="app-shell flex items-center justify-center gap-2 text-muted">
        <LoaderCircle className="size-4 animate-spin" />
        Loading chat…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="app-shell flex flex-col items-center justify-center gap-4 px-6">
        <p className="text-danger">{loadError}</p>
        <button
          type="button"
          onClick={() => router.push("/")}
          className="btn btn-ghost"
        >
          <ArrowLeft className="size-4" />
          Back home
        </button>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="no-print sticky top-0 z-40 px-4 py-3 sm:px-6">
        <div className="floating-nav mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="brand-mark !h-10 !w-10">
              <MessageCircle className="size-5" strokeWidth={2.25} />
            </span>
            <div>
              <p className="font-display text-2xl tracking-tight text-ink">
                Anonymous
              </p>
              <p className="text-xs text-muted">
                {room?.title ?? roomId} ·{" "}
                <span className="font-mono">{roomId}</span>
                {locked && (
                  <span className="ml-2 inline-flex items-center gap-1 text-accent">
                    <LockKeyhole className="size-3" />
                    locked
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selfParticipant && (
              <button
                type="button"
                onClick={() => setShowRoomConfig(true)}
                className="btn btn-soft !px-3 !py-2 text-xs"
              >
                <Shield className="size-3.5" />
                Privacy
              </button>
            )}
            {(allowSelfIdentify || admin) && !locked && (
              <button
                type="button"
                onClick={() => setShowIdentity(true)}
                className="btn btn-ghost !px-3 !py-2 text-xs"
              >
                <UserRound className="size-3.5" />
                Identity
              </button>
            )}
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exporting}
              className="btn btn-ghost !px-3 !py-2 text-xs"
            >
              <Download className="size-3.5" />
              {exporting ? "Exporting…" : "Export PDF"}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="btn btn-ghost !px-3 !py-2 text-xs"
            >
              <Printer className="size-3.5" />
              Print
            </button>
            {admin && (
              <button
                type="button"
                onClick={() => router.push(`/admin/room/${roomId}`)}
                className="btn btn-soft !px-3 !py-2 text-xs"
              >
                <Settings2 className="size-3.5" />
                Manage
              </button>
            )}
          </div>
        </div>
      </header>

      {admin && (
        <div className="no-print px-4 py-2 sm:px-6">
          <div className="panel mx-auto flex w-full max-w-3xl flex-wrap items-center gap-3 !rounded-2xl px-4 py-3">
            <label className="relative min-w-[12rem] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search text or sender ID"
                className="field"
              />
            </label>
            <button
              type="button"
              onClick={() => setShowFavoritesOnly((prev) => !prev)}
              className={`btn !px-3 !py-2 text-xs ${
                showFavoritesOnly ? "btn-soft" : "btn-ghost"
              }`}
            >
              <Star className="size-3.5" />
              {showFavoritesOnly ? "Showing bookmarks" : "Bookmarks"}
            </button>
          </div>
        </div>
      )}

      <div
        id="chat-print-root"
        ref={threadRef}
        className="chat-thread flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
          {filteredMessages.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-muted">
              <MessageCircle className="size-8 opacity-40" strokeWidth={1.5} />
              <p className="text-sm">No messages yet. Say hello quietly.</p>
            </div>
          ) : (
            filteredMessages.map((message) => {
              const isOwn = message.senderId === user?.uid;
              const isFavorite = !!message.isBookmarkedByAdmin;
              const senderLabel =
                participantNameByUid.get(message.senderId) ??
                message.senderId.slice(0, 8);

              return (
                <article
                  key={message.id ?? `${message.senderId}-${message.text}`}
                  className={`animate-fade-rise max-w-[min(100%,36rem)] px-3.5 py-2.5 ${
                    isOwn ? "bubble-out ml-auto" : "bubble-in mr-auto"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-3">
                    <p className="text-[11px] text-muted">
                      <span className="font-medium text-foreground">
                        {senderLabel}
                      </span>
                      <span className="mx-1.5 opacity-40">·</span>
                      {formatTimestamp(message.timestamp)}
                    </p>
                    {admin && message.id && (
                      <button
                        type="button"
                        aria-label={
                          isFavorite ? "Remove bookmark" : "Bookmark"
                        }
                        onClick={() =>
                          handleToggleFavorite(message.id!, !isFavorite)
                        }
                        className={isFavorite ? "text-accent" : "text-muted"}
                      >
                        <Star
                          className="size-4"
                          fill={isFavorite ? "currentColor" : "none"}
                        />
                      </button>
                    )}
                  </div>

                  {message.type === "text" && (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">
                      {message.text}
                    </p>
                  )}
                  {message.type === "link" && (
                    <a
                      href={message.text}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 break-all text-sm text-accent underline"
                    >
                      <LinkIcon className="size-3.5 shrink-0" />
                      {message.text}
                    </a>
                  )}
                  {message.type === "image" && message.mediaUrl && (
                    <img
                      src={message.mediaUrl}
                      alt={message.text || "Image"}
                      className="max-h-80 max-w-full rounded-lg object-contain"
                    />
                  )}
                  {message.type === "video" && message.mediaUrl && (
                    <video
                      src={message.mediaUrl}
                      controls
                      className="max-h-80 max-w-full rounded-lg"
                    />
                  )}
                  {message.type === "file" && (
                    <a
                      href={message.mediaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-sm text-accent underline"
                    >
                      <FileIcon className="size-4" />
                      {message.text || "Download file"}
                      {message.fileSizeMB != null && (
                        <span className="text-muted no-underline">
                          ({message.fileSizeMB} MB)
                        </span>
                      )}
                    </a>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      <footer className="composer no-print sticky bottom-0 px-4 py-3 sm:px-6">
        <div className="mx-auto w-full max-w-3xl">
          {locked ? (
            <div className="panel flex items-start gap-3 bg-accent-soft px-4 py-3 text-sm text-foreground">
              <LockKeyhole className="mt-0.5 size-4 shrink-0 text-ink" />
              <div>
                <p className="font-bold">Room locked</p>
                <p className="mt-1 font-medium text-muted">
                  Chat activity is paused. You can stay connected and keep your
                  history; messaging resumes when an admin unlocks the room.
                </p>
              </div>
            </div>
          ) : (
            <>
          {!canSendToAll && (
            <label className="mb-3 flex flex-col gap-1.5">
              <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                Send to
              </span>
              <select
                value={selectedRecipients[0] ?? ""}
                onChange={(e) => setSelectedRecipients([e.target.value])}
                className="field field-plain"
              >
                {restrictedRecipients.map((uid) => (
                  <option key={uid} value={uid}>
                    {participantNameByUid.get(uid) ?? uid}
                  </option>
                ))}
              </select>
            </label>
          )}

          {canSendToAll && restrictedRecipients.length > 0 && (
            <label className="mb-3 flex flex-col gap-1.5">
              <span className="text-xs font-medium tracking-[0.08em] text-muted uppercase">
                Send to
              </span>
              <select
                value={selectedRecipients[0] ?? "ALL"}
                onChange={(e) => setSelectedRecipients([e.target.value])}
                className="field field-plain"
              >
                <option value="ALL">Everyone</option>
                {restrictedRecipients.map((uid) => (
                  <option key={uid} value={uid}>
                    {participantNameByUid.get(uid) ?? uid}
                  </option>
                ))}
              </select>
            </label>
          )}

          <form onSubmit={handleSendText} className="flex flex-col gap-3">
            <div className="flex items-end gap-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={2}
                placeholder={linkMode ? "Paste a URL…" : "Write a message…"}
                className="field field-plain min-h-[2.75rem] flex-1 resize-y"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="btn btn-primary"
              >
                <Send className="size-4" />
                Send
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {(permissions.allowLinks || admin) && (
                <button
                  type="button"
                  onClick={() => setLinkMode((prev) => !prev)}
                  className={`btn !px-3 !py-1.5 text-xs ${
                    linkMode ? "btn-soft" : "btn-ghost"
                  }`}
                >
                  <LinkIcon className="size-3.5" />
                  Link
                </button>
              )}
              {(permissions.allowImages || admin) && (
                <>
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={sending}
                    className="btn btn-ghost !px-3 !py-1.5 text-xs"
                  >
                    <ImageIcon className="size-3.5" />
                    Image
                  </button>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleMediaUpload(
                        e.target.files?.[0],
                        "images",
                        "image"
                      );
                      e.target.value = "";
                    }}
                  />
                </>
              )}
              {(permissions.allowVideos || admin) && (
                <>
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    disabled={sending}
                    className="btn btn-ghost !px-3 !py-1.5 text-xs"
                  >
                    <Video className="size-3.5" />
                    Video
                  </button>
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleMediaUpload(
                        e.target.files?.[0],
                        "videos",
                        "video"
                      );
                      e.target.value = "";
                    }}
                  />
                </>
              )}
              {(permissions.allowFiles || admin) && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    className="btn btn-ghost !px-3 !py-1.5 text-xs"
                  >
                    <FileIcon className="size-3.5" />
                    File
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      void handleMediaUpload(
                        e.target.files?.[0],
                        "files",
                        "file"
                      );
                      e.target.value = "";
                    }}
                  />
                </>
              )}
            </div>
          </form>
            </>
          )}

          {error && (
            <p className="mt-3 text-sm text-danger" role="alert">
              {error}
            </p>
          )}
        </div>
      </footer>

      {selfParticipant && (
        <UserRoomConfigPanel
          open={showRoomConfig}
          onClose={() => setShowRoomConfig(false)}
          roomId={roomId}
          roomTitle={room?.title}
          self={selfParticipant}
          participants={participants}
          allowSelfIdentify={allowSelfIdentify}
          disabled={locked}
        />
      )}

      {showIdentity && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <form
            onSubmit={handleSaveIdentity}
            className="panel w-full max-w-md p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-medium">
                  <UserRound className="size-4 text-accent" />
                  Display name
                </h2>
                <p className="mt-1 text-sm text-muted">
                  Optional identity shown next to your messages.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIdentity(false)}
                className="text-muted hover:text-foreground"
                aria-label="Close"
              >
                <X className="size-4" />
              </button>
            </div>
            <input
              type="text"
              value={identityDraft}
              onChange={(e) => setIdentityDraft(e.target.value)}
              className="field field-plain mt-5"
              placeholder="Anonymous"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowIdentity(false)}
                className="btn btn-ghost"
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
