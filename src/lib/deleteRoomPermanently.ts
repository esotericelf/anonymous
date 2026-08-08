import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  writeBatch,
  type CollectionReference,
  type DocumentData,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  deleteObject,
  listAll,
  ref,
  type StorageReference,
} from "firebase/storage";
import { db, functions, storage } from "@/lib/firebase";

const BATCH_LIMIT = 450;

function assertSafeRoomId(roomId: string): string {
  const id = roomId.trim();
  if (!id || id.includes("/") || id.includes("..")) {
    throw new Error("Invalid room ID.");
  }
  return id;
}

/** Delete every document in a collection using chunked write batches. */
async function deleteCollectionInBatches(
  colRef: CollectionReference<DocumentData>
): Promise<number> {
  const snapshot = await getDocs(colRef);
  if (snapshot.empty) return 0;

  const refs = snapshot.docs.map((docSnap) => docSnap.ref);
  for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const docRef of refs.slice(i, i + BATCH_LIMIT)) {
      batch.delete(docRef);
    }
    await batch.commit();
  }
  return refs.length;
}

/** Recursively delete Storage objects under a folder prefix. */
async function deleteStorageFolder(folderRef: StorageReference): Promise<void> {
  const listing = await listAll(folderRef);
  await Promise.all(
    listing.prefixes.map((prefixRef) => deleteStorageFolder(prefixRef))
  );
  await Promise.all(listing.items.map((itemRef) => deleteObject(itemRef)));
}

/**
 * Client-side cascade for known chatroom subcollections + Storage prefix.
 * Paths match this app's model: chatrooms/{roomId}/… (not rooms/members).
 */
async function purgeRoomClientCascade(roomId: string): Promise<void> {
  // 1–2. Delete known subcollections in batches
  await deleteCollectionInBatches(
    collection(db, "chatrooms", roomId, "messages")
  );
  await deleteCollectionInBatches(
    collection(db, "chatrooms", roomId, "participants")
  );
  await deleteCollectionInBatches(
    collection(db, "chatrooms", roomId, "secrets")
  );
  await deleteCollectionInBatches(
    collection(db, "chatrooms", roomId, "favorites")
  );

  // 3. Delete root room document
  await deleteDoc(doc(db, "chatrooms", roomId));

  // 4. Clean up Storage files under chatrooms/{roomId}/
  try {
    await deleteStorageFolder(ref(storage, `chatrooms/${roomId}`));
  } catch (err) {
    console.warn("Storage cleanup warning:", err);
  }
}

/**
 * Permanently purge a chatroom and all associated artifacts from Firestore
 * and Cloud Storage. Prefer the admin `killRoom` callable (recursiveDelete +
 * bucket prefix wipe); fall back to a client cascade for remnant docs.
 */
export async function purgeRoomPermanently(roomId: string): Promise<void> {
  const id = assertSafeRoomId(roomId);

  try {
    const killRoom = httpsCallable<
      { roomId: string },
      {
        ok: boolean;
        roomId: string;
        deletedFiles: number;
        alreadyGone?: boolean;
      }
    >(functions, "killRoom");

    await killRoom({ roomId: id });
    return;
  } catch (err) {
    console.warn(
      "killRoom callable failed; attempting client cascade purge:",
      err
    );
  }

  await purgeRoomClientCascade(id);
}
