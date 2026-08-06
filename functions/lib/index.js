"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.joinRoom = void 0;
const crypto_1 = require("crypto");
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const v2_1 = require("firebase-functions/v2");
const https_1 = require("firebase-functions/v2/https");
(0, app_1.initializeApp)();
(0, v2_1.setGlobalOptions)({ region: "asia-east1" });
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
function hashRoomPassword(password) {
    return (0, crypto_1.createHash)("sha256").update(password, "utf8").digest("hex");
}
function safeEqualHex(a, b) {
    try {
        const left = Buffer.from(a, "hex");
        const right = Buffer.from(b, "hex");
        if (left.length === 0 || left.length !== right.length)
            return false;
        return (0, crypto_1.timingSafeEqual)(left, right);
    }
    catch {
        return false;
    }
}
async function getStoredPasswordHash(roomId) {
    const db = (0, firestore_1.getFirestore)();
    const secretSnap = await db
        .doc(`chatrooms/${roomId}/secrets/credentials`)
        .get();
    if (secretSnap.exists) {
        const hash = secretSnap.get("passwordHash");
        return typeof hash === "string" ? hash : null;
    }
    const roomSnap = await db.doc(`chatrooms/${roomId}`).get();
    if (!roomSnap.exists)
        return null;
    const legacy = roomSnap.get("passwordHash");
    return typeof legacy === "string" ? legacy : null;
}
/**
 * Trusted join: verifies room password server-side, then creates the
 * participant document with default permissions (clients cannot self-create).
 */
exports.joinRoom = (0, https_1.onCall)({ enforceAppCheck: false }, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError("unauthenticated", "Sign in required.");
    }
    const data = (request.data || {});
    const roomId = data.roomId?.trim();
    const password = data.password ?? "";
    const displayName = data.displayName?.trim() || null;
    if (!roomId || !password) {
        throw new https_1.HttpsError("invalid-argument", "Room ID and password are required.");
    }
    const db = (0, firestore_1.getFirestore)();
    const roomRef = db.doc(`chatrooms/${roomId}`);
    const roomSnap = await roomRef.get();
    if (!roomSnap.exists) {
        throw new https_1.HttpsError("not-found", "Room not found.");
    }
    if (roomSnap.get("status") === "terminated") {
        throw new https_1.HttpsError("failed-precondition", "This room has been terminated.");
    }
    const storedHash = await getStoredPasswordHash(roomId);
    if (!storedHash) {
        throw new https_1.HttpsError("failed-precondition", "Room credentials are not configured.");
    }
    const candidateHash = hashRoomPassword(password);
    if (!safeEqualHex(storedHash, candidateHash)) {
        throw new https_1.HttpsError("permission-denied", "Incorrect room password.");
    }
    if (typeof roomSnap.get("passwordHash") === "string") {
        await db.doc(`chatrooms/${roomId}/secrets/credentials`).set({
            passwordHash: storedHash,
            algorithm: "sha256",
            migratedAt: firestore_1.FieldValue.serverTimestamp(),
        }, { merge: true });
        await roomRef.update({ passwordHash: firestore_1.FieldValue.delete() });
    }
    const allowSelfIdentify = roomSnap.get("allowSelfIdentify") !== false;
    if (displayName && !allowSelfIdentify) {
        throw new https_1.HttpsError("permission-denied", "Self-identification is disabled for this room.");
    }
    const uid = request.auth.uid;
    const participantRef = db.doc(`chatrooms/${roomId}/participants/${uid}`);
    const existing = await participantRef.get();
    if (existing.exists) {
        if (allowSelfIdentify && displayName) {
            await participantRef.update({ displayName });
        }
    }
    else {
        await participantRef.set({
            uid,
            role: "member",
            displayName: allowSelfIdentify ? displayName : null,
            historyAccessCutoff: firestore_1.Timestamp.now(),
            ...DEFAULT_PERMISSIONS,
        });
    }
    return { ok: true, roomId, allowSelfIdentify };
});
//# sourceMappingURL=index.js.map