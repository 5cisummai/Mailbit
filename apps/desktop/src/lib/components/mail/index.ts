export { default as MailList } from "./MailList.svelte";
export { default as MailViewer } from "./MailViewer.svelte";
export { default as MailboxPage } from "./MailboxPage.svelte";
export { default as EmailBody } from "./EmailBody.svelte";
export { default as ComposeView } from "./ComposeView.svelte";
export { buildForwardDraft, buildReplyDraft, parseRecipients, validateCompose } from "./compose";
export {
  mailFolders,
  mailFolderRoutes,
  isMailFolderId,
  type MailFolder,
  type MailFolderId,
} from "./folders";
export {
  formatReceived,
  hasAttachments,
  sampleLabels,
  createTimeGrouper,
  timeGroups,
  type MailLabel,
  type Message,
  type MessageAction,
  type MessageEntry,
  type MessageGroup,
  type MessageLabel,
} from "./types";
