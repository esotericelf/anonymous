import {
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase";

/** Strict admin allowlist — only this email may use OAuth admin privileges. */
export const ADMIN_EMAIL = "esoteric.elf@gmail.com";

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

export function buildInviteText(roomId: string, roomKey: string): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const link = `${origin}/?room=${encodeURIComponent(roomId)}`;
  return [
    "You're invited to an Anonymous chat room.",
    `Room ID: ${roomId}`,
    `Access Key: ${roomKey}`,
    `Link: ${link}`,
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

export async function loginAsAdmin(): Promise<User> {
  const { user } = await signInWithPopup(auth, googleProvider);

  if (user.email !== ADMIN_EMAIL) {
    await signOut(auth);
    throw new Error("Unauthorized admin email");
  }

  return user;
}

export async function loginAnonymously(): Promise<User> {
  const { user } = await signInAnonymously(auth);
  return user;
}

export async function logout(): Promise<void> {
  await signOut(auth);
}

export function watchAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export function isAdminUser(user: User | null): boolean {
  return !!user?.email && user.email === ADMIN_EMAIL;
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
