type GmailPart = {
  filename?: string;
  headers?: { name?: string; value?: string }[];
  parts?: GmailPart[];
};

export function gmailHasAttachments(part: GmailPart | undefined): boolean {
  if (!part) return false;
  const disposition = part.headers?.find((header) => header.name?.toLowerCase() === "content-disposition")?.value;
  const inline = /^\s*inline(?:\s*;|$)/i.test(disposition ?? "") ||
    (!disposition && Boolean(part.headers?.some((header) => header.name?.toLowerCase() === "content-id")));
  const attachment = /^\s*attachment(?:\s*;|$)/i.test(disposition ?? "");
  return attachment || (!inline && Boolean(part.filename)) || (part.parts?.some(gmailHasAttachments) ?? false);
}
