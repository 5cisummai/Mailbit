import { apiUrl, getSessionToken, readAttachmentBytes, request } from "./api";

export type MailAttachment = {
  id: string;
  name: string;
  size: number;
  mediaType: string;
  kind: "file" | "inline" | "provider";
  contentId?: string;
  providerUrl?: string;
};

export function attachmentsPath(mailboxId: string, messageId: string) {
  return `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/attachments`;
}

export async function messageAttachments(path: string, signal?: AbortSignal, reusable = true) {
  const { attachments } = await request<{ attachments: MailAttachment[] }>(path, { signal, cache: reusable ? undefined : "no-store" });
  return attachments;
}

const smallAttachmentLimit = 1024 * 1024;
const overLimit = Symbol("attachment exceeds cache limit");

async function smallBlob(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The attachment data is unavailable.");
  const chunks: BlobPart[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks, { type: "application/octet-stream" });
      bytes += value.byteLength;
      if (bytes > smallAttachmentLimit) {
        await reader.cancel();
        throw overLimit;
      }
      chunks.push(Uint8Array.from(value));
    }
  } finally {
    reader.releaseLock();
  }
}

export async function fetchAttachment(path: string, file: MailAttachment, signal?: AbortSignal, reusable = true) {
  const endpoint = path + "/" + encodeURIComponent(file.id);
  if (reusable && file.kind !== "provider" && file.size > 0 && file.size <= smallAttachmentLimit) {
    try {
      const blob = await readAttachmentBytes(endpoint, smallAttachmentLimit,
        async (token, sharedSignal) => smallBlob(await downloadAttachment(endpoint, token, sharedSignal)), signal);
      return new Response(blob);
    } catch (error) {
      if (error !== overLimit) throw error;
    }
  }
  signal?.throwIfAborted();
  const token = getSessionToken();
  if (!token) throw new Error("Sign in again to download attachments.");
  return downloadAttachment(endpoint, token, signal);
}

async function downloadAttachment(endpoint: string, token: string, signal?: AbortSignal) {
  const response = await fetch(apiUrl + endpoint, {
    headers: { Authorization: "Bearer " + token }, cache: "no-store", redirect: "error", signal,
  });
  if (!response.ok) throw new Error("Could not download the attachment. Try again.");
  return response;
}
