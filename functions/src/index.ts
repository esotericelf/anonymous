import { createHash, timingSafeEqual } from "crypto";
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { setGlobalOptions } from "firebase-functions/v2";
import { HttpsError, onCall } from "firebase-functions/v2/https";

initializeApp();
setGlobalOptions({ region: "asia-east1" });

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const STORAGE_BUCKET = (process.env.STORAGE_BUCKET || "").trim();

const DEFAULT_PERMISSIONS = {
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

function assertAdmin(request: { auth?: { token?: { email?: string; email_verified?: boolean } } }) {
  const email = request.auth?.token?.email?.toLowerCase();
  const verified = request.auth?.token?.email_verified === true;
  if (!request.auth?.token || !email || !verified) {
    throw new HttpsError("unauthenticated", "Admin sign-in required.");
  }
  if (!ADMIN_EMAIL || email !== ADMIN_EMAIL) {
    throw new HttpsError("permission-denied", "Unauthorized admin email.");
  }
}

/** Delete every object under chatrooms/{roomId}/ in Cloud Storage. */
async function purgeRoomStorage(roomId: string): Promise<number> {
  const bucket = STORAGE_BUCKET
    ? getStorage().bucket(STORAGE_BUCKET)
    : getStorage().bucket();
  const prefix = `chatrooms/${roomId}/`;

  // autoPaginate:true collects every page under the room prefix.
  const [files] = await bucket.getFiles({ prefix, autoPaginate: true });
  if (files.length === 0) return 0;

  const chunkSize = 100;
  for (let i = 0; i < files.length; i += chunkSize) {
    await Promise.all(
      files
        .slice(i, i + chunkSize)
        .map((file) => file.delete({ ignoreNotFound: true }))
    );
  }

  return files.length;
}

/**
 * Recursively delete the room document and every nested subcollection
 * (messages, participants, secrets, favorites, …).
 */
async function purgeRoomFirestore(roomId: string): Promise<void> {
  const db = getFirestore();
  const roomRef = db.doc(`chatrooms/${roomId}`);
  await db.recursiveDelete(roomRef);
}

function hashRoomPassword(password: string): string {
  return createHash("sha256").update(password, "utf8").digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  try {
    const left = Buffer.from(a, "hex");
    const right = Buffer.from(b, "hex");
    if (left.length === 0 || left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

async function getStoredPasswordHash(roomId: string): Promise<string | null> {
  const db = getFirestore();
  const secretSnap = await db
    .doc(`chatrooms/${roomId}/secrets/credentials`)
    .get();
  if (secretSnap.exists) {
    const hash = secretSnap.get("passwordHash");
    return typeof hash === "string" ? hash : null;
  }

  const roomSnap = await db.doc(`chatrooms/${roomId}`).get();
  if (!roomSnap.exists) return null;
  const legacy = roomSnap.get("passwordHash");
  return typeof legacy === "string" ? legacy : null;
}

type JoinRequest = {
  roomId?: string;
  password?: string;
  displayName?: string;
};

/**
 * Trusted join: verifies room password server-side, then creates the
 * participant document with default permissions (clients cannot self-create).
 */
export const joinRoom = onCall({ enforceAppCheck: false }, async (request) => {
  if (!request.auth?.uid) {
    throw new HttpsError("unauthenticated", "Sign in required.");
  }

  const data = (request.data || {}) as JoinRequest;
  const roomId = data.roomId?.trim();
  const password = data.password ?? "";
  const displayName = data.displayName?.trim() || null;

  if (!roomId || !password) {
    throw new HttpsError(
      "invalid-argument",
      "Room ID and password are required."
    );
  }

  const db = getFirestore();
  const roomRef = db.doc(`chatrooms/${roomId}`);
  const roomSnap = await roomRef.get();
  if (!roomSnap.exists) {
    throw new HttpsError("not-found", "Room not found.");
  }

  const roomStatus = roomSnap.get("status");
  if (roomStatus === "terminated") {
    throw new HttpsError("failed-precondition", "This room has been terminated.");
  }
  if (roomStatus === "locked") {
    throw new HttpsError(
      "failed-precondition",
      "This room is locked. New joins are disabled."
    );
  }

  const storedHash = await getStoredPasswordHash(roomId);
  if (!storedHash) {
    throw new HttpsError(
      "failed-precondition",
      "Room credentials are not configured."
    );
  }

  const candidateHash = hashRoomPassword(password);
  if (!safeEqualHex(storedHash, candidateHash)) {
    // Use invalid-argument (HTTP 400) so clients don't confuse a bad key
    // with Cloud Functions IAM / invoker 403s.
    throw new HttpsError("invalid-argument", "Incorrect room password.");
  }

  if (typeof roomSnap.get("passwordHash") === "string") {
    await db.doc(`chatrooms/${roomId}/secrets/credentials`).set(
      {
        passwordHash: storedHash,
        algorithm: "sha256",
        migratedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    await roomRef.update({ passwordHash: FieldValue.delete() });
  }

  const allowSelfIdentify = roomSnap.get("allowSelfIdentify") !== false;
  const uid = request.auth.uid;
  const anonymousLabel = `User_${uid.slice(0, 5)}`;
  const requestedCustomName = Boolean(displayName);
  const displayNameRestricted = requestedCustomName && !allowSelfIdentify;
  const assignedDisplayName = allowSelfIdentify
    ? displayName
    : anonymousLabel;

  const participantRef = db.doc(`chatrooms/${roomId}/participants/${uid}`);
  const existing = await participantRef.get();

  if (existing.exists) {
    if (allowSelfIdentify && displayName) {
      await participantRef.update({ displayName });
    } else if (!allowSelfIdentify) {
      await participantRef.update({ displayName: anonymousLabel });
    }
  } else {
    await participantRef.set({
      uid,
      role: "member",
      displayName: assignedDisplayName,
      visibleToUserIds: ["ALL"],
      historyAccessCutoff: Timestamp.now(),
      ...DEFAULT_PERMISSIONS,
    });
  }

  return {
    ok: true,
    roomId,
    allowSelfIdentify,
    displayNameRestricted,
    assignedDisplayName,
  };
});

type KillRequest = {
  roomId?: string;
};

/**
 * Admin kill switch: wipe Firestore room + all subcollections, and every
 * Storage object under chatrooms/{roomId}/. Leaves no remnant document.
 */
export const killRoom = onCall({ enforceAppCheck: false }, async (request) => {
  assertAdmin(request);

  const roomId = (request.data as KillRequest | undefined)?.roomId?.trim();
  if (!roomId) {
    throw new HttpsError("invalid-argument", "Room ID is required.");
  }

  // Reject path traversal / unexpected IDs before touching storage prefixes.
  if (roomId.includes("/") || roomId.includes("..")) {
    throw new HttpsError("invalid-argument", "Invalid room ID.");
  }

  const db = getFirestore();
  const roomRef = db.doc(`chatrooms/${roomId}`);
  const roomSnap = await roomRef.get();
  if (!roomSnap.exists) {
    // Still attempt storage purge in case orphaned media remains.
    const deletedFiles = await purgeRoomStorage(roomId);
    return { ok: true, roomId, alreadyGone: true, deletedFiles };
  }

  const deletedFiles = await purgeRoomStorage(roomId);
  await purgeRoomFirestore(roomId);

  return { ok: true, roomId, alreadyGone: false, deletedFiles };
});
