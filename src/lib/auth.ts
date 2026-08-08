import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
  type AuthError,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { auth, functions, googleProvider } from "@/lib/firebase";
import { ADMIN_EMAIL } from "@/lib/auth-constants";

export { ADMIN_EMAIL } from "@/lib/auth-constants";

function isAuthError(err: unknown): err is AuthError {
  return (
    !!err &&
    typeof err === "object" &&
    "code" in err &&
    typeof (err as { code: unknown }).code === "string"
  );
}

/** Map Firebase Auth errors to actionable UI copy. */
export function formatAuthError(err: unknown, fallback: string): string {
  if (isAuthError(err)) {
    if (err.code === "auth/admin-restricted-operation") {
      return (
        "Anonymous sign-in is disabled for this Firebase project. " +
        "In Firebase Console → Authentication → Sign-in method, enable Anonymous, then try again."
      );
    }
    if (err.code === "auth/operation-not-allowed") {
      return (
        "This sign-in method is not enabled. Check Authentication → Sign-in method in Firebase Console."
      );
    }
    if (err.code === "auth/popup-closed-by-user") {
      return "Sign-in popup was closed before completing.";
    }
    if (err.code === "auth/popup-blocked") {
      return "Sign-in popup was blocked by the browser.";
    }
    if (err.message) return err.message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export async function hashPassword(password: string): Promise<string> {
  const data = new TextEncoder().encode(password);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function generateRoomKey(length = 12): string {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

/** URL-safe random room ID used when admin leaves Room ID blank. */
export function generateRoomId(length = 10): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

/** One-click invite URL that carries room ID + access key. */
export function buildInviteLink(roomId: string, roomKey: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const params = new URLSearchParams({
    room: roomId,
    key: roomKey,
  });
  return `${origin}/?${params.toString()}`;
}

export function buildInviteText(roomId: string, roomKey: string): string {
  const link = buildInviteLink(roomId, roomKey);
  return [
    "You're invited to an Anonymous chat room.",
    "Open this link to join automatically:",
    link,
    "",
    `Room ID: ${roomId}`,
    `Access Key: ${roomKey}`,
  ].join("\n");
}

export async function copyInviteToClipboard(
  roomId: string,
  roomKey: string
): Promise<void> {
  await navigator.clipboard.writeText(buildInviteText(roomId, roomKey));
}

export function emailInvite(roomId: string, roomKey: string): void {
  const subject = encodeURIComponent(`Anonymous room invite: ${roomId}`);
  const body = encodeURIComponent(buildInviteText(roomId, roomKey));
  window.location.href = `mailto:?subject=${subject}&body=${body}`;
}

/**
 * Admin path only — Google OAuth.
 * Never used for room entry.
 */
export async function loginAsAdmin(): Promise<User> {
  const { user } = await signInWithPopup(auth, googleProvider);

  if (user.email !== ADMIN_EMAIL || !user.emailVerified) {
    await signOut(auth);
    throw new Error("Unauthorized admin email");
  }

  return user;
}

/**
 * Room-entry path only — Firebase Anonymous Auth.
 * Does not use custom tokens, Admin SDK, or Google OAuth.
 */
export async function loginAnonymously(): Promise<User> {
  if (auth.currentUser?.isAnonymous) {
    return auth.currentUser;
  }

  if (auth.currentUser && !auth.currentUser.isAnonymous) {
    await signOut(auth);
  }

  try {
    const { user } = await signInAnonymously(auth);
    return user;
  } catch (err) {
    throw new Error(formatAuthError(err, "Anonymous sign-in failed."));
  }
}

export async function logout(): Promise<void> {
  await signOut(auth);
}

export function watchAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export function isAdminUser(user: User | null): boolean {
  return !!user?.email && user.emailVerified && user.email === ADMIN_EMAIL;
}

/** Purge local client state after a room kill-switch. */
export async function purgeClientSession(): Promise<void> {
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }

  if (typeof indexedDB !== "undefined") {
    try {
      const databases =
        typeof indexedDB.databases === "function"
          ? await indexedDB.databases()
          : [];
      await Promise.all(
        databases
          .map((entry) => entry.name)
          .filter((name): name is string => !!name)
          .map(
            (name) =>
              new Promise<void>((resolve) => {
                const request = indexedDB.deleteDatabase(name);
                request.onsuccess = () => resolve();
                request.onerror = () => resolve();
                request.onblocked = () => resolve();
              })
          )
      );
    } catch {
      // ignore
    }
  }

  await logout();
}

/**
 * Trusted join: password check + participant create run in Cloud Function
 * (Admin SDK). Client only supplies the anonymous session + access key.
 */
export type JoinRoomResult = {
  roomId: string;
  allowSelfIdentify: boolean;
  displayNameRestricted: boolean;
  assignedDisplayName: string | null;
};

export async function joinRoomSecure(options: {
  roomId: string;
  password: string;
  displayName?: string;
}): Promise<JoinRoomResult> {
  const joinRoom = httpsCallable<
    { roomId: string; password: string; displayName?: string },
    {
      ok: boolean;
      roomId: string;
      allowSelfIdentify: boolean;
      displayNameRestricted?: boolean;
      assignedDisplayName?: string | null;
    }
  >(functions, "joinRoom");

  try {
    const result = await joinRoom({
      roomId: options.roomId,
      password: options.password,
      displayName: options.displayName ?? "",
    });
    return {
      roomId: result.data.roomId || options.roomId,
      allowSelfIdentify: result.data.allowSelfIdentify !== false,
      displayNameRestricted: !!result.data.displayNameRestricted,
      assignedDisplayName: result.data.assignedDisplayName ?? null,
    };
  } catch (err) {
    throw new Error(formatAuthError(err, "Failed to join room."));
  }
}

/** Fallback label when admin disables custom display names. */
export function anonymousDisplayName(uid: string): string {
  return `User_${uid.slice(0, 5)}`;
}
