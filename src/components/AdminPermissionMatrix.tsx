"use client";

import { useMemo, useState } from "react";
import { LoaderCircle, Save } from "lucide-react";
import {
  participantLabel,
  updateParticipantPermissions,
  type Participant,
  type ParticipantPermissions,
} from "@/lib/crud";

type Props = {
  roomId: string;
  participants: Participant[];
  disabled?: boolean;
};

function toggleListValue(
  current: string[],
  value: string,
  checked: boolean
): string[] {
  if (value === "ALL") {
    return checked ? ["ALL"] : [];
  }
  const withoutAll = current.filter((item) => item !== "ALL");
  if (checked) {
    return Array.from(new Set([...withoutAll, value]));
  }
  return withoutAll.filter((item) => item !== value);
}

export default function AdminPermissionMatrix({
  roomId,
  participants,
  disabled = false,
}: Props) {
  const [drafts, setDrafts] = useState<Record<string, ParticipantPermissions>>(
    {}
  );
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const sorted = useMemo(
    () =>
      [...participants].sort((a, b) =>
        participantLabel(a).localeCompare(participantLabel(b))
      ),
    [participants]
  );

  function permissionsFor(participant: Participant): ParticipantPermissions {
    return drafts[participant.uid] ?? participant.permissions;
  }

  function patchPermissions(
    uid: string,
    base: ParticipantPermissions,
    patch: Partial<ParticipantPermissions>
  ) {
    setDrafts((prev) => ({
      ...prev,
      [uid]: { ...base, ...patch },
    }));
    setSuccess(null);
    setError(null);
  }

  async function saveRow(participant: Participant) {
    const next = permissionsFor(participant);
    setSavingUid(participant.uid);
    setError(null);
    setSuccess(null);
    try {
      await updateParticipantPermissions(roomId, participant.uid, next);
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[participant.uid];
        return copy;
      });
      setSuccess(`Updated ${participantLabel(participant)}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update permissions."
      );
    } finally {
      setSavingUid(null);
    }
  }

  if (sorted.length === 0) {
    return (
      <div className="panel p-5 text-sm text-muted">
        No active participants yet. They will appear here in real time after
        joining.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="panel overflow-x-auto">
        <table className="min-w-[56rem] w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-accent-soft">
              <th className="px-3 py-3 font-mono text-xs text-slate-500">
                Participant
              </th>
              <th className="px-3 py-3 font-mono text-xs text-slate-500">
                Can Read From
              </th>
              <th className="px-3 py-3 font-mono text-xs text-slate-500">
                Can Send To
              </th>
              <th className="px-3 py-3 text-center font-mono text-xs text-slate-500">
                Image
              </th>
              <th className="px-3 py-3 text-center font-mono text-xs text-slate-500">
                Video
              </th>
              <th className="px-3 py-3 text-center font-mono text-xs text-slate-500">
                Link
              </th>
              <th className="px-3 py-3 font-mono text-xs text-slate-500">
                File Limits
              </th>
              <th className="px-3 py-3 font-mono text-xs text-slate-500" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((participant) => {
              const perms = permissionsFor(participant);
              const dirty = Boolean(drafts[participant.uid]);
              const otherUids = sorted
                .map((entry) => entry.uid)
                .filter((uid) => uid !== participant.uid);

              return (
                <tr
                  key={participant.uid}
                  className="border-b border-slate-200 align-top last:border-b-0"
                >
                  <td className="px-3 py-3">
                    <p className="font-bold text-ink">
                      {participantLabel(participant)}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      {participant.uid.slice(0, 12)}…
                    </p>
                  </td>

                  <td className="px-3 py-3">
                    <AudiencePicker
                      disabled={disabled}
                      values={perms.canReadFrom}
                      options={otherUids}
                      labels={Object.fromEntries(
                        sorted.map((entry) => [
                          entry.uid,
                          participantLabel(entry),
                        ])
                      )}
                      onChange={(next) =>
                        patchPermissions(participant.uid, perms, {
                          canReadFrom: next,
                        })
                      }
                    />
                  </td>

                  <td className="px-3 py-3">
                    <AudiencePicker
                      disabled={disabled}
                      values={perms.canSendTo}
                      options={otherUids}
                      labels={Object.fromEntries(
                        sorted.map((entry) => [
                          entry.uid,
                          participantLabel(entry),
                        ])
                      )}
                      onChange={(next) =>
                        patchPermissions(participant.uid, perms, {
                          canSendTo: next,
                        })
                      }
                    />
                  </td>

                  <td className="px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={perms.allowImages}
                      onChange={(e) =>
                        patchPermissions(participant.uid, perms, {
                          allowImages: e.target.checked,
                          maxImageSizeMB: e.target.checked
                            ? perms.maxImageSizeMB || 5
                            : 0,
                        })
                      }
                    />
                  </td>

                  <td className="px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={perms.allowVideos}
                      onChange={(e) =>
                        patchPermissions(participant.uid, perms, {
                          allowVideos: e.target.checked,
                          maxVideoSizeMB: e.target.checked
                            ? perms.maxVideoSizeMB || 50
                            : 0,
                        })
                      }
                    />
                  </td>

                  <td className="px-3 py-3 text-center">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={perms.allowLinks}
                      onChange={(e) =>
                        patchPermissions(participant.uid, perms, {
                          allowLinks: e.target.checked,
                        })
                      }
                    />
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex flex-col gap-1.5 text-xs font-medium">
                      <label className="flex items-center gap-2">
                        Img
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          disabled={disabled || !perms.allowImages}
                          value={perms.maxImageSizeMB}
                          onChange={(e) =>
                            patchPermissions(participant.uid, perms, {
                              maxImageSizeMB: Number(e.target.value),
                            })
                          }
                          className="field field-plain !w-16 !px-2 !py-1 !text-xs"
                        />
                        MB
                      </label>
                      <label className="flex items-center gap-2">
                        Vid
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          disabled={disabled || !perms.allowVideos}
                          value={perms.maxVideoSizeMB}
                          onChange={(e) =>
                            patchPermissions(participant.uid, perms, {
                              maxVideoSizeMB: Number(e.target.value),
                            })
                          }
                          className="field field-plain !w-16 !px-2 !py-1 !text-xs"
                        />
                        MB
                      </label>
                      <label className="flex items-center gap-2">
                        File
                        <input
                          type="number"
                          min={0}
                          step="0.1"
                          disabled={disabled}
                          value={perms.maxFileSizeMB}
                          onChange={(e) =>
                            patchPermissions(participant.uid, perms, {
                              allowFiles: Number(e.target.value) > 0,
                              maxFileSizeMB: Number(e.target.value),
                            })
                          }
                          className="field field-plain !w-16 !px-2 !py-1 !text-xs"
                        />
                        MB
                      </label>
                    </div>
                  </td>

                  <td className="px-3 py-3">
                    <button
                      type="button"
                      disabled={disabled || !dirty || savingUid === participant.uid}
                      onClick={() => void saveRow(participant)}
                      className="btn btn-primary !px-3 !py-1.5 text-xs"
                    >
                      {savingUid === participant.uid ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <Save className="size-3.5" />
                      )}
                      Save
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {success && (
        <p className="text-sm font-medium text-ink" role="status">
          {success}
        </p>
      )}
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function AudiencePicker({
  values,
  options,
  labels,
  onChange,
  disabled,
}: {
  values: string[];
  options: string[];
  labels: Record<string, string>;
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const allSelected = values.includes("ALL");

  return (
    <div className="flex max-h-36 flex-col gap-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 text-xs">
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          disabled={disabled}
          checked={allSelected}
          onChange={(e) =>
            onChange(toggleListValue(values, "ALL", e.target.checked))
          }
        />
        ALL
      </label>
      {!allSelected &&
        options.map((uid) => (
          <label key={uid} className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={disabled}
              checked={values.includes(uid)}
              onChange={(e) =>
                onChange(toggleListValue(values, uid, e.target.checked))
              }
            />
            <span className="truncate">{labels[uid] ?? uid.slice(0, 8)}</span>
          </label>
        ))}
    </div>
  );
}
