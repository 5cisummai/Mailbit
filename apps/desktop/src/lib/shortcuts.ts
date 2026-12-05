/**
 * Keyboard commands implemented by the desktop UI, plus contextual navigation.
 * Keep this list in sync with the handlers when adding or changing commands.
 */
export const shortcutReference = [
  {
    id: "search",
    title: "Search mail and folders",
    keys: "Command + K / Control + K",
    context: "Mailbox",
    description: "Open or close the search dialog from a mailbox page.",
  },
  {
    id: "compose",
    title: "Compose a message",
    keys: "Command + N / Control + N",
    context: "Mailbox",
    description: "Start a new message when a sending account is available.",
  },
  {
    id: "send-message",
    title: "Send a message",
    keys: "Command + Enter / Control + Enter",
    context: "Compose",
    description: "Send the current draft when sending is available.",
  },
  {
    id: "range-selection",
    title: "Select a range of messages",
    keys: "Shift + Space",
    context: "Message list",
    description: "With a message checkbox focused, extend selection from the last selected checkbox.",
  },
  {
    id: "sidebar-toggle",
    title: "Toggle sidebar",
    keys: "Command + B / Control + B",
    context: "Mailbox",
    description: "Show or hide the mailbox sidebar.",
  },
  {
    id: "sidebar-navigation",
    title: "Move between sidebar items",
    keys: "Up arrow / Down arrow",
    context: "Sidebar",
    description: "With a sidebar item focused, move focus to the previous or next item.",
  },
  {
    id: "message-navigation",
    title: "Move between messages",
    keys: "Up arrow / Down arrow / Home / End",
    context: "Message list",
    description: "With a message row focused, move to an adjacent message or the first or last visible row.",
  },
  {
    id: "message-open",
    title: "Open a message",
    keys: "Enter / Space",
    context: "Message list",
    description: "Activate the focused message row.",
  },
  {
    id: "message-actions",
    title: "Open actions for the focused message",
    keys: "Shift + F10 / Context Menu",
    context: "Message list",
    description: "Open the message actions menu from the focused message.",
  },
  {
    id: "return-to-messages",
    title: "Return to the message list",
    keys: "Escape",
    context: "Reader",
    description: "Close the message and return focus to the list.",
  },
  {
    id: "message-toolbar",
    title: "Move between message actions",
    keys: "Left arrow / Right arrow / Home / End",
    context: "Message toolbar",
    description: "With a message action focused, move between enabled actions.",
  },
  {
    id: "sidebar-resize",
    title: "Resize sidebar",
    keys: "Left arrow / Right arrow",
    context: "Mailbox sidebar",
    description: "With the sidebar resize handle focused, adjust its width.",
  },
] as const;

/** Match all search terms across the action, keys, context, and description. */
export function filterShortcuts(query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return shortcutReference.filter((shortcut) => {
    const text = `${shortcut.title} ${shortcut.keys} ${shortcut.context} ${shortcut.description}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
