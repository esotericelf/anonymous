import { jsPDF } from "jspdf";
import type { Message } from "@/lib/crud";

function formatTimestamp(value: Message["timestamp"]): string {
  if (!value) return "";
  const date =
    typeof value?.toDate === "function"
      ? value.toDate()
      : value instanceof Date
        ? value
        : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString();
}

function messageBody(message: Message): string {
  switch (message.type) {
    case "link":
      return message.text || "(link)";
    case "image":
      return `[Image] ${message.text || message.mediaUrl || ""}`.trim();
    case "video":
      return `[Video] ${message.text || message.mediaUrl || ""}`.trim();
    case "file": {
      const size =
        message.fileSizeMB != null ? ` (${message.fileSizeMB} MB)` : "";
      return `[File] ${message.text || "attachment"}${size}`;
    }
    default:
      return message.text || "";
  }
}

export type ExportChatPdfOptions = {
  roomId: string;
  roomTitle?: string;
  messages: Message[];
  senderLabel: (senderId: string) => string;
  fileName?: string;
};

/**
 * Build a chat transcript PDF from message data.
 * Avoids html2canvas, which cannot parse modern CSS color functions
 * (lab / oklch) used by Tailwind v4 and silently fails export.
 */
export function exportChatPdf(options: ExportChatPdfOptions): void {
  const { roomId, roomTitle, messages, senderLabel } = options;
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const marginX = 14;
  const marginTop = 16;
  const marginBottom = 16;
  const maxWidth = pageWidth - marginX * 2;
  let y = marginTop;

  const ensureSpace = (needed: number) => {
    if (y + needed <= pageHeight - marginBottom) return;
    pdf.addPage();
    y = marginTop;
  };

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(16);
  pdf.setTextColor(15, 23, 42);
  pdf.text("Anonymous — chat export", marginX, y);
  y += 8;

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(100, 116, 139);
  const meta = [
    roomTitle ? `Room: ${roomTitle}` : null,
    `Room ID: ${roomId}`,
    `Exported: ${new Date().toLocaleString()}`,
    `Messages: ${messages.length}`,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const metaLines = pdf.splitTextToSize(meta, maxWidth) as string[];
  ensureSpace(metaLines.length * 5 + 4);
  pdf.text(metaLines, marginX, y);
  y += metaLines.length * 5 + 6;

  pdf.setDrawColor(226, 232, 240);
  pdf.line(marginX, y, pageWidth - marginX, y);
  y += 8;

  if (messages.length === 0) {
    pdf.setTextColor(100, 116, 139);
    pdf.text("No messages to export.", marginX, y);
  } else {
    for (const message of messages) {
      const sender = senderLabel(message.senderId);
      const when = formatTimestamp(message.timestamp);
      const header = when ? `${sender}  ·  ${when}` : sender;
      const body = messageBody(message) || "(empty)";

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      const headerLines = pdf.splitTextToSize(header, maxWidth) as string[];

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(11);
      pdf.setTextColor(30, 41, 59);
      const bodyLines = pdf.splitTextToSize(body, maxWidth) as string[];

      const blockHeight =
        headerLines.length * 4.5 + bodyLines.length * 5.2 + 6;
      ensureSpace(blockHeight);

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      pdf.text(headerLines, marginX, y);
      y += headerLines.length * 4.5 + 1.5;

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(11);
      pdf.setTextColor(30, 41, 59);
      pdf.text(bodyLines, marginX, y);
      y += bodyLines.length * 5.2 + 4.5;
    }
  }

  const fileName =
    options.fileName ||
    `chat-history-${roomId}-${new Date().toISOString().slice(0, 10)}.pdf`;
  pdf.save(fileName);
}
