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

/** Default grants applied only by the trusted join path (Admin SDK). */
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
