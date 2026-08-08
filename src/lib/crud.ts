import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { db, functions, storage } from "@/lib/firebase";
import {
  DEFAULT_PARTICIPANT_PERMISSIONS,
  type ParticipantPermissions,
} from "@/lib/permissions";

export type { ParticipantPermissions };
export { DEFAULT_PARTICIPANT_PERMISSIONS };

/**
 * Authorization fields (aliases used in product language):
 * - canReadFrom  ≈ readMessageFrom
 * - canSendTo    ≈ sendMessageTo
 * Media flags are evaluated only after recipient/sender array checks pass.
 */

export interface Participant {
  uid: string;
  role: "admin" | "member";
  displayName: string | null;
  historyAccessCutoff: Timestamp | Date;
  permissions: ParticipantPermissions;
  /** Volunteer audience: who may see this member's outgoing messages. */
  visibleToUserIds: string[];
}

export interface Message {
  id?: string;
  senderId: string;
  recipientIds: string[];
  timestamp: any;
  type: "text" | "link" | "file" | "image" | "video";
  text: string;
  mediaUrl?: string;
  fileSizeMB?: number;
  isBookmarkedByAdmin?: boolean;
  /** Snapshot of sender visibleToUserIds at send time. */
  senderVisibleToUserIds?: string[];
}

export type RoomStatus = "active" | "locked" | "terminated";

export interface Chatroom {
  id: string;
  title: string;
  /** @deprecated Never exposed to clients; stored under secrets/credentials. */
  passwordHash?: string;
  createdAt: any;
  status?: RoomStatus;
  allowSelfIdentify?: boolean;
}

/** Room accepts chat writes (send / upload / identity edits). */
export function isRoomActive(room: Chatroom | null | undefined): boolean {
  return !room?.status || room.status === "active";
}

/** Soft lock: admitted participants stay; no new chat activity. */
export function isRoomLocked(room: Chatroom | null | undefined): boolean {
  return room?.status === "locked";
}

/**
 * Room still exists for admitted participants (active or locked).
 * Missing / terminated / wiped rooms are not stayable.
 */
export function canRemainInRoom(room: Chatroom | null | undefined): boolean {
  if (!room) return false;
  return isRoomActive(room) || isRoomLocked(room);
}

/** Cascade: recipients/send arrays first, then media flags + size. */
export function assertSendAuthorization(options: {
  permissions: ParticipantPermissions;
  recipientIds: string[];
  type: Message["type"];
  fileSizeMB?: number;
  isAdmin?: boolean;
}): void {
  const { permissions, recipientIds, type, fileSizeMB, isAdmin } = options;
  if (isAdmin) return;

  const canSendToAll = permissions.canSendTo.includes("ALL");
  if (!canSendToAll) {
    const disallowed = recipientIds.filter(
      (id) => id !== "ALL" && !permissions.canSendTo.includes(id)
    );
    if (recipientIds.includes("ALL") || disallowed.length > 0) {
      throw new Error("Recipients are outside your sendMessageTo permissions.");
    }
  }

  if (type === "text") return;

  if (type === "link") {
    if (!permissions.allowLinks) {
      throw new Error("Links are not allowed for your account.");
    }
    return;
  }

  if (fileSizeMB == null) {
    throw new Error("Missing file size for media payload.");
  }

  if (type === "file") {
    if (!permissions.allowFiles) {
      throw new Error("Files are not allowed for your account.");
    }
    if (fileSizeMB > permissions.maxFileSizeMB) {
      throw new Error(
        `File exceeds maxFileSizeMB (${permissions.maxFileSizeMB} MB).`
      );
    }
    return;
  }

  if (type === "image") {
    if (!permissions.allowImages) {
      throw new Error("Images are not allowed for your account.");
    }
    if (fileSizeMB > permissions.maxImageSizeMB) {
      throw new Error(
        `Image exceeds maxImageSizeMB (${permissions.maxImageSizeMB} MB).`
      );
    }
    return;
  }

  if (type === "video") {
    if (!permissions.allowVideos) {
      throw new Error("Videos are not allowed for your account.");
    }
    if (fileSizeMB > permissions.maxVideoSizeMB) {
      throw new Error(
        `Video exceeds maxVideoSizeMB (${permissions.maxVideoSizeMB} MB).`
      );
    }
  }
}

export async function createRoom(
  roomId: string,
  title: string,
  passwordHash: string,
  options?: { allowSelfIdentify?: boolean }
): Promise<void> {
  // Public room metadata — never include passwordHash here.
  await setDoc(doc(db, "chatrooms", roomId), {
    title,
    status: "active" as RoomStatus,
    allowSelfIdentify: options?.allowSelfIdentify ?? true,
    createdAt: serverTimestamp(),
  });

  // Credentials are unreadable to clients (rules: allow read: if false).
  await setDoc(doc(db, "chatrooms", roomId, "secrets", "credentials"), {
    passwordHash,
    algorithm: "sha256",
    updatedAt: serverTimestamp(),
  });
}

export async function rotateRoomPassword(
  roomId: string,
  passwordHash: string
): Promise<void> {
  await setDoc(
    doc(db, "chatrooms", roomId, "secrets", "credentials"),
    {
      passwordHash,
      algorithm: "sha256",
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  // Strip legacy field if present on the room document.
  await updateDoc(doc(db, "chatrooms", roomId), {
    passwordHash: deleteField(),
  }).catch(() => {
    // Room may not have had a legacy hash field.
  });
}

export async function updateRoomSettings(
  roomId: string,
  settings: Partial<Pick<Chatroom, "allowSelfIdentify" | "title" | "status">>
): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId), settings);
}

/** Lock room: block chat activity; keep participants and history. */
export async function lockChatroom(roomId: string): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId), {
    status: "locked" as RoomStatus,
  });
}

/** Unlock room: restore chat activity for admitted participants. */
export async function unlockChatroom(roomId: string): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId), {
    status: "active" as RoomStatus,
  });
}

export async function getChatroom(roomId: string): Promise<Chatroom | null> {
  const snapshot = await getDoc(doc(db, "chatrooms", roomId));
  if (!snapshot.exists()) return null;
  return { id: snapshot.id, ...(snapshot.data() as Omit<Chatroom, "id">) };
}

export function subscribeChatroom(
  roomId: string,
  callback: (room: Chatroom | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, "chatrooms", roomId),
    (snapshot) => {
      if (!snapshot.exists()) {
        callback(null);
        return;
      }
      callback({
        id: snapshot.id,
        ...(snapshot.data() as Omit<Chatroom, "id">),
      });
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function listChatrooms(): Promise<Chatroom[]> {
  const snapshot = await getDocs(collection(db, "chatrooms"));
  return snapshot.docs.map((roomDoc) => ({
    id: roomDoc.id,
    ...(roomDoc.data() as Omit<Chatroom, "id">),
  }));
}

/**
 * Kill switch (trusted): Admin-only callable wipes Firestore room + nested
 * subcollections and every Storage object under chatrooms/{roomId}/.
 * Leaves no remnant room document or media.
 */
export async function terminateChatroom(roomId: string): Promise<void> {
  const killRoom = httpsCallable<
    { roomId: string },
    { ok: boolean; roomId: string; deletedFiles: number }
  >(functions, "killRoom");

  await killRoom({ roomId });
}

export async function participantExists(
  roomId: string,
  uid: string
): Promise<boolean> {
  const snapshot = await getDoc(
    doc(db, "chatrooms", roomId, "participants", uid)
  );
  return snapshot.exists();
}

/** @deprecated Client self-join is forbidden. Use /api/rooms/join instead. */
export async function joinRoomAsParticipant(
  _roomId: string,
  _uid: string,
  _permissions: ParticipantPermissions,
  _historyCutoffDate: Date
): Promise<void> {
  throw new Error(
    "Client participant create is disabled. Join via /api/rooms/join."
  );
}

export async function updateDisplayName(
  roomId: string,
  uid: string,
  displayName: string | null
): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId, "participants", uid), {
    displayName,
  });
}

export async function uploadMedia(
  roomId: string,
  file: File,
  mediaType: "images" | "videos" | "files"
): Promise<string> {
  const path = `chatrooms/${roomId}/${mediaType}/${Date.now()}_${file.name}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file);
  return getDownloadURL(storageRef);
}

export async function sendMessage(
  roomId: string,
  message: Omit<Message, "timestamp">
): Promise<string> {
  const { id: _id, ...payload } = message;
  let senderVisibleToUserIds = payload.senderVisibleToUserIds;
  if (!senderVisibleToUserIds) {
    const sender = await getParticipant(roomId, payload.senderId);
    senderVisibleToUserIds = sender?.visibleToUserIds?.length
      ? sender.visibleToUserIds
      : ["ALL"];
  }

  const docRef = await addDoc(collection(db, "chatrooms", roomId, "messages"), {
    ...payload,
    senderVisibleToUserIds,
    isBookmarkedByAdmin: payload.isBookmarkedByAdmin ?? false,
    timestamp: serverTimestamp(),
  });
  return docRef.id;
}

function toMillis(value: Message["timestamp"] | Participant["historyAccessCutoff"]): number {
  if (!value) return 0;
  if (typeof (value as { toMillis?: () => number }).toMillis === "function") {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof (value as { toDate?: () => Date }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  if (value instanceof Date) return value.getTime();
  const asNumber = Number(value);
  return Number.isFinite(asNumber) ? asNumber : 0;
}

/**
 * Client-side fine-grained message visibility (mirrors canReadMessage rules).
 * Used because collection list rules cannot express per-doc filters in queries.
 */
export function filterReadableMessages(
  messages: Message[],
  viewer: Participant | null | undefined,
  viewerUid: string | undefined,
  isAdmin = false
): Message[] {
  if (isAdmin) return messages;
  if (!viewer || !viewerUid) return [];

  const canReadFrom = viewer.permissions.canReadFrom ?? [];
  const readAll = canReadFrom.includes("ALL");
  const cutoffMs = toMillis(viewer.historyAccessCutoff);

  return messages.filter((message) => {
    if (toMillis(message.timestamp) < cutoffMs) return false;
    if (!readAll && !canReadFrom.includes(message.senderId)) return false;

    const visibleTo = message.senderVisibleToUserIds;
    if (!visibleTo || visibleTo.length === 0 || visibleTo.includes("ALL")) {
      return true;
    }
    return (
      visibleTo.includes(viewerUid) || message.senderId === viewerUid
    );
  });
}

export function subscribeMessages(
  roomId: string,
  callback: (messages: Message[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const messagesQuery = query(
    collection(db, "chatrooms", roomId, "messages"),
    orderBy("timestamp", "asc")
  );

  return onSnapshot(
    messagesQuery,
    (snapshot) => {
      const messages: Message[] = snapshot.docs.map((messageDoc) => ({
        id: messageDoc.id,
        ...(messageDoc.data() as Omit<Message, "id">),
      }));
      callback(messages);
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function toggleFavoriteMessage(
  roomId: string,
  messageId: string,
  isFavorite: boolean
): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId, "messages", messageId), {
    isBookmarkedByAdmin: isFavorite,
  });
}

type ParticipantDocData = ParticipantPermissions & {
  uid?: string;
  role?: "admin" | "member";
  displayName?: string | null;
  historyAccessCutoff?: Timestamp | Date;
  visibleToUserIds?: string[];
};

function parseParticipant(id: string, data: ParticipantDocData): Participant {
  return {
    uid: data.uid ?? id,
    role: data.role ?? "member",
    displayName: data.displayName ?? null,
    historyAccessCutoff: data.historyAccessCutoff ?? new Date(0),
    visibleToUserIds:
      Array.isArray(data.visibleToUserIds) && data.visibleToUserIds.length > 0
        ? data.visibleToUserIds
        : ["ALL"],
    permissions: {
      canReadFrom: data.canReadFrom ?? [],
      canSendTo: data.canSendTo ?? [],
      allowLinks: !!data.allowLinks,
      allowFiles: !!data.allowFiles,
      maxFileSizeMB: data.maxFileSizeMB ?? 0,
      allowImages: !!data.allowImages,
      maxImageSizeMB: data.maxImageSizeMB ?? 0,
      allowVideos: !!data.allowVideos,
      maxVideoSizeMB: data.maxVideoSizeMB ?? 0,
    },
  };
}

export function participantLabel(participant: Participant): string {
  const name = participant.displayName?.trim();
  if (name) return name;
  return `User_${participant.uid.slice(0, 5)}`;
}

export async function getParticipant(
  roomId: string,
  uid: string
): Promise<Participant | null> {
  const snapshot = await getDoc(
    doc(db, "chatrooms", roomId, "participants", uid)
  );
  if (!snapshot.exists()) return null;
  return parseParticipant(snapshot.id, snapshot.data() as ParticipantDocData);
}

export async function listParticipants(roomId: string): Promise<Participant[]> {
  const snapshot = await getDocs(
    collection(db, "chatrooms", roomId, "participants")
  );
  return snapshot.docs.map((participantDoc) =>
    parseParticipant(
      participantDoc.id,
      participantDoc.data() as ParticipantDocData
    )
  );
}

export function subscribeParticipants(
  roomId: string,
  callback: (participants: Participant[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "chatrooms", roomId, "participants"),
    (snapshot) => {
      callback(
        snapshot.docs.map((participantDoc) =>
          parseParticipant(
            participantDoc.id,
            participantDoc.data() as ParticipantDocData
          )
        )
      );
    },
    (error) => {
      onError?.(error);
    }
  );
}

export async function updateParticipantSettings(
  roomId: string,
  uid: string,
  settings: ParticipantPermissions & {
    historyAccessCutoff: Date;
    displayName?: string | null;
    role?: "admin" | "member";
  }
): Promise<void> {
  const { historyAccessCutoff, displayName, role, ...permissions } = settings;
  await updateDoc(doc(db, "chatrooms", roomId, "participants", uid), {
    ...permissions,
    historyAccessCutoff: Timestamp.fromDate(historyAccessCutoff),
    ...(displayName !== undefined ? { displayName } : {}),
    ...(role !== undefined ? { role } : {}),
  });
}

/** Admin matrix: write permission fields for one participant document. */
export async function updateParticipantPermissions(
  roomId: string,
  uid: string,
  permissions: ParticipantPermissions
): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId, "participants", uid), {
    ...permissions,
  });
}

/** Member self-service: volunteer who may see my outgoing messages. */
export async function updateVisibleToUserIds(
  roomId: string,
  uid: string,
  visibleToUserIds: string[]
): Promise<void> {
  const next =
    visibleToUserIds.includes("ALL") || visibleToUserIds.length === 0
      ? ["ALL"]
      : Array.from(new Set(visibleToUserIds));
  await updateDoc(doc(db, "chatrooms", roomId, "participants", uid), {
    visibleToUserIds: next,
  });
}
