import { createHash, timingSafeEqual } from "crypto";
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { setGlobalOptions } from "firebase-functions/v2";
import { HttpsError, onCall } from "firebase-functions/v2/https";

initializeApp();
setGlobalOptions({ region: "asia-east1" });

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

  if (roomSnap.get("status") === "terminated") {
    throw new HttpsError("failed-precondition", "This room has been terminated.");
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
    throw new HttpsError("permission-denied", "Incorrect room password.");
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
  if (displayName && !allowSelfIdentify) {
    throw new HttpsError(
      "permission-denied",
      "Self-identification is disabled for this room."
    );
  }

  const uid = request.auth.uid;
  const participantRef = db.doc(`chatrooms/${roomId}/participants/${uid}`);
  const existing = await participantRef.get();

  if (existing.exists) {
    if (allowSelfIdentify && displayName) {
      await participantRef.update({ displayName });
    }
  } else {
    await participantRef.set({
      uid,
      role: "member",
      displayName: allowSelfIdentify ? displayName : null,
      historyAccessCutoff: Timestamp.now(),
      ...DEFAULT_PERMISSIONS,
    });
  }

  return { ok: true, roomId, allowSelfIdentify };
});
