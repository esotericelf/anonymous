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
      return message.text?.trim() || "Image";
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

type EmbeddedImage = {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  format: "JPEG" | "PNG";
};

async function loadImageForPdf(url: string): Promise<EmbeddedImage | null> {
  try {
    const response = await fetch(url, { mode: "cors", credentials: "omit" });
    if (!response.ok) return null;
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = objectUrl;
      });

      const maxEdge = 1600;
      const scale = Math.min(1, maxEdge / Math.max(img.width, img.height, 1));
      const widthPx = Math.max(1, Math.round(img.width * scale));
      const heightPx = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = widthPx;
      canvas.height = heightPx;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, widthPx, heightPx);
      ctx.drawImage(img, 0, 0, widthPx, heightPx);

      const isPng = blob.type.includes("png");
      const dataUrl = isPng
        ? canvas.toDataURL("image/png")
        : canvas.toDataURL("image/jpeg", 0.86);

      return {
        dataUrl,
        widthPx,
        heightPx,
        format: isPng ? "PNG" : "JPEG",
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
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
 * Build a chat transcript PDF from message data, embedding image media
 * when CORS-accessible. Avoids html2canvas (lab/oklch unsupported).
 */
export async function exportChatPdf(
  options: ExportChatPdfOptions
): Promise<void> {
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
  const maxImageHeight = 110;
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

      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      const headerLines = pdf.splitTextToSize(header, maxWidth) as string[];
      ensureSpace(headerLines.length * 4.5 + 2);
      pdf.text(headerLines, marginX, y);
      y += headerLines.length * 4.5 + 1.5;

      if (message.type === "image" && message.mediaUrl) {
        const caption = message.text?.trim();
        if (caption) {
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(10);
          pdf.setTextColor(71, 85, 105);
          const captionLines = pdf.splitTextToSize(caption, maxWidth) as string[];
          ensureSpace(captionLines.length * 4.5 + 2);
          pdf.text(captionLines, marginX, y);
          y += captionLines.length * 4.5 + 1;
        }

        const embedded = await loadImageForPdf(message.mediaUrl);
        if (embedded) {
          const ratio = embedded.heightPx / embedded.widthPx;
          let drawWidth = Math.min(maxWidth, 120);
          let drawHeight = drawWidth * ratio;
          if (drawHeight > maxImageHeight) {
            drawHeight = maxImageHeight;
            drawWidth = drawHeight / ratio;
          }
          ensureSpace(drawHeight + 4);
          pdf.addImage(
            embedded.dataUrl,
            embedded.format,
            marginX,
            y,
            drawWidth,
            drawHeight
          );
          y += drawHeight + 5;
        } else {
          pdf.setFont("helvetica", "italic");
          pdf.setFontSize(10);
          pdf.setTextColor(100, 116, 139);
          const fallback = `[Image unavailable] ${message.mediaUrl}`;
          const lines = pdf.splitTextToSize(fallback, maxWidth) as string[];
          ensureSpace(lines.length * 4.5 + 3);
          pdf.text(lines, marginX, y);
          y += lines.length * 4.5 + 4;
        }
        continue;
      }

      const body = messageBody(message) || "(empty)";
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(11);
      pdf.setTextColor(30, 41, 59);
      const bodyLines = pdf.splitTextToSize(body, maxWidth) as string[];
      ensureSpace(bodyLines.length * 5.2 + 4);
      pdf.text(bodyLines, marginX, y);
      y += bodyLines.length * 5.2 + 4.5;
    }
  }

  const fileName =
    options.fileName ||
    `chat-history-${roomId}-${new Date().toISOString().slice(0, 10)}.pdf`;
  pdf.save(fileName);
}
