import {
  addDoc,
  collection,
  deleteDoc,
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
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { db, storage } from "@/lib/firebase";

/**
 * Authorization fields (aliases used in product language):
 * - canReadFrom  ≈ readMessageFrom
 * - canSendTo    ≈ sendMessageTo
 * Media flags are evaluated only after recipient/sender array checks pass.
 */
export interface ParticipantPermissions {
  canReadFrom: string[];
  canSendTo: string[];
  allowLinks: boolean;
  allowFiles: boolean;
  maxFileSizeMB: number;
  allowImages: boolean;
  maxImageSizeMB: number;
  allowVideos: boolean;
  maxVideoSizeMB: number;
}

export interface Participant {
  uid: string;
  role: "admin" | "member";
  displayName: string | null;
  historyAccessCutoff: Timestamp | Date;
  permissions: ParticipantPermissions;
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
}

export type RoomStatus = "active" | "terminated";

export interface Chatroom {
  id: string;
  title: string;
  passwordHash: string;
  createdAt: any;
  status?: RoomStatus;
  allowSelfIdentify?: boolean;
}

export const DEFAULT_PARTICIPANT_PERMISSIONS: ParticipantPermissions = {
  canReadFrom: ["ALL"],
  canSendTo: ["ALL"],
  allowLinks: true,
  allowFiles: true,
  maxFileSizeMB: 10,
  allowImages: true,
  maxImageSizeMB: 5,
  allowVideos: true,
  maxVideoSizeMB: 50,
};

export function isRoomActive(room: Chatroom | null | undefined): boolean {
  return !room?.status || room.status === "active";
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
  await setDoc(doc(db, "chatrooms", roomId), {
    title,
    passwordHash,
    status: "active" as RoomStatus,
    allowSelfIdentify: options?.allowSelfIdentify ?? true,
    createdAt: serverTimestamp(),
  });
}

export async function rotateRoomPassword(
  roomId: string,
  passwordHash: string
): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId), { passwordHash });
}

export async function updateRoomSettings(
  roomId: string,
  settings: Partial<Pick<Chatroom, "allowSelfIdentify" | "title">>
): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId), settings);
}

export async function getChatroom(roomId: string): Promise<Chatroom | null> {
  const snapshot = await getDoc(doc(db, "chatrooms", roomId));
  if (!snapshot.exists()) return null;
  return { id: snapshot.id, ...(snapshot.data() as Omit<Chatroom, "id">) };
}

export function subscribeChatroom(
  roomId: string,
  callback: (room: Chatroom | null) => void
): Unsubscribe {
  return onSnapshot(doc(db, "chatrooms", roomId), (snapshot) => {
    if (!snapshot.exists()) {
      callback(null);
      return;
    }
    callback({ id: snapshot.id, ...(snapshot.data() as Omit<Chatroom, "id">) });
  });
}

export async function listChatrooms(): Promise<Chatroom[]> {
  const snapshot = await getDocs(collection(db, "chatrooms"));
  return snapshot.docs.map((roomDoc) => ({
    id: roomDoc.id,
    ...(roomDoc.data() as Omit<Chatroom, "id">),
  }));
}

async function deleteCollectionDocs(
  roomId: string,
  subcollection: "messages" | "participants"
): Promise<void> {
  const snapshot = await getDocs(
    collection(db, "chatrooms", roomId, subcollection)
  );
  const docs = snapshot.docs;

  for (let i = 0; i < docs.length; i += 450) {
    const batch = writeBatch(db);
    for (const entry of docs.slice(i, i + 450)) {
      batch.delete(entry.ref);
    }
    await batch.commit();
  }
}

/** Kill switch: mark terminated, then wipe messages + members (participants). */
export async function terminateChatroom(roomId: string): Promise<void> {
  await updateDoc(doc(db, "chatrooms", roomId), {
    status: "terminated" as RoomStatus,
    terminatedAt: serverTimestamp(),
  });
  await deleteCollectionDocs(roomId, "messages");
  await deleteCollectionDocs(roomId, "participants");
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

export async function joinRoomAsParticipant(
  roomId: string,
  uid: string,
  permissions: ParticipantPermissions,
  historyCutoffDate: Date
): Promise<void> {
  await setDoc(
    doc(db, "chatrooms", roomId, "participants", uid),
    {
      uid,
      role: "member" as const,
      displayName: null,
      historyAccessCutoff: Timestamp.fromDate(historyCutoffDate),
      ...permissions,
    },
    { merge: true }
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
  const docRef = await addDoc(collection(db, "chatrooms", roomId, "messages"), {
    ...payload,
    isBookmarkedByAdmin: payload.isBookmarkedByAdmin ?? false,
    timestamp: serverTimestamp(),
  });
  return docRef.id;
}

export function subscribeMessages(
  roomId: string,
  callback: (messages: Message[]) => void
): Unsubscribe {
  const messagesQuery = query(
    collection(db, "chatrooms", roomId, "messages"),
    orderBy("timestamp", "asc")
  );

  return onSnapshot(messagesQuery, (snapshot) => {
    const messages: Message[] = snapshot.docs.map((messageDoc) => ({
      id: messageDoc.id,
      ...(messageDoc.data() as Omit<Message, "id">),
    }));
    callback(messages);
  });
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
};

function parseParticipant(id: string, data: ParticipantDocData): Participant {
  return {
    uid: data.uid ?? id,
    role: data.role ?? "member",
    displayName: data.displayName ?? null,
    historyAccessCutoff: data.historyAccessCutoff ?? new Date(0),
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
  callback: (participants: Participant[]) => void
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
