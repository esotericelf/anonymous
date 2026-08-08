"use client";

import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { isAdminUser, watchAuth } from "@/lib/auth";
import {
  filterReadableMessages,
  getParticipant,
  subscribeChatroom,
  subscribeMessages,
  subscribeParticipants,
  type Chatroom,
  type Message,
  type Participant,
} from "@/lib/crud";

const MEMBERSHIP_RETRY_DELAYS_MS = [0, 150, 300, 600, 1000];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Sequential chat-room lifecycle:
 * 1) Wait for auth
 * 2) Verify participant doc at chatrooms/{roomId}/participants/{uid}
 *    (created by the trusted joinRoom callable — never client setDoc)
 * 3) Only then attach Firestore snapshot listeners
 *
 * Prevents permission-denied races when invitees land in chat before
 * membership is readable.
 */
export function useChatRoom(roomId: string) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isMemberReady, setIsMemberReady] = useState(false);
  const [membershipError, setMembershipError] = useState<string | null>(null);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [initialParticipant, setInitialParticipant] =
    useState<Participant | null>(null);
  const [room, setRoom] = useState<Chatroom | null>(null);
  const [roomResolved, setRoomResolved] = useState(false);
  const [rawMessages, setRawMessages] = useState<Message[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);

  useEffect(() => {
    const unsubscribe = watchAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Reset gate when leaving / switching rooms.
  useEffect(() => {
    setIsMemberReady(false);
    setMembershipError(null);
    setSnapshotError(null);
    setInitialParticipant(null);
    setRoom(null);
    setRoomResolved(false);
    setRawMessages([]);
    setParticipants([]);
  }, [roomId]);

  // 1. Ensure membership is verified before any collection listeners.
  useEffect(() => {
    if (!authReady || !user || !roomId) return;

    let cancelled = false;

    async function initMember() {
      setIsMemberReady(false);
      setMembershipError(null);

      try {
        const admin = isAdminUser(user);
        let self: Participant | null = null;

        for (const delay of MEMBERSHIP_RETRY_DELAYS_MS) {
          if (delay > 0) await sleep(delay);
          if (cancelled) return;

          self = await getParticipant(roomId, user!.uid);
          if (self || admin) break;
        }

        if (cancelled) return;

        if (!self && !admin) {
          setMembershipError("You are not a participant in this room.");
          setIsMemberReady(false);
          return;
        }

        setInitialParticipant(self);
        setIsMemberReady(true);
      } catch (err) {
        if (cancelled) return;
        console.error("Member init failed:", err);
        setMembershipError(
          err instanceof Error ? err.message : "Failed to verify room membership."
        );
        setIsMemberReady(false);
      }
    }

    void initMember();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, roomId]);

  // 2. Attach listeners ONLY after participant doc is ready.
  useEffect(() => {
    if (!isMemberReady || !roomId || !user) return;

    const onError = (err: Error) => {
      console.error("Snapshot error:", err);
      setSnapshotError(err.message || "Realtime sync failed.");
    };

    const unsubRoom = subscribeChatroom(
      roomId,
      (nextRoom) => {
        setRoom(nextRoom);
        setRoomResolved(true);
      },
      onError
    );
    const unsubMessages = subscribeMessages(roomId, setRawMessages, onError);
    const unsubParticipants = subscribeParticipants(
      roomId,
      setParticipants,
      onError
    );

    return () => {
      unsubRoom();
      unsubMessages();
      unsubParticipants();
    };
  }, [isMemberReady, roomId, user]);

  const selfParticipant =
    participants.find((entry) => entry.uid === user?.uid) ?? initialParticipant;
  const messages = filterReadableMessages(
    rawMessages,
    selfParticipant,
    user?.uid,
    isAdminUser(user)
  );

  return {
    user,
    authReady,
    isMemberReady,
    membershipError,
    snapshotError,
    error: membershipError ?? snapshotError,
    initialParticipant,
    room,
    roomResolved,
    setRoom,
    messages,
    setMessages: setRawMessages,
    participants,
    setParticipants,
  };
}
