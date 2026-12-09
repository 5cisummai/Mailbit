<script lang="ts">
  import { timeZonePreference } from "$lib/settings/time-zone.svelte";
  import { consumeInboxReveal, onboardingComplete } from "$lib/onboarding";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import * as Collapsible from "$lib/components/ui/collapsible";
  import { browser } from "$app/environment";
  import { goto } from "$app/navigation";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import { toast } from "svelte-sonner";
  import { Reply, Forward, Tag, Tags } from "@lucide/svelte";
  import * as Dialog from "$lib/components/ui/dialog";
  import { Button, buttonVariants } from "$lib/components/ui/button";
  import { Badge } from "$lib/components/ui/badge";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import * as Item from "$lib/components/ui/item";
  import * as Popover from "$lib/components/ui/popover";
  import MessageCategoryBadge from "./MessageCategoryBadge.svelte";
  import { categoryColor } from "./category-colors";
  import * as Avatar from "$lib/components/ui/avatar";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";
  import * as Command from "$lib/components/ui/command";
  import { Input } from "$lib/components/ui/input";
  import { aiSettings } from "$lib/settings/ai.svelte";
  import { uiSettings } from "$lib/settings/ui.svelte";
  import { readingSettings } from "$lib/settings/reading.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { ApiError, getSessionToken, hasSession, peekRequest, peekSenderPhoto, request, requestSenderPhoto, senderPhotoKeys, senderPhotoMaxAge, signOut } from "$lib/api";
  import { categoryDefinitions, type Taxonomy } from "$lib/settings/categorization";
  import MailList from "./MailList.svelte";
  import MailListRow from "./MailListRow.svelte";
  import MailEmptyState from "./MailEmptyState.svelte";
  import AgentChat from "$lib/components/agent/AgentChat.svelte";
  import MailViewer from "./MailViewer.svelte";
  import { openReaderWindow } from "./reader-window";
  import { CloudDownload, ExternalLink } from "@lucide/svelte";
  import ComposeView, { flushDraftSaves } from "./ComposeView.svelte";
  import { buildCorrespondentIndex } from "./correspondent-index";
  import { desktopUpdates, downloadDesktopUpdate, restartToUpdate } from "$lib/desktop-updates.svelte";
  import AiFilterDialog from "./AiFilterDialog.svelte";
  import { setInboxBadge } from "$lib/inbox-activity";
  import { composeRequests } from "$lib/compose-requests.svelte";
  import { buildForwardDraft, buildReplyDraft } from "./compose";
  import { htmlToText } from "./html-to-text";
  import { createCategoryCorrections, type MessageCategory } from "./category-corrections";
  import { refreshCategoryBatches } from "./category-refresh";
  import { acceptCategorySnapshot, clearMessageCategories, initialCategorySnapshot, rejectStaleTaxonomy } from "./category-snapshot";
  import { createReadTracker } from "./read-tracker";
  import { mailFolderRoutes, mailFolders, type MailFolderId } from "./folders";
  import { messagePagePath } from "./message-query";
  import {
    groupEntriesByCategory,
    hasAttachments,
    listCorrespondent,
    sampleLabels,
    createTimeGrouper,
    timeGroups,
    type MailLabel,
    type Message,
    type MessageAction,
    type MessageEntry,
  } from "./types";
  import * as Resizable from "$lib/components/ui/resizable";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { desktopSidebarContentClass, desktopSidebarLabelClass, desktopSidebarRowClass, desktopSidebarWidth } from "$lib/components/ui/sidebar/desktop-sidebar";
  import { Inbox, Send, FileText, Archive, Search, Mail, SquarePen, Star, Trash2, Navigation, Wand2, Clock, CircleAlert, Settings, ChevronLeft, ChevronRight, ChevronsUpDown, LogOut, ListFilter, Ellipsis, SlidersHorizontal, MailOpen, List, Layers, Mails, ArrowDownWideNarrow, ArrowUpNarrowWide, UserRound, Type, RotateCcw, RefreshCw, Columns2, PanelTop, Paperclip, ArrowLeft, ArrowUp, ArrowDown, Keyboard } from "@lucide/svelte";

  const refreshInBackground = isTauri() && /Macintosh/i.test(navigator.userAgent);
  let { folder: routeFolder }: { folder: MailFolderId } = $props();
  const revealInbox = consumeInboxReveal();
  type SidebarLabel = MailLabel & { key: string; source: string; mailboxId?: string };
  let shortcut = $state<SidebarLabel | null>(null);
  const folder = $derived(shortcut ? "all" : routeFolder);
  const currentFolder = $derived(mailFolders[folder]);
  const folderLabel = $derived(shortcut?.name ?? currentFolder.label);

  type Mailbox = { id: string; provider: "google" | "microsoft"; connected: boolean; canModify?: boolean; canSend?: boolean; email?: string | null };
  type ApiMessage = Omit<Message, "receivedAt"> & { receivedAt: string };
  type MessagePage = { messages: ApiMessage[]; nextCursor: string | null; taxonomy: Taxonomy | null };
  type SessionUser = { id: string; name: string; email: string; image?: string | null };
  let user = $state<SessionUser | null>(null);
  let messages = $state<Message[]>([]);
  let mailboxes = $state<Mailbox[]>([]);
  let selectedMailbox = $state("");
  const allMailboxOption = "all-mailboxes";
  let showAllMailboxes = $state(true);
  const connectedMailboxes = $derived(mailboxes.filter((mailbox) => mailbox.connected));
  let mailboxFilter = $state<string[] | null>(null);
  const visibleMailboxes = $derived(connectedMailboxes.filter(({ id }) => mailboxFilter === null || mailboxFilter.includes(id)));
  const nativeShortcut = $derived(shortcut && !shortcut.mailboxId ? shortcut.id : null);
  const listMailboxes = $derived(nativeShortcut ? connectedMailboxes : visibleMailboxes);
  const showCombinedList = $derived(!shortcut?.mailboxId && (Boolean(nativeShortcut) || showAllMailboxes) && listMailboxes.length > 1);
  const mailboxScope = $derived(showCombinedList ? JSON.stringify(listMailboxes.map(({ id }) => id)) : selectedMailbox);
  const mailboxOf = (message: Message) => message.mailboxId ?? selectedMailbox;
  const mailboxInScope = (mailboxId: string) => showCombinedList
    ? listMailboxes.some(({ id }) => id === mailboxId)
    : mailboxId === selectedMailbox;
  let nextCursor = $state<string | null>(null);
  let paginationError = $state("");
  let loading = $state(false);
  let loadingMore = $state(false);
  let hasMessagePage = false;
  let mailboxStatus = $state("Loading your mailbox…");
  let mailboxState = $state<"loading" | "ready" | "error" | "connect" | "reconnect">("loading");
  let readerStatus = $state("");
  let readStatus = $state("");
  let bodyLoading = $state(false);
  let refreshStatus = $state("");
  let labels = $state<MailLabel[]>([]);
  let labelsLoading = $state(false);
  let labelsError = $state("");
  let labelRequest = 0;
  let observedLabelsByMailbox = $state<Record<string, MailLabel[]>>({});
  const observedLabels = $derived(observedLabelsByMailbox[selectedMailbox] ?? []);
  const availableLabels = $derived([...labels, ...observedLabels.filter((label) => !labels.some(({ id }) => id === label.id))]);
  let sidebarLabelIds = $state<string[] | null>(null);
  let labelsByMailbox = $state<Record<string, MailLabel[]>>({});
  let sidebarLoading = $state(false);
  let sidebarError = $state("");
  let sidebarRequest = 0;
  const sidebarOptions = $derived<SidebarLabel[]>([
    ...standardSidebarLabels(),
    ...connectedMailboxes.flatMap((mailbox) => {
      const catalog = labelsByMailbox[mailbox.id] ?? [];
      const options = mailbox.id === selectedMailbox ? availableLabels : [
        ...catalog,
        ...(observedLabelsByMailbox[mailbox.id] ?? []).filter(({ id }) => !catalog.some((label) => label.id === id)),
      ];
      const source = mailbox.email || (mailbox.provider === "google" ? "Gmail" : "Outlook");
      return options.map((label) => ({ ...label, source, mailboxId: mailbox.id, key: JSON.stringify([mailbox.id, label.id]) }));
    }),
  ]);

  function standardSidebarLabels(): SidebarLabel[] {
    return categoryDefinitions.map(({ id, name }) => ({ id, name, key: "mailbit:" + id, source: "Mailbit" }));
  }
  let categoryView = $state(1);
  let viewLabelIds = $state<Record<number, string[]>>({});
  const savedLabels = $derived(viewLabelIds[categoryView] ?? []);
  const queryLabels = $derived(shortcut ? (shortcut.mailboxId ? [shortcut.id] : []) : folder === "inbox" && !showCombinedList ? savedLabels : []);
  const sidebarLabels = $derived((sidebarLabelIds ?? sidebarOptions.map(({ key }) => key))
    .flatMap((key) => sidebarOptions.find((label) => label.key === key) ?? []));
  let labelEditor = $state<"sidebar" | "view" | null>(null);
  let draftLabelIds = $state<string[]>([]);
  const editorLabelIds = $derived([...new Set([...draftLabelIds, ...(labelEditor === "sidebar" ? sidebarOptions.map(({ key }) => key) : availableLabels.map(({ id }) => id))])]);
  let messageQueryRevision = 0;

  function loadLabelPreferences(mailboxId: string) {
    try {
      const preferences = JSON.parse(localStorage.getItem(`mailbit:labels:${mailboxId}`) ?? "{}");
      const ids = (value: unknown) => Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
      viewLabelIds = Object.fromEntries(Object.entries(preferences.views ?? {}).map(([version, value]) => [version, ids(value)]));
    } catch {
      viewLabelIds = {};
    }
  }

  function persistLabelPreferences() {
    try {
      localStorage.setItem(`mailbit:labels:${selectedMailbox}`, JSON.stringify({ ...JSON.parse(localStorage.getItem(`mailbit:labels:${selectedMailbox}`) ?? "{}"), views: viewLabelIds }));
    } catch {
      toast.error("Could not save label preferences on this device.");
    }
  }

  function resetMessageQuery() {
    messageQueryRevision++;
    loading = false;
    loadingMore = false;
    refreshPending = false;
    messages = [];
    hasMessagePage = false;
    loadedMore = false;
    nextCursor = null;
    paginationError = "";
    mailboxStatus = "Loading messages…";
    mailboxState = selectedMailbox ? "loading" : mailboxes.length ? "reconnect" : "connect";
    checkedMessages.clear();
    selectionAnchor = undefined;
    collapsedGroups.clear();
    focusedMessage = null;
    readerRequest++;
    bodyLoading = false;
    readerStatus = "";
    readStatus = "";
    categoryRefreshController?.abort();
    void loadMessages();
  }

  function selectLabelShortcut(label: SidebarLabel | null) {
    overlayItem = null;
    if (shortcut?.key === label?.key) return;
    if (label?.mailboxId) {
      if (selectedMailbox !== label.mailboxId) {
        categoryView = 1;
        categorySnapshot = initialCategorySnapshot();
        categoryErrors = {};
        activateMailbox(label.mailboxId);
      }
    } else if (label) {
      if (categoryView !== 1) categorySnapshot = initialCategorySnapshot();
      categoryView = 1;
    } else if (!visibleMailboxes.some(({ id }) => id === selectedMailbox) && visibleMailboxes[0]) {
      categoryView = 1;
      categorySnapshot = initialCategorySnapshot();
      categoryErrors = {};
      activateMailbox(visibleMailboxes[0].id);
    }
    shortcut = label;
    if (!label) restoreCategoryView();
    resetMessageQuery();
  }

  function activateMailbox(id: string) {
    clearTimeout(markReadTimer);
    selectedMailbox = id;
    labels = labelsByMailbox[id] ?? [];
    categoryViews = [];
    loadLabelPreferences(id);
    void loadLabels(id);
    void loadCategoryViews();
  }

  function switchMailbox(id: string) {
    if (!user || id === selectedMailbox || !mailboxes.some((mailbox) => mailbox.id === id && mailbox.connected)) return;
    sessionStorage.setItem(`mailbit.selectedMailbox.${user.id}`, id);
    shortcut = null;
    categoryView = 1;
    categorySnapshot = initialCategorySnapshot();
    categoryErrors = {};
    activateMailbox(id);
    resetMessageQuery();
  }

  function applyMailboxFilter(ids: string[]) {
    if (!user || !ids.length) return;
    overlayItem = null;
    const filter = ids.length === connectedMailboxes.length ? null : ids;
    const showAll = filter === null || ids.length > 1;
    if (!shortcut && showAll === showAllMailboxes && JSON.stringify(filter) === JSON.stringify(mailboxFilter)) return;
    mailboxFilter = filter;
    showAllMailboxes = showAll;
    if (showCombinedList) {
      categoryView = 1;
      labelFilter = [];
      categorySnapshot = initialCategorySnapshot();
      taxonomyError = "";
      categoryRefreshError = "";
    }
    if (ids.includes(selectedMailbox)) {
      shortcut = null;
      restoreCategoryView();
      resetMessageQuery();
    } else switchMailbox(ids[0]);
    sessionStorage.setItem(`mailbit.selectedMailbox.${user.id}`, showAllMailboxes ? allMailboxOption : ids[0]);
    sessionStorage.setItem(`mailbit.mailboxFilter.${user.id}`, JSON.stringify(mailboxFilter));
  }

  function editLabelPreferences(mode: "sidebar" | "view") {
    draftLabelIds = mode === "sidebar" ? (sidebarLabelIds ?? sidebarOptions.map(({ key }) => key)).slice() : savedLabels.slice();
    if (mode === "sidebar" && !sidebarLoading) void loadSidebarLabels();
    labelEditor = mode;
  }

  function moveSidebarLabel(id: string, offset: number) {
    const from = draftLabelIds.indexOf(id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= draftLabelIds.length) return;
    const reordered = draftLabelIds.slice();
    [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
    draftLabelIds = reordered;
  }

  function saveLabelPreferences() {
    if (labelEditor === "sidebar") {
      sidebarLabelIds = draftLabelIds.slice();
      if (user) {
        try {
          localStorage.setItem(`mailbit:sidebar-labels:${user.id}`, JSON.stringify(sidebarLabelIds));
        } catch {
          toast.error("Could not save label preferences on this device.");
        }
      }
    }
    else {
      if (JSON.stringify(savedLabels) !== JSON.stringify(draftLabelIds)) {
        viewLabelIds = { ...viewLabelIds, [categoryView]: draftLabelIds.slice() };
        if (folder === "inbox") resetMessageQuery();
      }
    }
    if (labelEditor === "view") persistLabelPreferences();
    labelEditor = null;
  }

  let actionPending = $state(false);
  let categoryPending = $state(false);
  let categoryErrors = $state<Record<string, string>>({});
  let categorySnapshot = $state(initialCategorySnapshot());
  let categoryViews = $state<Taxonomy[]>([]);
  let viewsError = $state("");
  let viewToDelete = $state<Taxonomy | null>(null);
  let deletingView = $state(false);
  let deleteViewError = $state("");
  let viewsRequest = 0;
  const selectedView = $derived(categoryViews.find((view) => view.version === categoryView));
  const viewName = (view: Taxonomy) => view.name ?? `AI View ${view.version - 1}`;
  let taxonomyError = $state("");
  let categoryRefreshError = $state("");
  const activeCategories = $derived(categorySnapshot.taxonomy?.categories ?? []);
  let mounted = false;
  let loadedMore = false;
  let refreshPending = false;
  let categoryRefreshController: AbortController | null = null;
  const readTracker = createReadTracker();
  const categoryCorrections = createCategoryCorrections(request);
  const selectedMailboxDetails = $derived(mailboxes.find((mailbox) => mailbox.id === selectedMailbox));
  const canModify = $derived(Boolean(selectedMailboxDetails?.canModify));
  const canSend = $derived(Boolean(selectedMailboxDetails?.canSend));
  let aiFilterMailbox = $state<string | null>(null);

  $effect(() => {
    if (aiFilterMailbox && aiFilterMailbox !== selectedMailbox) aiFilterMailbox = null;
  });

  async function loadCategoryViews() {
    const mailboxId = selectedMailbox;
    if (!mailboxId) return;
    const requestId = ++viewsRequest;
    try {
      const result = await request<{ views: Taxonomy[] }>(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/categorization/views`);
      if (mounted && selectedMailbox === mailboxId && requestId === viewsRequest) {
        categoryViews = result.views;
        viewsError = "";
        if (!shortcut && !showCombinedList) {
          const previous = categoryView;
          restoreCategoryView();
          if (categoryView !== previous) resetMessageQuery();
        }
      }
    } catch {
      if (mounted && selectedMailbox === mailboxId && requestId === viewsRequest) viewsError = "Could not load views.";
    }
  }

  async function deleteView() {
    if (!viewToDelete || deletingView) return;
    const { version } = viewToDelete;
    const mailboxId = selectedMailbox;
    deletingView = true;
    deleteViewError = "";
    try {
      await request(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/categorization/views/${version}`, { method: "DELETE" });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) {
        deleteViewError = error instanceof Error ? error.message : "Could not delete view.";
        return;
      }
    } finally {
      deletingView = false;
    }
    if (!mounted || mailboxId !== selectedMailbox) return;
    categoryViews = categoryViews.filter((view) => view.version !== version);
    if (viewLabelIds[version]) {
      delete viewLabelIds[version];
      persistLabelPreferences();
    }
    if (categoryView === version) selectCategoryView(1);
    viewToDelete = null;
    void loadCategoryViews();
    void tick().then(() => document.getElementById("category-views")?.focus());
  }

  function restoreCategoryView() {
    if (!user || !selectedMailbox || shortcut || showCombinedList || !categoryViews.length) return;
    let saved = NaN;
    try {
      saved = Number(localStorage.getItem(`mailbit:category-view:${user.id}:${selectedMailbox}`));
    } catch { /* Use the default when preferences are unavailable. */ }
    const version = saved === 1 || categoryViews.some((view) => view.version === saved)
      ? saved
      : categoryViews.find((view) => view.name?.trim().toLowerCase() === "action")?.version ?? 1;
    if (version === categoryView) return;
    categoryView = version;
    labelFilter = [];
    categorySnapshot = initialCategorySnapshot();
    taxonomyError = "";
    categoryRefreshError = "";
  }

  function selectCategoryView(version: number) {
    if (user && selectedMailbox && !shortcut && !showCombinedList) {
      try {
        localStorage.setItem(`mailbit:category-view:${user.id}:${selectedMailbox}`, String(version));
      } catch { /* Keep the selection for this visit. */ }
    }
    if (version === categoryView) return;
    categoryView = version;
    labelFilter = [];
    categorySnapshot = initialCategorySnapshot();
    taxonomyError = "";
    categoryRefreshError = "";
    resetMessageQuery();
  }

  function categoriesChanged(mailboxId: string, version: number, confirmed: boolean) {
    if (!mounted || selectedMailbox !== mailboxId) return;
    if (confirmed) selectCategoryView(version + 1);
    void loadCategoryViews();
  }

  function applyCategorySnapshot(taxonomy: Taxonomy | null, revision: number, cancelRefresh = true) {
    const result = acceptCategorySnapshot(categorySnapshot, taxonomy, revision);
    if (result.changed) {
      if (cancelRefresh) categoryRefreshController?.abort();
      messages = clearMessageCategories(messages);
    }
    categorySnapshot = result.state;
    if (result.status === "unavailable") {
      taxonomyError = "Could not load mailbox categories. Refresh to try again.";
    } else if (result.status === "accepted") {
      taxonomyError = "";
    }
    return result;
  }

  function refreshMissingCategories(excludedIds: string[] = []) {
    categoryRefreshController?.abort();
    categoryRefreshController = null;
    if (!mounted || !selectedMailbox || showCombinedList || !categorySnapshot.taxonomy) return;
    const excluded = new Set(excludedIds);
    const ids = messages.filter((message) => message.category == null && !excluded.has(message.id)).map((message) => message.id);
    if (!ids.length) {
      categoryRefreshError = "";
      return;
    }
    const controller = new AbortController();
    categoryRefreshController = controller;
    const mailboxId = selectedMailbox;
    const activeFolder = folder;
    categoryRefreshError = "";
    void refreshCategoryBatches(request, mailboxId, ids, controller.signal,
      () => ({ taxonomy: categorySnapshot.revision, correction: categoryCorrections.snapshot() }),
      (batch, batchIds, token) => {
        if (!mounted || selectedMailbox !== mailboxId || folder !== activeFolder) return "stop";
        const snapshot = applyCategorySnapshot(batch.taxonomy, token.taxonomy, false);
        if (snapshot.status !== "accepted") return "stop";
        const entries = new Map(batch.results.filter((entry) => batchIds.includes(entry.id) && entry.message?.id === entry.id)
          .map((entry) => [entry.id, entry.message!]));
        messages = messages.map((message) => {
          const entry = entries.get(message.id);
          if (!entry) return message;
          const merged = categoryCorrections.merge(mailboxId, { id: message.id, category: entry.category },
            token.correction, categorySnapshot.taxonomy!.version);
          return { ...message, category: merged.category };
        });
        return snapshot.changed ? "restart" : "continue";
      }, categoryView,
    ).then(({ failed, action }) => {
      if (controller.signal.aborted || categoryRefreshController !== controller || !mounted) return;
      categoryRefreshController = null;
      if (action === "restart") refreshMissingCategories();
      else if (failed) categoryRefreshError = "Some message categories could not be refreshed. They will be retried on the next refresh.";
    }).catch(() => {
      if (controller.signal.aborted || categoryRefreshController !== controller || !mounted) return;
      categoryRefreshController = null;
      categoryRefreshError = "Some message categories could not be refreshed. They will be retried on the next refresh.";
    });
  }

  function recordInboxLoad(activeFolder: MailFolderId, started: number, success: boolean) {
    if (!isTauri() || activeFolder !== "inbox") return;
    const elapsedMs = Math.min(0xffffffff, Math.round(performance.now() - started));
    void invoke("record_first_inbox_load", { success, elapsedMs }).catch(() => {});
  }

  function mergeMessageSummary(previous: Message, summary: Message): Message {
    return {
      ...previous,
      ...summary,
      senderEmail: summary.senderEmail ?? previous.senderEmail,
      body: summary.body ?? previous.body,
      html: summary.html ?? previous.html,
      to: summary.to ?? previous.to,
      cc: summary.cc ?? previous.cc,
      replyTo: summary.replyTo ?? previous.replyTo,
      attachments: summary.attachments ?? previous.attachments,
    };
  }

  function releaseFocusedMessage() {
    const readerHadFocus = document.querySelector('article[aria-labelledby="message-subject"]')?.contains(document.activeElement);
    focusedMessage = null;
    readerRequest++;
    bodyLoading = false;
    readerStatus = "";
    readStatus = "";
    if (readerHadFocus) void tick().then(() => {
      if (!focusedMessage && document.activeElement === document.body) document.getElementById("refresh-mailbox")?.focus();
    });
  }

  async function loadCombinedMessages(cursor: string | undefined, manual: boolean) {
    loading = true;
    loadingMore = Boolean(cursor);
    if (cursor) paginationError = "";
    const activeFolder = folder;
    const folderName = mailFolders[activeFolder].label;
    const started = performance.now();
    if (manual) refreshStatus = `Refreshing ${folderName.toLowerCase()}…`;
    if (!cursor && !hasMessagePage) {
      mailboxStatus = "Loading messages…";
      mailboxState = "loading";
    }
    const scope = mailboxScope;
    const revision = messageQueryRevision;
    const readSnapshot = readTracker.snapshot();
    const cursors: Record<string, string> = nextCursor ? JSON.parse(nextCursor) : {};
    function applyPages(pages: { mailboxId: string; page: MessagePage }[]) {
      if (!pages.length) return;
      for (const { mailboxId, page } of pages) observeMessageLabels(mailboxId, page.messages);
      const messageKey = (mailboxId: string, id: string) => JSON.stringify([mailboxId, id]);
      const incoming = new Map(pages.flatMap(({ mailboxId, page }) => page.messages.map((message): [string, Message] => [
        messageKey(mailboxId, message.id),
        {
          ...message,
          mailboxId,
          category: nativeShortcut ? message.category : undefined,
          unread: readTracker.wasReadSince(mailboxId, message.id, readSnapshot) ? false : message.unread,
          receivedAt: new Date(message.receivedAt),
        },
      ])));
      const existing = new Map(messages.map((message) => [messageKey(mailboxOf(message), message.id), message]));
      const merge = (message: Message) => {
        const summary = incoming.get(messageKey(mailboxOf(message), message.id));
        return summary ? mergeMessageSummary(message, summary) : message;
      };
      const added = [...incoming].filter(([key]) => !existing.has(key)).map(([, message]) => message);
      let merged: Message[];
      if (cursor) {
        merged = [...messages.map(merge), ...added];
        loadedMore = true;
      } else if (!loadedMore) {
        const refreshed = new Set(pages.map(({ mailboxId }) => mailboxId));
        merged = [
          ...messages.filter((message) => !refreshed.has(mailboxOf(message))),
          ...[...incoming].map(([key, summary]) => {
            const previous = existing.get(key);
            return previous ? mergeMessageSummary(previous, summary) : summary;
          }),
        ];
      } else {
        merged = [...added, ...messages.map(merge)];
      }
      merged.sort((a, b) => +b.receivedAt - +a.receivedAt);
      const firstIndex = new Map(merged.map(({ id }, index) => [id, index] as const).reverse());
      messages = merged.filter(({ id }, index) => firstIndex.get(id) === index);
      if (!cursor && !loadedMore && focusedMessage && !firstIndex.has(focusedMessage)) releaseFocusedMessage();
      if (cursor || !loadedMore) {
        for (const { mailboxId, page } of pages) {
          const next = cursor && page.nextCursor === cursors[mailboxId] ? null : page.nextCursor;
          if (next) cursors[mailboxId] = next;
          else delete cursors[mailboxId];
        }
        const combinedCursor = Object.keys(cursors).length ? JSON.stringify(cursors) : null;
        if (nextCursor !== combinedCursor) paginationError = "";
        nextCursor = combinedCursor;
      }
      hasMessagePage = true;
      mailboxState = "ready";
      mailboxStatus = messages.length ? "" : mailFolders[activeFolder].emptyStatus;
    }

    try {
      const targets = listMailboxes.filter(({ id }) => !cursor || cursors[id]).map(({ id: mailboxId }) => ({
        mailboxId,
        path: messagePagePath(mailboxId, activeFolder, 1, { category: nativeShortcut, cursor: cursor ? cursors[mailboxId] : undefined }),
      }));
      if (!cursor && !manual && !hasMessagePage) {
        applyPages(targets.flatMap(({ mailboxId, path }) => {
          const cached = peekRequest<MessagePage>(path, 15 * 60_000);
          return cached ? [{ mailboxId, page: cached.value }] : [];
        }));
      }
      const results = await Promise.allSettled(targets.map(async ({ mailboxId, path }) => ({
        mailboxId,
        page: await request<MessagePage>(path, manual ? { cache: "reload" } : undefined),
      })));
      if (!mounted || revision !== messageQueryRevision || mailboxScope !== scope || folder !== activeFolder) return;
      const pages = results.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const failure = results.find((result) => result.status === "rejected");
      const failureDetail = failure?.reason instanceof Error ? failure.reason.message : "Could not load messages.";
      applyPages(pages);
      if (!pages.length && !hasMessagePage) { mailboxStatus = failureDetail; mailboxState = "error"; }
      if (!cursor) recordInboxLoad(activeFolder, started, !failure);
      if (failure) {
        if (cursor) paginationError = `Could not load more messages from every mailbox. ${failureDetail}`;
        else refreshStatus = `Could not refresh ${folderName.toLowerCase()} for every mailbox. ${failureDetail}`;
      } else if (manual) refreshStatus = `${folderName} refreshed.`;
      else if (!cursor) refreshStatus = "";
    } finally {
      if (revision === messageQueryRevision) {
        loadingMore = false;
        loading = false;
        if (mounted && refreshPending && (document.visibilityState === "visible" || (refreshInBackground && folder === "inbox"))) {
          refreshPending = false;
          void loadMessages();
        }
      }
    }
  }

  async function loadMessages(cursor?: string, manual = false) {
    if (!mounted || !selectedMailbox || loading || (cursor && cursor !== nextCursor)) return;
    if (showCombinedList) return loadCombinedMessages(cursor, manual);
    loading = true;
    loadingMore = Boolean(cursor);
    if (cursor) paginationError = "";
    const activeFolder = folder;
    const started = performance.now();
    function reportInboxLoad(success: boolean) {
      if (!cursor) recordInboxLoad(activeFolder, started, success);
    }
    if (manual) refreshStatus = `Refreshing ${mailFolders[activeFolder].label.toLowerCase()}…`;
    if (!cursor && !hasMessagePage) {
      mailboxStatus = "Loading messages…";
      mailboxState = "loading";
    }
    const mailboxId = selectedMailbox;
    const readSnapshot = readTracker.snapshot();
    const correctionRevision = categoryCorrections.snapshot();
    const view = categoryView;
    const revision = messageQueryRevision;
    const path = messagePagePath(mailboxId, activeFolder, view, { labels: queryLabels, category: nativeShortcut, cursor });
    function applyPage(result: MessagePage, taxonomyRevision: number, cached = false) {
      if (cursor && result.nextCursor === cursor) throw new Error("Could not advance to the next page.");
      const snapshot = applyCategorySnapshot(result.taxonomy, taxonomyRevision);
      const snapshotStatus = snapshot.status;
      const loaded = result.messages.map((message) => {
        const summary = {
          ...message,
          mailboxId,
          category: snapshotStatus === "accepted" ? message.category : undefined,
          unread: readTracker.wasReadSince(mailboxId, message.id, readSnapshot) ? false : message.unread,
          receivedAt: new Date(message.receivedAt),
        };
        return snapshotStatus === "accepted"
          ? categoryCorrections.merge(mailboxId, summary, correctionRevision, categorySnapshot.taxonomy!.version)
          : summary;
      });
      observeMessageLabels(mailboxId, loaded);
      const existing = new Map(messages.map((message) => [message.id, message]));
      const incoming = new Map(loaded.map((message) => [message.id, message]));
      function mergeSummary(previous: Message, summary: Message): Message {
        return {
          ...mergeMessageSummary(previous, summary),
          category: snapshotStatus === "stale" ? previous.category : summary.category,
        };
      }
      if (cursor) {
        messages = [
          ...messages.map((message) => incoming.has(message.id) ? mergeSummary(message, incoming.get(message.id)!) : message),
          ...[...incoming.values()].filter((message) => !existing.has(message.id)),
        ];
        loadedMore = true;
      } else if (!loadedMore) {
        messages = [...incoming.values()].map((summary) => {
          const previous = existing.get(summary.id);
          return previous ? mergeSummary(previous, summary) : summary;
        });
        if (focusedMessage && !incoming.has(focusedMessage)) releaseFocusedMessage();
      } else {
        const newMessages = [...incoming.values()].filter((message) => !existing.has(message.id));
        messages = [...newMessages, ...messages.map((message) => {
          const summary = incoming.get(message.id);
          return summary ? mergeSummary(message, summary) : message;
        })];
      }
      if (cursor || !loadedMore) {
        if (nextCursor !== result.nextCursor) paginationError = "";
        nextCursor = result.nextCursor;
      }
      hasMessagePage = true;
      mailboxState = "ready";
      mailboxStatus = messages.length ? "" : queryLabels.length
        ? (nextCursor ? "More messages to check" : "No messages match these labels")
        : mailFolders[activeFolder].emptyStatus;
      if (cached) return;
      if (snapshotStatus === "accepted" && (snapshot.changed || !cursor)) {
        refreshMissingCategories(result.messages.map((message) => message.id));
      } else if (snapshotStatus === "stale" && categorySnapshot.taxonomy) {
        refreshMissingCategories();
      }
    }
    try {
      if (cursor) {
        const cached = peekRequest<MessagePage>(path);
        if (cached) {
          applyPage(cached.value, categorySnapshot.revision);
          return;
        }
      }
      if (!cursor && !manual && !hasMessagePage) {
        const cached = peekRequest<MessagePage>(path, 15 * 60_000);
        if (cached) {
          if (peekRequest<MessagePage>(path)) {
            applyPage(cached.value, categorySnapshot.revision);
            return;
          }
          applyPage(cached.value, categorySnapshot.revision, true);
        }
      }
      const taxonomyRevision = categorySnapshot.revision;
      const result = await request<MessagePage>(path, manual ? { cache: "reload" } : undefined);
      if (!mounted || selectedMailbox !== mailboxId || folder !== activeFolder || view !== categoryView || revision !== messageQueryRevision) return;
      applyPage(result, taxonomyRevision);
      reportInboxLoad(true);
      if (manual) refreshStatus = `${mailFolders[activeFolder].label} refreshed.`;
      else if (!cursor) refreshStatus = "";
    } catch (error) {
      if (!mounted || selectedMailbox !== mailboxId || folder !== activeFolder || view !== categoryView || revision !== messageQueryRevision) return;
      reportInboxLoad(false);
      const message = error instanceof Error ? error.message : "Could not load messages.";
      if (cursor) paginationError = `Could not load more messages. ${message}`;
      else if (!hasMessagePage) { mailboxStatus = message; mailboxState = "error"; }
      if (!cursor && (manual || hasMessagePage)) refreshStatus = `Could not refresh ${mailFolders[activeFolder].label.toLowerCase()}. ${message}`;
    } finally {
      if (revision === messageQueryRevision) {
        loadingMore = false;
        loading = false;
        if (mounted && refreshPending && (document.visibilityState === "visible" || (refreshInBackground && folder === "inbox"))) {
          refreshPending = false;
          void loadMessages();
        }
      }
    }
  }

  onMount(() => {
    mounted = true;
    if (isTauri()) void invoke("record_desktop_active").catch(() => {});
    const sessionToken = getSessionToken();
    function sessionChanged() {
      if (getSessionToken() === sessionToken) return;
      mounted = false;
      user = null;
      messages = [];
      photoEntries = {};
      void goto("/");
    }
    window.addEventListener("mailbit-session-change", sessionChanged);
    function refreshMailbox() {
      if (!selectedMailbox) return;
      if (loading) refreshPending = true;
      else {
        refreshPending = false;
        void loadMessages();
      }
    }
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") refreshMailbox();
    }
    const timer = window.setInterval(() => {
      if (refreshInBackground && folder === "inbox") refreshMailbox();
      else refreshWhenVisible();
    }, 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    function refreshDrafts(event: Event) {
      if (folder === "drafts" && mailboxInScope((event as CustomEvent<string>).detail)) refreshWhenVisible();
    }
    window.addEventListener("mailbit-drafts-changed", refreshDrafts);
    function refreshSent(event: Event) {
      if (folder === "sent" && mailboxInScope((event as CustomEvent<string>).detail)) refreshWhenVisible();
    }
    window.addEventListener("mailbit-message-sent", refreshSent);
    function restoreSend(event: Event) {
      composeDraft = (event as CustomEvent<ComposeDraftState>).detail;
      overlayItem = "Compose";
    }
    window.addEventListener("mailbit-restore-send", restoreSend);

    void (async () => {
      if (!hasSession()) { await goto("/"); return; }
      try {
        const session = await request<{ user: SessionUser } | null>("/api/auth/get-session");
        if (!mounted) return;
        if (!session?.user) { await goto("/"); return; }
        user = session.user;
        const result = await request<{ mailboxes: Mailbox[] }>("/v1/mailboxes");
        if (!mounted) return;
        mailboxes = result.mailboxes;
        if (!result.mailboxes.some((mailbox) => mailbox.connected) || !onboardingComplete(session.user.id)) {
          await goto("/onboarding");
          return;
        }
        const saved = sessionStorage.getItem(`mailbit.selectedMailbox.${session.user.id}`);
        try {
          const stored: unknown = JSON.parse(sessionStorage.getItem(`mailbit.mailboxFilter.${session.user.id}`) ?? "null");
          if (Array.isArray(stored)) {
            const valid = connectedMailboxes.filter(({ id }) => stored.includes(id)).map(({ id }) => id);
            if (valid.length) mailboxFilter = valid;
          } else if (saved && connectedMailboxes.some(({ id }) => id === saved)) mailboxFilter = [saved];
        } catch { /* Use all connected mailboxes. */ }
        showAllMailboxes = !saved || saved === allMailboxOption || !connectedMailboxes.some(({ id }) => id === saved);
        const connected = visibleMailboxes.find(({ id }) => id === saved) ?? visibleMailboxes[0];
        if (connected) {
          selectedMailbox = connected.id;
          try {
            const saved = JSON.parse(localStorage.getItem(`mailbit:sidebar-labels:${user.id}`) ?? "null");
            if (Array.isArray(saved)) sidebarLabelIds = saved.filter((key): key is string => typeof key === "string");
            else {
              const legacy = connectedMailboxes.flatMap(({ id }) => {
                try {
                  const { sidebar } = JSON.parse(localStorage.getItem(`mailbit:labels:${id}`) ?? "{}");
                  return Array.isArray(sidebar) ? [sidebar.filter((label) => typeof label === "string").map((label) => JSON.stringify([id, label]))] : [];
                } catch { return []; }
              });
              if (legacy.length) sidebarLabelIds = [...standardSidebarLabels().map(({ key }) => key), ...legacy.flat()];
            }
          } catch { /* Use all available sidebar labels. */ }
          void loadSidebarLabels();
          loadLabelPreferences(connected.id);
          if (showCombinedList) void loadCategoryViews();
          else await loadCategoryViews();
          await Promise.all([loadMessages(), loadLabels(connected.id)]);
        }
        else mailboxState = mailboxes.length ? "reconnect" : "connect";
      } catch (error) {
        if (!mounted) return;
        if (error instanceof ApiError && error.status === 401) await goto("/");
        else {
          mailboxStatus = user ? "Could not load your mailboxes." : "Could not load your account.";
          mailboxState = "error";
        }
      }
    })();

    return () => {
      mounted = false;
      clearTimeout(markReadTimer);
      window.removeEventListener("mailbit-session-change", sessionChanged);
      categoryRefreshController?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("mailbit-drafts-changed", refreshDrafts);
      window.removeEventListener("mailbit-message-sent", refreshSent);
      window.removeEventListener("mailbit-restore-send", restoreSend);
    };
  });

  async function handleSignOut() {
    try {
      await signOut();
    } catch {
      toast.error("Could not remove your session from your credential store. Try signing out again.");
      return;
    }
    user = null;
    await goto("/");
  }

  const filters = {
    all: { label: "All messages", icon: Inbox },
    unread: { label: "Unread", icon: Mail },
    read: { label: "Read", icon: MailOpen },
  };
  const groupingOptions = {
    status: { label: "Read status", icon: Layers },
    time: { label: "Time", icon: Clock },
    mailbox: { label: "Mailbox", icon: Mails },
    none: { label: "None", icon: List },
  };

  function mailboxGroupLabel(mailbox: Mailbox | undefined) {
    if (!mailbox) return "Unknown mailbox";
    return mailbox.email || (mailbox.provider === "google" ? "Gmail" : "Outlook");
  }
  const sortOptions = $derived({
    newest: { label: "Newest first", icon: ArrowDownWideNarrow },
    oldest: { label: "Oldest first", icon: ArrowUpNarrowWide },
    sender: { label: folder === "drafts" ? "Recipient" : "Sender", icon: UserRound },
    subject: { label: "Subject", icon: Type },
  });
  const rowFields = $derived({
    sender: { label: folder === "drafts" ? "Recipient" : "Sender" },
    attachments: { label: "Attachments", icon: Paperclip },
    time: { label: "Received time", icon: Clock },
  } satisfies Record<string, { label: string; icon?: typeof Paperclip }>);

  const inboxViewStorageKey = "mailbit.ui.inboxFilters";
  const defaultInboxView = {
    mailFilter: "all",
    labelFilter: [] as string[],
    attachmentsOnly: false,
    grouping: "status",
    categorySubgroups: false,
  };

  function loadInboxView() {
    if (!browser) return defaultInboxView;
    try {
      const raw = localStorage.getItem(inboxViewStorageKey);
      const saved = raw === null ? null : JSON.parse(raw);
      if (!saved || typeof saved !== "object") return defaultInboxView;
      return {
        mailFilter: typeof saved.mailFilter === "string" && Object.hasOwn(filters, saved.mailFilter)
          ? saved.mailFilter : defaultInboxView.mailFilter,
        labelFilter: defaultInboxView.labelFilter,
        attachmentsOnly: typeof saved.attachmentsOnly === "boolean" ? saved.attachmentsOnly : defaultInboxView.attachmentsOnly,
        grouping: typeof saved.grouping === "string" && Object.hasOwn(groupingOptions, saved.grouping)
          ? saved.grouping : defaultInboxView.grouping,
        categorySubgroups: saved.categorySubgroups === true,
      };
    } catch {
      return defaultInboxView;
    }
  }

  const inboxView = loadInboxView();
  let mailFilter = $state(inboxView.mailFilter);
  let labelFilter = $state<string[]>(inboxView.labelFilter);
  let attachmentsOnly = $state(inboxView.attachmentsOnly);
  let grouping = $state(inboxView.grouping);
  let categorySubgroups = $state(inboxView.categorySubgroups);
  const showCategorySubgroups = $derived(folder === "inbox" && categorySubgroups && !showCombinedList);
  const collapsedGroups = new SvelteSet<string>();

  function groupKey(parent: string, category?: string) {
    return JSON.stringify([grouping, parent, category]);
  }

  function setGroupOpen(key: string, open: boolean) {
    if (open) collapsedGroups.delete(key);
    else collapsedGroups.add(key);
  }

  $effect(() => {
    const saved = JSON.stringify({ mailFilter, labelFilter, attachmentsOnly, grouping, categorySubgroups });
    try {
      localStorage.setItem(inboxViewStorageKey, saved);
    } catch {
      // Keep the current settings usable when storage is unavailable.
    }
  });

  let sortOrder = $state("newest");
  let visibleFields = $state(Object.keys(rowFields));
  const hasFilters = $derived(mailFilter !== "all" || labelFilter.length > 0 || attachmentsOnly);

  let mailSearch = $state("");
  const searchingMail = $derived(Boolean(mailSearch.trim()));
  const entries: MessageEntry[] = $derived(messages.map((message, index) => ({ message, index })));
  const visibleEntries = $derived.by(() => {
    const result = entries.filter(({ message }) =>
      (mailFilter === "all" || message.unread === (mailFilter === "unread")) &&
      (shortcut || labelFilter.length === 0 || labelFilter.includes(message.category ?? "uncategorized")) &&
      (!attachmentsOnly || hasAttachments(message))
    );
    if (sortOrder === "oldest" || sortOrder === "newest") {
      const direction = sortOrder === "oldest" ? 1 : -1;
      result.sort((a, b) => direction * (+a.message.receivedAt - +b.message.receivedAt));
    }
    if (sortOrder === "sender") {
      result.sort((a, b) =>
        listCorrespondent(a.message, folder).label.localeCompare(listCorrespondent(b.message, folder).label),
      );
    }
    if (sortOrder === "subject") {
      result.sort((a, b) => a.message.subject.localeCompare(b.message.subject));
    }
    return result;
  });

  let groupingClock = $state(Date.now());
  onMount(() => {
    const refresh = () => { groupingClock = Date.now(); };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  });

  const visibleGroups = $derived.by(() => {
    if (grouping === "none") {
      return visibleEntries.length > 0 ? [{ name: "All", entries: visibleEntries }] : [];
    }
    if (grouping === "mailbox") {
      const ordered = visibleMailboxes.length
        ? visibleMailboxes
        : mailboxes.filter((mailbox) => mailbox.id === selectedMailbox);
      const seen = new Set(ordered.map((mailbox) => mailbox.id));
      const extras = [...new Set(visibleEntries.map(({ message }) => mailboxOf(message)))]
        .filter((id): id is string => Boolean(id) && !seen.has(id))
        .map((id) => mailboxes.find((mailbox) => mailbox.id === id) ?? {
          id,
          provider: "google" as const,
          connected: false,
        });
      const buckets = [...ordered, ...extras];
      const labelCounts: Record<string, number> = {};
      for (const mailbox of buckets) {
        const label = mailboxGroupLabel(mailbox);
        labelCounts[label] = (labelCounts[label] ?? 0) + 1;
      }
      return buckets.map((mailbox) => {
        const base = mailboxGroupLabel(mailbox);
        const providerLabel = mailbox.provider === "google" ? "Gmail" : "Outlook";
        const name = (labelCounts[base] ?? 0) > 1
          ? base === providerLabel
            ? `${base} · ${mailbox.id.slice(0, 8)}`
            : `${base} (${providerLabel})`
          : base;
        return {
          name,
          entries: visibleEntries.filter(({ message }) => mailboxOf(message) === mailbox.id),
        };
      }).filter((group) => group.entries.length > 0);
    }
    const labels = grouping === "time"
      ? (sortOrder === "oldest" ? [...timeGroups].reverse() : timeGroups)
      : grouping === "label"
        ? [...Object.keys(sampleLabels), ...(showCategorySubgroups ? ["Unlabeled"] : [])]
        : ["Unread", "Read"];
    const groupByTime = grouping === "time"
      ? createTimeGrouper(new Date(groupingClock), timeZonePreference.timeZone)
      : null;
    const messageTimeGroups = groupByTime
      ? new Map(visibleEntries.map(({ message }) => [message, groupByTime(message.receivedAt)]))
      : null;
    return labels.map((name) => ({
      name,
      entries: visibleEntries.filter(({ message }) => {
        if (messageTimeGroups) return messageTimeGroups.get(message) === name;
        if (grouping === "label") return (message.label ?? "Unlabeled") === name;
        return message.unread === (name === "Unread");
      }),
    })).filter((group) => group.entries.length > 0);
  });

  const categoryGroups = $derived(showCategorySubgroups
    ? visibleGroups
      .map((group) => ({
        ...group,
        key: groupKey(group.name),
        categories: groupEntriesByCategory(group.entries, activeCategories).map((category) => ({
          ...category,
          key: groupKey(group.name, activeCategories.some((item) => item.id === category.entries[0]?.message.category && item.id !== "uncategorized")
            ? category.entries[0].message.category : "uncategorized"),
        })),
      }))
    : []);
  const isMailGroupOpen = (key: string) => !collapsedGroups.has(key);
  const navigationEntries = $derived(showCategorySubgroups
    ? categoryGroups.flatMap((group) => !isMailGroupOpen(group.key) ? [] :
      group.categories.flatMap((category) => !isMailGroupOpen(category.key) ? [] : category.entries))
    : visibleGroups.flatMap((group) => !isMailGroupOpen(groupKey(group.name)) ? [] : group.entries));

  function clearFilters() {
    mailFilter = "all";
    labelFilter = [];
    attachmentsOnly = false;
  }
  const unreadCount = $derived(messages.filter((message) => message.unread).length);
  $effect(() => {
    if (refreshInBackground && folder === "inbox") setInboxBadge(unreadCount);
  });
  const checkedMessages = new SvelteSet<string>();
  const checkedRows = $derived(messages.filter((message) => checkedMessages.has(message.id)));
  let selectionAnchor: string | undefined;
  function setChecked(id: string, checked: boolean, extend = false) {
    const anchor = extend ? navigationEntries.findIndex(({ message }) => message.id === selectionAnchor) : -1;
    const target = extend ? navigationEntries.findIndex(({ message }) => message.id === id) : -1;
    let ids = [id];
    if (anchor >= 0 && target >= 0) {
      ids = navigationEntries.slice(Math.min(anchor, target), Math.max(anchor, target) + 1).map(({ message }) => message.id);
    } else {
      selectionAnchor = id;
    }
    setGroupChecked(ids, checked);
  }

  function setGroupChecked(ids: string[], checked: boolean) {
    for (const messageId of ids) {
      if (checked) checkedMessages.add(messageId);
      else checkedMessages.delete(messageId);
    }
  }

  let searchOpen = $state(false);
  let mailboxSearchResults = $state.raw<ApiMessage[]>([]);
  const searchEntries: MessageEntry[] = $derived(mailboxSearchResults.map((message, index) => ({
    message: { ...message, receivedAt: new Date(message.receivedAt) },
    index,
  })));
  const listEntries = $derived(searchingMail ? searchEntries : visibleEntries);
  const searchGroup = "mailbox-search-results";
  let mailboxSearchPending = $state(false);
  let mailboxSearchError = $state("");

  function mergeMailboxSearch(query: string, keyword: ApiMessage[], semantic: ApiMessage[]) {
    if (!semantic.length) return keyword;
    const matches = new Map<string, { message: ApiMessage; score: number }>();
    const phrase = query.toLowerCase();
    keyword.forEach((message, index) => {
      const exact = message.subject.toLowerCase().includes(phrase) || message.sender.toLowerCase().includes(phrase);
      matches.set(message.id, { message, score: (exact ? 2 : 1) / (61 + index) });
    });
    semantic.forEach((message, index) => {
      const previous = matches.get(message.id);
      matches.set(message.id, { message: previous?.message ?? message, score: (previous?.score ?? 0) + 1 / (61 + index) });
    });
    return [...matches.values()].sort((a, b) => b.score - a.score).slice(0, 20).map(({ message }) => message);
  }

  $effect(() => {
    const query = mailSearch.trim();
    const mailbox = selectedMailbox;
    mailboxSearchResults = [];
    mailboxSearchError = "";
    mailboxSearchPending = Boolean(mailbox) && query.length >= 2;
    if (!mailbox || query.length < 2) return;

    const controller = new AbortController();
    let keyword: ApiMessage[] = [];
    let semantic: ApiMessage[] = [];
    let keywordPending = true;
    let semanticPending = true;
    let keywordError = "";

    function publish() {
      if (controller.signal.aborted) return;
      mailboxSearchResults = mergeMailboxSearch(query, keyword, semantic);
      mailboxSearchPending = !mailboxSearchResults.length && (keywordPending || semanticPending);
      mailboxSearchError = mailboxSearchResults.length ? "" : keywordError;
    }

    async function search(mode: "keyword" | "semantic") {
      const params = new URLSearchParams({ q: query, mode });
      try {
        const result = await request<{ messages: ApiMessage[] }>(
          `/v1/mailboxes/${encodeURIComponent(mailbox!)}/messages/search?${params}`, { signal: controller.signal });
        if (mode === "keyword") keyword = result.messages;
        else semantic = result.messages;
      } catch (error) {
        if (mode === "keyword") keywordError = error instanceof Error ? error.message : "Could not search this mailbox.";
      } finally {
        if (mode === "keyword") keywordPending = false;
        else semanticPending = false;
        publish();
      }
    }

    const keywordTimer = setTimeout(() => void search("keyword"), 300);
    const semanticTimer = setTimeout(() => void search("semantic"), 750);
    return () => {
      clearTimeout(keywordTimer);
      clearTimeout(semanticTimer);
      controller.abort();
    };
  });

  let focusedMessage = $state<string | null>(null);
  let readerRequest = 0;
  let markReadTimer: ReturnType<typeof setTimeout> | undefined;
  const activeMessage = $derived(messages.find((message) => message.id === focusedMessage));
  const categoryError = $derived(focusedMessage ? categoryErrors[JSON.stringify([selectedMailbox, focusedMessage, categoryView])] ?? "" : "");
  const mailboxDetails = (message: Message) => mailboxes.find(({ id }) => id === mailboxOf(message));
  let photoEntries = $state<Record<string, { photo: string | null; expires: number }>>({});
  let photoRetry = $state(0);
  let senderPhotoMailbox = $state("");
  const photoKey = (message: Message) => senderPhotoKeys(mailboxOf(message), message.id, message.senderEmail).key;
  const senderPhotos = $derived(Object.fromEntries(listEntries.map(({ message }) =>
    [message.id, photoEntries[photoKey(message)]?.photo ?? null])));
  function supportsSenderPhoto(message: Message) {
    const provider = mailboxDetails(message)?.provider;
    return provider === "microsoft" || provider === "google";
  }
  const activeSenderPhoto = $derived(
    activeMessage && supportsSenderPhoto(activeMessage) ? photoEntries[photoKey(activeMessage)]?.photo ?? null : null
  );
  const activePosition = $derived(navigationEntries.findIndex(({ message }) => message.id === focusedMessage));
  let mailViewerRef: { focusSubject: () => void } | undefined = $state();

  $effect(() => {
    const scope = mailboxScope;
    if (senderPhotoMailbox === scope) return;
    senderPhotoMailbox = scope;
    photoEntries = {};
  });

  $effect(() => {
    const now = photoRetry || Date.now();
    const next = Object.values(photoEntries).reduce((earliest, { expires }) =>
      expires > now ? Math.min(earliest, expires) : earliest, Infinity);
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => photoRetry = Date.now(), Math.max(0, next - Date.now()));
    return () => clearTimeout(timer);
  });

  $effect(() => {
    const scope = mailboxScope;
    if (!scope || uiSettings.mailListAvatars === "never") return;
    const now = Math.max(photoRetry, Date.now());

    const messagesById = new Map(listEntries.map(({ message }) => [message.id, message]));
    const readerMessage = activeMessage;
    const controller = new AbortController();
    let active = true;
    let running = 0;
    const queued = new Map<string, Message>();
    const requested = new Set<string>();

    async function loadOne(message: Message) {
      const { id, senderEmail } = message;
      const key = photoKey(message);
      if (!supportsSenderPhoto(message) || (untrack(() => photoEntries[key]?.expires) ?? 0) > now) return;
      const mailboxId = mailboxOf(message);
      const remember = (photo: string | null, expires: number) => {
        if (active && mounted && mailboxScope === scope) photoEntries[key] = { photo, expires };
      };
      try {
        const cached = peekSenderPhoto(mailboxId, id, senderEmail);
        const { photo } = cached?.value ?? await requestSenderPhoto(mailboxId, id, senderEmail, controller.signal);
        remember(photo, (cached?.savedAt ?? Date.now()) + (photo ? senderPhotoMaxAge : 30_000));
      } catch {
        remember(untrack(() => photoEntries[key]?.photo) ?? null, Date.now() + 30_000);
      }
    }

    function run() {
      while (active && running < 4) {
        const message = queued.values().next().value;
        if (!message) return;
        queued.delete(message.id);
        requested.add(message.id);
        running++;
        void loadOne(message).finally(() => {
          running--;
          run();
        });
      }
    }

    const list = document.querySelector<HTMLElement>("[data-mail-list]");
    const observer = list && new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const id = (target as HTMLElement).dataset.messageId;
        if (!id || requested.has(id) || id === readerMessage?.id) continue;
        const message = messagesById.get(id);
        if (isIntersecting && message) queued.set(id, message);
        else queued.delete(id);
      }
      run();
    }, { root: list, rootMargin: "200px 0px" });
    if (list && observer) {
      for (const row of list.querySelectorAll("[data-message-id]")) observer.observe(row);
    }
    if (readerMessage) queued.set(readerMessage.id, readerMessage);
    untrack(run);
    return () => {
      active = false;
      observer?.disconnect();
      controller.abort();
    };
  });

  const wideViewport = new MediaQuery("(min-width: 64rem)");
  const splitView = $derived(uiSettings.mailListView === "split" && wideViewport.current);

  async function closeMessage() {
    const messageId = focusedMessage;
    focusedMessage = null;
    readerRequest++;
    bodyLoading = false;
    readerStatus = "";
    readStatus = "";
    await tick();
    const index = messages.findIndex((message) => message.id === messageId);
    focusMailbox(document.getElementById(`open-message-${index}`)
      ?? document.querySelector<HTMLElement>('[data-message-row][tabindex="0"]')
      ?? document.querySelector<HTMLElement>('[data-mail-list]'));
  }

  function observeMessageLabels(mailboxId: string, page: { labelIds?: string[] }[]) {
    if (mailboxes.find(({ id }) => id === mailboxId)?.provider !== "microsoft") return;
    const previous = observedLabelsByMailbox[mailboxId] ?? [];
    const known = new Set(previous.map(({ id }) => id));
    const discovered = [...new Set(page.flatMap((message) => message.labelIds ?? []))].filter((id) => !known.has(id));
    if (discovered.length) observedLabelsByMailbox = {
      ...observedLabelsByMailbox,
      [mailboxId]: [...previous, ...discovered.map((id) => ({ id, name: id }))],
    };
  }

  async function loadSidebarLabels(reload = false) {
    const revision = ++sidebarRequest;
    sidebarLoading = true;
    sidebarError = "";
    const targets = connectedMailboxes.map(({ id }) => id);
    const results = await Promise.allSettled(targets.map(async (id) => {
      const result = await request<{ labels: MailLabel[] }>(
        `/v1/mailboxes/${encodeURIComponent(id)}/labels`, reload ? { cache: "reload" } : undefined,
      );
      return { id, labels: result.labels };
    }));
    if (!mounted || sidebarRequest !== revision) return;
    const previousKeys = sidebarOptions.map(({ key }) => key);
    const selectNew = labelEditor === "sidebar" && sidebarLabelIds === null &&
      draftLabelIds.length === previousKeys.length && previousKeys.every((key) => draftLabelIds.includes(key));
    for (const result of results) {
      if (result.status === "rejected") {
        sidebarError = "Could not load labels from every mailbox.";
        continue;
      }
      const { id, labels: found } = result.value;
      labelsByMailbox = { ...labelsByMailbox, [id]: found };
      if (id === selectedMailbox) labels = found;
    }
    if (selectNew && labelEditor === "sidebar") draftLabelIds = sidebarOptions.map(({ key }) => key);
    sidebarLoading = false;
  }

  async function loadLabels(mailboxId = selectedMailbox, reload = false) {
    if (!mailboxId) return;
    const revision = ++labelRequest;
    labelsLoading = true;
    labelsError = "";
    const current = () => mounted && selectedMailbox === mailboxId && labelRequest === revision;
    try {
      const result = await request<{ labels: MailLabel[] }>(
        `/v1/mailboxes/${encodeURIComponent(mailboxId)}/labels`, reload ? { cache: "reload" } : undefined,
      );
      if (!current()) return;
      const selectDefaults = labelEditor === "sidebar" && sidebarLabelIds === null &&
        availableLabels.length === 0 && draftLabelIds.length === 0;
      labels = result.labels;
      labelsByMailbox = { ...labelsByMailbox, [mailboxId]: result.labels };
      if (selectDefaults) draftLabelIds = availableLabels.map(({ id }) => id);
    } catch (error) {
      if (current()) labelsError = error instanceof Error ? error.message : "Could not load labels.";
    } finally {
      if (current()) labelsLoading = false;
    }
  }

  function updateMessage(id: string, patch: Partial<Message>) {
    const index = messages.findIndex((message) => message.id === id);
    if (index === -1) return;
    messages[index] = { ...messages[index], ...patch };
  }

  function removeMessage(id: string) {
    const position = navigationEntries.findIndex(({ message }) => message.id === id);
    const fallback = navigationEntries[position + 1] ?? navigationEntries[position - 1];
    messages = messages.filter((message) => message.id !== id);
    checkedMessages.delete(id);
    if (focusedMessage !== id) return;
    focusedMessage = null;
    readerRequest++;
    bodyLoading = false;
    readerStatus = "";
    readStatus = "";
    if (fallback && fallback.message.id !== id) focusedMessage = fallback.message.id;
  }

  async function setMessageCategory(category: MessageCategory, targets = focusedMessage ? [focusedMessage] : []) {
    const mailboxId = selectedMailbox;
    const version = categorySnapshot.taxonomy?.version;
    if (!mailboxId || !targets.length || categoryPending || version === undefined || taxonomyError) return;
    categoryPending = true;
    let failures = 0;
    try {
      for (const messageId of targets) {
        if (!mounted || selectedMailbox !== mailboxId || categoryView !== version) break;
        const key = JSON.stringify([mailboxId, messageId, version]);
        delete categoryErrors[key];
        try {
          const savedCategory = await categoryCorrections.save(mailboxId, messageId, category, version);
          if (isTauri()) void invoke("record_mail_feature", { feature: "category_correction" }).catch(() => {});
          if (mounted && selectedMailbox === mailboxId && categorySnapshot.taxonomy?.version === version) updateMessage(messageId, { category: savedCategory });
        } catch (error) {
          if (mounted && selectedMailbox === mailboxId && categoryView === version && error instanceof ApiError && error.status === 409) {
            if (version >= categorySnapshot.minimumVersion) {
              categoryRefreshController?.abort();
              categorySnapshot = rejectStaleTaxonomy(categorySnapshot, version);
              messages = clearMessageCategories(messages);
              taxonomyError = "Categories changed. Refreshing mailbox categories.";
            }
            categoryErrors[key] = "Categories changed. Refreshing; choose a category again.";
            if (targets.length > 1) toast.error(categoryErrors[key]);
            if (loading) refreshPending = true;
            else void loadMessages(undefined, true);
            break;
          } else if (mounted) {
            failures++;
            categoryErrors[key] = error instanceof Error ? error.message : "Could not update category.";
            if (targets.length === 1 && focusedMessage !== messageId) toast.error(categoryErrors[key]);
          }
        }
      }
    } finally {
      if (mounted && targets.length > 1 && failures) toast.error(`Could not change the category for ${failures} of ${targets.length} messages.`);
      categoryPending = false;
    }
  }

  async function runMessageAction(action: MessageAction, options: { until?: string; labelId?: string } = {}, targets = focusedMessage ? [focusedMessage] : [], fromList = false) {
    const scope = mailboxScope;
    if (!targets.length || !selectedMailbox || actionPending) return;
    const items = targets.map((messageId) => {
      const message = messages.find(({ id }) => id === messageId);
      return { messageId, mailboxId: message ? mailboxOf(message) : selectedMailbox };
    });
    if (!items.every(({ mailboxId }) => mailboxes.find(({ id }) => id === mailboxId)?.canModify)) {
      readerStatus = "Reconnect this mailbox in Account settings to grant write access.";
      return;
    }
    actionPending = true;
    readerStatus = "";
    let failures = 0;
    try {
      for (const { messageId, mailboxId } of items) {
        if (!mounted || mailboxScope !== scope) break;
        try {
          await request(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}`, {
            method: "PATCH",
            body: JSON.stringify({ action, ...options }),
          });
          if (!mounted || mailboxScope !== scope) return;
          switch (action) {
            case "read":
            case "unread":
              updateMessage(messageId, { unread: action === "unread" });
              break;
            case "archive":
            case "trash":
            case "snooze":
              removeMessage(messageId);
              break;
            case "star":
              updateMessage(messageId, { starred: true });
              break;
            case "unstar":
              updateMessage(messageId, { starred: false });
              if (folder === "starred") removeMessage(messageId);
              break;
            case "add-label":
              if (options.labelId) {
                const current = messages.find((message) => message.id === messageId)?.labelIds ?? [];
                updateMessage(messageId, { labelIds: [...new Set([...current, options.labelId])] });
              }
              break;
            case "remove-label":
              if (options.labelId) {
                const current = messages.find((message) => message.id === messageId)?.labelIds ?? [];
                const remaining = current.filter((label) => label !== options.labelId);
                if (queryLabels.length && !remaining.some((id) => queryLabels.includes(id))) removeMessage(messageId);
                else updateMessage(messageId, { labelIds: remaining });
              }
              break;
            default: {
              const _exhaustive: never = action;
              void _exhaustive;
              break;
            }
          }
        } catch (error) {
          if (mounted && mailboxScope === scope) {
            const detail = error instanceof Error ? error.message : "Could not update message.";
            failures++;
            if (fromList && targets.length === 1) toast.error(detail);
            else if (focusedMessage === messageId) readerStatus = detail;
          }
        }
      }
    } finally {
      if (mounted && targets.length > 1 && failures) toast.error(`Could not update ${failures} of ${targets.length} messages.`);
      actionPending = false;
    }
  }

  let searchOrigin: HTMLElement | null = null;
  let searchSelection: (() => void) | undefined;

  const searchStatus = $derived(
    !selectedMailbox ? "Select a mailbox to search."
      : mailSearch.trim().length < 2 ? ""
      : mailboxSearchPending ? "Searching mailbox…"
      : mailboxSearchError || (mailboxSearchResults.length ? "" : "No matching emails."),
  );

  const searchSuggestions = $derived.by(() => {
    if (!selectedMailbox || mailSearch.trim().length >= 2) return [] as Message[];
    const priorityIds = activeCategories
      .filter(({ id }) => id !== "uncategorized" && id !== "done")
      .slice(0, Math.max(1, Math.ceil(activeCategories.length / 2)))
      .map(({ id }) => id);
    const priority = new Set(priorityIds);
    const candidates = priority.size
      ? messages.filter((message) => priority.has(message.category ?? ""))
      : messages;
    return [...candidates]
      .sort((a, b) => +b.receivedAt - +a.receivedAt)
      .slice(0, 8);
  });

  function openSearchResult(message: Pick<Message, "id">) {
    const mailbox = selectedMailbox;
    if (!mailbox) return;
    if (isTauri()) void invoke("record_mail_feature", { feature: "search" }).catch(() => {});
    const open = () => {
      const index = folder === "drafts" ? -1 : messages.findIndex((item) => item.id === message.id && mailboxOf(item) === mailbox);
      if (index !== -1) void revealMessage(index);
      else void openReaderWindow(mailbox, message.id, "all", categoryView)
        .catch((error) => toast.error(error instanceof Error ? error.message : "Could not open the message."));
    };
    if (searchOpen) closeSearchWith(open);
    else open();
  }

  function openSearch() {
    if (searchOpen) return;
    searchOrigin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (searchOrigin === document.body) searchOrigin = null;
    searchOpen = true;
  }

  function closeSearchWith(selection: () => void) {
    searchSelection = selection;
    searchOpen = false;
  }

  function restoreSearchFocus(event: Event) {
    event.preventDefault();
    const selection = searchSelection;
    searchSelection = undefined;
    const origin = searchOrigin;
    searchOrigin = null;
    focusMailbox(origin);
    selection?.();
  }

  function focusMailbox(origin?: HTMLElement | null) {
    if (origin?.isConnected && !origin.closest("[inert]")) origin.focus();
    if (!origin || document.activeElement !== origin) document.getElementById("mailbox-main")?.focus();
  }

  function handleMailboxShortcut(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey) return;
    if (event.key === "Escape" && !event.metaKey && !event.ctrlKey &&
      event.target instanceof Element && event.target.closest('article[aria-labelledby="message-subject"]') &&
      !event.target.closest('[role="dialog"], [role="menu"], [role="listbox"], [role="combobox"]')) {
      event.preventDefault();
      void closeMessage();
      return;
    }
    if (event.metaKey === event.ctrlKey) return;
    const key = event.key.toLowerCase();
    if (key === "k" && searchOpen) {
      event.preventDefault();
      searchOpen = false;
      return;
    }
    if (event.composedPath().some((node) => node instanceof Element &&
      node.matches('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"]'))) return;
    if (key === "k") {
      event.preventDefault();
      openSearch();
    } else if (key === "n" && isMailView && selectedMailbox && composeSenders.length > 0) {
      event.preventDefault();
      openCompose();
    }
  }

  async function markMessageRead(mailboxId: string, messageId: string) {
    if (!mailboxes.find((mailbox) => mailbox.id === mailboxId)?.canModify) {
      if (mounted && selectedMailbox === mailboxId && focusedMessage === messageId) {
        readStatus = "Could not mark this message as read. Reconnect the mailbox in Account settings.";
      }
      return;
    }
    try {
      await readTracker.markRead(mailboxId, messageId, () =>
        request(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}`, {
          method: "PATCH",
          body: JSON.stringify({ action: "read" }),
        })
      );
      if (!mounted) return;
      const current = messages.find(({ id }) => id === messageId);
      if (current && mailboxOf(current) === mailboxId) updateMessage(messageId, { unread: false });
      if (selectedMailbox === mailboxId && focusedMessage === messageId) readStatus = "";
    } catch (error) {
      if (mounted && selectedMailbox === mailboxId && focusedMessage === messageId) {
        const detail = error instanceof ApiError && error.status === 403
          ? " Reconnect the mailbox in Account settings to grant write access."
          : error instanceof Error ? ` ${error.message}` : "";
        readStatus = `Could not mark this message as read.${detail}`;
      }
    }
  }

  async function revealMessage(index: number, { keepListFocus = false } = {}) {
    clearTimeout(markReadTimer);
    searchOpen = false;
    overlayItem = null;
    const selected = messages[index];
    if (!selected) return;
    const combined = showCombinedList;
    const mailboxId = combined ? mailboxOf(selected) : selectedMailbox;
    if (mailboxId !== selectedMailbox) activateMailbox(mailboxId);
    focusedMessage = selected.id;
    const requestId = ++readerRequest;
    if (folder === "drafts") return;
    void tick().then(() => {
      if (!mounted || requestId !== readerRequest || focusedMessage !== selected.id) return;
      if (!keepListFocus) mailViewerRef?.focusSubject();
      document.getElementById(`message-${index}`)?.scrollIntoView({ block: "nearest" });
    });
    if (mailboxId) {
      const correctionRevision = categoryCorrections.snapshot();
      const taxonomyRevision = categorySnapshot.revision;
      const view = categoryView;
      const path = `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(selected.id)}?view=${view}`;
      const cached = peekRequest<{ message: ApiMessage; taxonomy: Taxonomy | null }>(path);
      bodyLoading = !cached && selected.body == null && selected.html == null;
      readerStatus = "";
      readStatus = "";
      try {
        const result = cached ? cached.value : await request<{ message: ApiMessage; taxonomy: Taxonomy | null }>(path);
        const currentIndex = messages.findIndex((message) => message.id === selected.id && mailboxOf(message) === mailboxId);
        if (mounted && currentIndex !== -1) {
          const snapshotStatus = !combined && selectedMailbox === mailboxId && view === categoryView
            ? applyCategorySnapshot(result.taxonomy, taxonomyRevision).status
            : "stale";
          const current = messages[currentIndex];
          const category = snapshotStatus === "accepted"
            ? categoryCorrections.merge(mailboxId, { id: selected.id, category: result.message.category },
              correctionRevision, categorySnapshot.taxonomy!.version).category
            : snapshotStatus === "stale" ? current.category : undefined;
          messages[currentIndex] = {
            ...current,
            category,
            senderEmail: result.message.senderEmail ?? current.senderEmail,
            body: result.message.body ?? current.body,
            html: result.message.html ?? current.html,
            to: result.message.to ?? current.to,
            cc: result.message.cc ?? current.cc,
            replyTo: result.message.replyTo ?? current.replyTo,
            attachments: result.message.attachments ?? current.attachments,
          };
          if (snapshotStatus === "accepted" && taxonomyRevision !== categorySnapshot.revision) refreshMissingCategories([selected.id]);
          else if (snapshotStatus === "stale" && categorySnapshot.taxonomy) refreshMissingCategories();
        }
        if (mounted && requestId === readerRequest && focusedMessage === selected.id && selectedMailbox === mailboxId) {
          bodyLoading = false;
        }
        if (mounted && requestId === readerRequest && focusedMessage === selected.id && selectedMailbox === mailboxId && readingSettings.markRead !== "manual") {
          const mode = readingSettings.markRead;
          const markIfStillOpen = () => {
            if (mounted && requestId === readerRequest && focusedMessage === selected.id && selectedMailbox === mailboxId && readingSettings.markRead === mode && messages.find((message) => message.id === selected.id)?.unread) {
              void markMessageRead(mailboxId, selected.id);
            }
          };
          if (mode === "opening") markIfStillOpen();
          else markReadTimer = setTimeout(markIfStillOpen, mode === "after5" ? 5_000 : 10_000);
        }
      } catch (error) {
        if (mounted && requestId === readerRequest && focusedMessage === selected.id && selectedMailbox === mailboxId) {
          bodyLoading = false;
          readerStatus = error instanceof Error ? error.message : "Could not load message.";
        }
      }
    }
  }

  const actions = $derived([
    { label: "Compose", icon: SquarePen },
    { label: "Search", icon: Search },
    ...(aiSettings.agent.checked ? [{ label: "Agent", icon: Navigation }] : []),
  ]);
  const primaryFolders = [{ label: "Starred", icon: Star }, { label: "Archive", icon: Archive }];
  const secondaryFolders = [
    { label: "Sent", icon: Send },
    { label: "Drafts", icon: FileText },
    { label: "All emails", icon: Mail },
    { label: "Spam", icon: CircleAlert },
    { label: "Trash", icon: Trash2 },
  ];
  let foldersOpen = $state(true);
  let overlayItem = $state<string | null>(null);
  type ComposeDraftState = { key: string; to: string; cc?: string; bcc?: string; subject: string; body: string; html?: string; draftId?: string; mailboxId?: string; forwardMessageId?: string };
  const composeSenders = $derived(mailboxes.flatMap((mailbox) =>
    mailbox.connected && mailbox.canSend && mailbox.email ? [{ id: mailbox.id, email: mailbox.email }] : [],
  ));
  const composeCorrespondents = $derived(buildCorrespondentIndex(
    messages,
    composeSenders.map((sender) => sender.email),
  ));
  let composeDraft = $state<ComposeDraftState>({
    key: "compose", to: "", subject: "", body: "",
  });
  const selectedItem = $derived(overlayItem ?? folderLabel);
  const isMailView = $derived(overlayItem === null);

  $effect(() => {
    if (overlayItem === "Agent" && !aiSettings.agent.checked) {
      overlayItem = null;
    }
  });

  async function restoreQueuedDraft(path: string, draft: ComposeDraftState) {
    if (window.location.pathname !== path) await goto(path);
    await tick();
    window.dispatchEvent(new CustomEvent<ComposeDraftState>("mailbit-restore-send", { detail: draft }));
  }

  function openSentAfterSend() {
    overlayItem = null;
    focusedMessage = null;
    if (routeFolder !== "sent") void goto(mailFolders.sent.path);
    else if (shortcut) selectLabelShortcut(null);
  }

  function openMailboxItem(label: string) {
    if (label === "Search") {
      openSearch();
      return;
    }
    const path = mailFolderRoutes[label];
    if (path) {
      overlayItem = null;
      if (path !== mailFolders[routeFolder].path) void goto(path);
      else if (shortcut) selectLabelShortcut(null);
      return;
    }
    if (label === "Compose") {
      openCompose();
      return;
    }
    if (label === "Agent" && !aiSettings.agent.checked) return;
    overlayItem = label;
  }

  let composeOrigin: HTMLElement | null = null;

  async function closeCompose() {
    overlayItem = null;
    await tick();
    if (activeMessage && mailViewerRef) mailViewerRef.focusSubject();
    else focusMailbox(composeOrigin);
    composeOrigin = null;
  }

  function openCompose(draft?: { to?: string; subject?: string; body?: string; forwardMessageId?: string; mailboxId?: string }) {
    if (overlayItem === "Compose") return;
    composeOrigin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (composeOrigin === document.body) composeOrigin = null;
    const sender = composeSenders.find(({ id }) => id === (draft?.mailboxId ?? selectedMailbox)) ?? (draft?.mailboxId ? undefined : composeSenders[0]);
    if (!draft) {
      if (composeDraft.key !== "compose") {
        composeDraft = { key: "compose", mailboxId: sender?.id, to: "", subject: "", body: "" };
      } else if (!composeSenders.some(({ id }) => id === composeDraft.mailboxId)) {
        composeDraft = { ...composeDraft, mailboxId: sender?.id };
      }
      overlayItem = "Compose";
      return;
    }
    composeDraft = {
      key: crypto.randomUUID(),
      mailboxId: sender?.id,
      to: draft?.to ?? "",
      subject: draft?.subject ?? "",
      body: draft?.body ?? "",
      forwardMessageId: draft?.forwardMessageId,
    };
    overlayItem = "Compose";
  }

  $effect(() => {
    if (!selectedMailbox || !composeSenders.length || !composeRequests.pending.length) return;
    if (overlayItem === "Compose" && composeRequests.pending[0] !== null) return;
    untrack(() => {
      const draft = composeRequests.pending.shift();
      openCompose(draft ?? undefined);
    });
  });

  function openReply() {
    const message = activeMessage;
    if (!message) return;
    openCompose(buildReplyDraft(message, plainMessageText(message)));
  }

  function openForward() {
    const message = activeMessage;
    if (!message) return;
    if (!composeSenders.some(({ id }) => id === mailboxOf(message))) return;
    openCompose({
      mailboxId: mailboxOf(message),
      ...buildForwardDraft(message, plainMessageText(message)),
      forwardMessageId: message.hasAttachments ? message.id : undefined,
    });
  }

  async function composeFromRow(index: number, action: "reply" | "forward") {
    const id = messages[index]?.id;
    if (!id) return;
    await revealMessage(index);
    if (!mounted || focusedMessage !== id || readerStatus) return;
    if (action === "reply") openReply();
    else openForward();
  }

  function plainMessageText(message: Message) {
    return message.body ?? (message.html ? htmlToText(message.html) : message.preview);
  }

  const minWidth = 200;
  const maxWidth = 320;
  let sidebarWidth = $state(desktopSidebarWidth);
  let sidebarOpen = $state(true);
  let resizing = $state(false);

  function resize(event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    resizing = true;

    function move(e: PointerEvent) {
      sidebarWidth = Math.min(maxWidth, Math.max(minWidth, e.clientX));
    }

    function stop() {
      resizing = false;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      handle.removeEventListener("lostpointercapture", stop);
    }

    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
    handle.addEventListener("lostpointercapture", stop);
  }

  function resizeWithKeyboard(event: KeyboardEvent) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const delta = event.key === "ArrowLeft" ? -10 : 10;
      sidebarWidth = Math.min(maxWidth, Math.max(minWidth, sidebarWidth + delta));
    }
  }
</script>


{#snippet mailboxHeader()}
  <header class="flex h-12 shrink-0 items-center gap-1 px-3 py-2" data-tauri-drag-region>
    <div class="flex min-w-0 flex-1 items-center gap-6 transition-[padding] duration-200 ease-in-out max-md:pl-48 {sidebarOpen ? 'pl-0' : 'pl-48'}" data-tauri-drag-region>
      {#if isMailView && activeMessage && !splitView}
        <Button variant="ghost" size="sm" onclick={closeMessage}><ArrowLeft /> {folderLabel}</Button>
      {:else}
        {@const HeaderIcon = isMailView ? currentFolder.icon : actions.find((action) => action.label === selectedItem)?.icon}
        <div class="pointer-events-none flex min-w-0 items-center gap-2">
          {#if HeaderIcon}
            <HeaderIcon size={16} class="pointer-events-none shrink-0 text-muted-foreground" aria-hidden="true" />
          {/if}
          <span class="pointer-events-none truncate text-sm font-medium">{selectedItem}</span>
        </div>
        {#if isMailView}
          <div class="relative w-72 min-w-0">
            <Search size={14} class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" maxlength={250} aria-label="Search this mailbox" placeholder="Search mail"
              class="h-8 border-transparent bg-muted/50 pl-7 text-sm shadow-none dark:bg-muted/50"
              bind:value={mailSearch}
              onkeydown={(event) => {
                if (event.key === "Escape" && mailSearch) {
                  event.preventDefault();
                  mailSearch = "";
                }
              }} />
          </div>
        {/if}
      {/if}
    </div>
    {#if isMailView}
      <span role="status" class="sr-only">{refreshStatus}</span>
      {#if taxonomyError}
        <span role="status" class="max-w-36 truncate text-xs text-destructive" title={taxonomyError}>Categories unavailable</span>
      {/if}
      {#if categoryRefreshError}
        <span role="status" class="max-w-36 truncate text-xs text-destructive" title={categoryRefreshError}>{categoryRefreshError}</span>
      {/if}
      {#if refreshStatus.startsWith("Could not refresh")}
        <span class="max-w-36 truncate text-xs text-destructive" aria-hidden="true" title={refreshStatus}>Refresh failed</span>
      {/if}
      <Button id="refresh-mailbox" variant="ghost" size="icon-sm" aria-label={`Refresh ${folderLabel.toLowerCase()}`} title={`Refresh ${folderLabel.toLowerCase()}`} disabled={!selectedMailbox || loading} onclick={() => loadMessages(undefined, true)}>
        <RefreshCw class={loading && !loadingMore ? "animate-spin" : undefined} />
      </Button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          class={buttonVariants({ variant: hasFilters ? "secondary" : "ghost", size: "icon-sm" })}
          aria-label="Filter messages"
          title="Filter messages"
        >
          <ListFilter />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.Label>Read status</DropdownMenu.Label>
          <DropdownMenu.RadioGroup bind:value={mailFilter}>
            {#each Object.entries(filters) as [value, { label, icon: Icon }] (value)}
              <DropdownMenu.RadioItem {value}><Icon class="text-muted-foreground" />{label}</DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.CheckboxItem bind:checked={attachmentsOnly}><Paperclip class="text-muted-foreground" />Has attachments</DropdownMenu.CheckboxItem>
          {#if activeCategories.length}
            <DropdownMenu.Separator />
            <DropdownMenu.Label>Categories in this view</DropdownMenu.Label>
            <DropdownMenu.CheckboxGroup bind:value={labelFilter}>
              {#each activeCategories as category (category.id)}
                <DropdownMenu.CheckboxItem value={category.id}>{category.name}</DropdownMenu.CheckboxItem>
              {/each}
            </DropdownMenu.CheckboxGroup>
          {/if}
          <DropdownMenu.Separator />
          <DropdownMenu.Item disabled={!hasFilters} onSelect={clearFilters}><RotateCcw class="text-muted-foreground" />Clear filters</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <DropdownMenu.Root onOpenChange={(open) => { if (open) void loadCategoryViews(); }}>
        <DropdownMenu.Trigger id="category-views" class={buttonVariants({ variant: categoryView === 1 ? "ghost" : "secondary", size: "icon-sm" })} aria-label="Category views" title={showCombinedList ? "Category views are available when one mailbox is shown" : categoryView === 1 ? "Standard" : selectedView ? viewName(selectedView) : "Category views"} disabled={!selectedMailbox || showCombinedList}>
          <Layers />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="w-64">
          <DropdownMenu.Label>Category view</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={String(categoryView)} onValueChange={(value) => selectCategoryView(Number(value))}>
            <DropdownMenu.RadioItem value="1"><Inbox class="text-muted-foreground" />Standard</DropdownMenu.RadioItem>
            {#each categoryViews.filter((view) => view.version !== 1) as view (view.version)}
              <DropdownMenu.RadioItem value={String(view.version)}>
                {#if view.builtin}<List class="text-muted-foreground" />{:else}<Wand2 class="text-muted-foreground" />{/if}
                <span class="truncate" title={view.builtin ? undefined : view.prompt ?? undefined}>{viewName(view)}</span>
              </DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Item disabled={folder !== "inbox"} onSelect={() => editLabelPreferences("view")}>
            <Tag class="text-muted-foreground" />Edit view labels{savedLabels.length ? ` (${savedLabels.length})` : ""}
          </DropdownMenu.Item>
          {#if viewsError}
            <DropdownMenu.Item onSelect={loadCategoryViews}>{viewsError} Retry</DropdownMenu.Item>
          {/if}
          <DropdownMenu.Item disabled={!selectedMailboxDetails?.connected} onSelect={() => {
            if (selectedMailboxDetails) aiFilterMailbox = selectedMailboxDetails.id;
          }}><Wand2 class="text-muted-foreground" />Create AI view</DropdownMenu.Item>
          {#if categoryViews.some((view) => !view.builtin && view.version !== 1)}
            <DropdownMenu.Sub>
              <DropdownMenu.SubTrigger><Trash2 class="text-muted-foreground" />Delete a view</DropdownMenu.SubTrigger>
              <DropdownMenu.SubContent class="max-w-64">
                {#each categoryViews.filter((view) => !view.builtin && view.version !== 1) as view (view.version)}
                  <DropdownMenu.Item onSelect={() => { deleteViewError = ""; viewToDelete = view; }}>
                    <span class="truncate" title={view.prompt ?? undefined}>{viewName(view)}</span>
                  </DropdownMenu.Item>
                {/each}
              </DropdownMenu.SubContent>
            </DropdownMenu.Sub>
          {/if}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger id="display-options" class={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="Display options" title="Display options">
          <SlidersHorizontal />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end">
          <DropdownMenu.Label>Group by</DropdownMenu.Label>
          <DropdownMenu.RadioGroup bind:value={grouping}>
            {#each Object.entries(groupingOptions) as [value, { label, icon: Icon }] (value)}
              <DropdownMenu.RadioItem {value}><Icon class="text-muted-foreground" />{label}</DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          {#if folder === "inbox" && !showCombinedList}
            <DropdownMenu.CheckboxItem
              checked={categorySubgroups}
              onCheckedChange={(checked) => categorySubgroups = checked === true}
            >Subgroup by category</DropdownMenu.CheckboxItem>
          {/if}
          <DropdownMenu.Separator />
          <DropdownMenu.Label>Sort by</DropdownMenu.Label>
          <DropdownMenu.RadioGroup bind:value={sortOrder}>
            {#each Object.entries(sortOptions) as [value, { label, icon: Icon }] (value)}
              <DropdownMenu.RadioItem {value}><Icon class="text-muted-foreground" />{label}</DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Label>Show in rows</DropdownMenu.Label>
          {#each Object.entries(rowFields) as [value, field] (value)}
            {#if value === "time"}
              <DropdownMenu.CheckboxItem
                checked={uiSettings.mailListLabels.checked}
                onCheckedChange={(checked) => uiSettings.mailListLabels.set(checked === true)}
              ><Tag class="text-muted-foreground" />Labels</DropdownMenu.CheckboxItem>
            {/if}
            <DropdownMenu.CheckboxItem
              checked={visibleFields.includes(value)}
              onCheckedChange={(checked) => visibleFields = checked === true
                ? [...visibleFields, value]
                : visibleFields.filter((fieldValue) => fieldValue !== value)}
            >
              {#if value === "sender"}
                <Avatar.Root size="sm" class="size-4" aria-hidden="true">
                  <Avatar.Fallback class="bg-muted text-[8px] text-muted-foreground">Aa</Avatar.Fallback>
                </Avatar.Root>
              {:else if "icon" in field && field.icon}
                <field.icon class="text-muted-foreground" />
              {/if}
              {field.label}
            </DropdownMenu.CheckboxItem>
          {/each}
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    {/if}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger class={buttonVariants({ variant: "ghost", size: "icon-sm" })} aria-label="More options" title="More options">
        <Ellipsis />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        {#if isMailView}
          <DropdownMenu.Item onSelect={() => uiSettings.setMailListView(uiSettings.mailListView === "split" ? "full" : "split")}>
            {#if uiSettings.mailListView === "split"}<PanelTop class="text-muted-foreground" />{:else}<Columns2 class="text-muted-foreground" />{/if}
            {uiSettings.mailListView === "split" ? "Switch to full width" : "Switch to split view"}
          </DropdownMenu.Item>
          <DropdownMenu.Separator />
        {/if}
        <DropdownMenu.Item onSelect={() => goto("/settings")}><Settings class="text-muted-foreground" /> Settings</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </header>
{/snippet}

{#snippet messageActions({ message, index }: MessageEntry)}
  {@const rows = checkedMessages.has(message.id) ? checkedRows : [message]}
  {@const targets = rows.map((row) => row.id)}
  {@const bulk = targets.length > 1}
  {@const count = `${targets.length} messages`}
  {@const suffix = bulk ? ` (${targets.length})` : ""}
  {@const hasUnread = rows.some((row) => row.unread)}
  {@const allStarred = rows.every((row) => row.starred)}
  {@const rowMailboxes = rows.map(mailboxDetails)}
  {@const rowsCanModify = rowMailboxes.every((mailbox) => mailbox?.canModify)}
  {@const rowCanSend = Boolean(mailboxDetails(message)?.canSend)}
  {@const rowLabels = rows.every((row) => mailboxOf(row) === selectedMailbox) ? labels : []}
  {@const mutate = (action: MessageAction, options?: { until?: string; labelId?: string }) => runMessageAction(action, options, targets, true)}
  <DropdownMenu.Group>
    {#if bulk}
    <DropdownMenu.GroupHeading>{count} selected</DropdownMenu.GroupHeading>
    <DropdownMenu.Item onSelect={() => setGroupChecked(targets, false)}>Clear selection{suffix}</DropdownMenu.Item>
    {:else}
    <DropdownMenu.Item onSelect={() => revealMessage(index)}><MailOpen />{folder === "drafts" ? "Edit draft" : "Open message"}</DropdownMenu.Item>
    {#if folder !== "drafts"}
      <DropdownMenu.Item onSelect={() => {
        void openReaderWindow(mailboxOf(message), message.id, folder, categoryView)
          .catch((error) => toast.error(error instanceof Error ? error.message : "Could not open the message window."));
      }}><ExternalLink />Open in new window</DropdownMenu.Item>
    {/if}
    <DropdownMenu.Item onSelect={() => setChecked(message.id, !checkedMessages.has(message.id))}>
      {checkedMessages.has(message.id) ? "Unselect message" : "Select message"}
    </DropdownMenu.Item>
    {#if folder !== "drafts"}
      <DropdownMenu.Item disabled={!rowCanSend} onSelect={() => composeFromRow(index, "reply")}><Reply />Reply</DropdownMenu.Item>
      <DropdownMenu.Item disabled={!rowCanSend} onSelect={() => composeFromRow(index, "forward")}><Forward />Forward</DropdownMenu.Item>
    {/if}
    {/if}
  </DropdownMenu.Group>
  {#if folder !== "drafts"}
    <DropdownMenu.Separator />
    <DropdownMenu.Group>
      {#if hasUnread}
        <DropdownMenu.Item disabled={!rowsCanModify || actionPending} onSelect={() => mutate("read")}><MailOpen />Mark as read{suffix}</DropdownMenu.Item>
      {/if}
      {#if rows.some((row) => !row.unread)}
        <DropdownMenu.Item disabled={!rowsCanModify || actionPending} onSelect={() => mutate("unread")}><Mail />Mark as unread{suffix}</DropdownMenu.Item>
      {/if}
      <DropdownMenu.Item disabled={!rowsCanModify || actionPending} onSelect={() => mutate(allStarred ? "unstar" : "star")}>
        <Star />{allStarred ? "Unstar" : "Star"}{suffix}
      </DropdownMenu.Item>
      {#if rowMailboxes.every((mailbox) => mailbox?.provider === "microsoft")}
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger disabled={!rowsCanModify || actionPending}><Clock />Snooze{suffix}</DropdownMenu.SubTrigger>
          <DropdownMenu.SubContent>
            {#each [{ label: "In 3 hours", hours: 3 }, { label: "Tomorrow", hours: 24 }, { label: "Next week", hours: 168 }] as option (option.hours)}
              <DropdownMenu.Item onSelect={() => mutate("snooze", { until: new Date(Date.now() + option.hours * 3_600_000).toISOString() })}>{option.label}</DropdownMenu.Item>
            {/each}
          </DropdownMenu.SubContent>
        </DropdownMenu.Sub>
      {/if}
      {#if activeCategories.length}
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger disabled={categoryPending || !!taxonomyError}><Tags />Change category{suffix}</DropdownMenu.SubTrigger>
          <DropdownMenu.SubContent>
            <DropdownMenu.RadioGroup value={rows.every((row) => row.category === message.category) ? message.category ?? "uncategorized" : ""}>
              {#each activeCategories as category (category.id)}
                <DropdownMenu.RadioItem value={category.id} onSelect={() => setMessageCategory(category.id, targets)}>{category.name}{suffix}</DropdownMenu.RadioItem>
              {/each}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.SubContent>
        </DropdownMenu.Sub>
      {/if}
      {#if rowLabels.length}
        <DropdownMenu.Sub>
          <DropdownMenu.SubTrigger disabled={!rowsCanModify || actionPending}><Tag />Labels{suffix}</DropdownMenu.SubTrigger>
          <DropdownMenu.SubContent>
            {#each rowLabels as label (label.id)}
              {@const labeled = rows.filter((row) => row.labelIds?.includes(label.id)).length}
              <DropdownMenu.CheckboxItem checked={labeled === rows.length} indeterminate={labeled > 0 && labeled < rows.length} disabled={actionPending}
                onCheckedChange={(checked) => mutate(checked ? "add-label" : "remove-label", { labelId: label.id })}>
                {label.name}{suffix}
              </DropdownMenu.CheckboxItem>
            {/each}
          </DropdownMenu.SubContent>
        </DropdownMenu.Sub>
      {/if}
    </DropdownMenu.Group>
    <DropdownMenu.Separator />
    <DropdownMenu.Group>
      {#if folder !== "archive"}
        <DropdownMenu.Item disabled={!rowsCanModify || actionPending} onSelect={() => mutate("archive")}><Archive />{bulk ? `Archive ${count}` : "Archive"}</DropdownMenu.Item>
      {/if}
      {#if folder !== "trash"}
        <DropdownMenu.Item variant="destructive" disabled={!rowsCanModify || actionPending} onSelect={() => mutate("trash")}><Trash2 />{bulk ? `Move ${count} to Trash` : "Move to Trash"}</DropdownMenu.Item>
      {/if}
    </DropdownMenu.Group>
  {/if}
{/snippet}

{#snippet mailList()}
  <MailList
    mailboxId={selectedMailbox}
    visibleEntries={listEntries}
    navigationEntries={searchingMail ? (isMailGroupOpen(searchGroup) ? searchEntries : []) : navigationEntries}
    groupKey={searchingMail ? () => searchGroup : groupKey}
    visibleGroups={searchingMail ? [{ name: "Results", entries: searchEntries }] : visibleGroups}
    showCategorySubgroups={!searchingMail && showCategorySubgroups}
    {categoryGroups}
    categories={activeCategories}
    isGroupOpen={isMailGroupOpen}
    ongroupopenchange={setGroupOpen}
    {visibleFields}
    focusedMessageId={focusedMessage}
    {senderPhotos}
    selectable={!searchingMail}
    isChecked={(id) => checkedMessages.has(id)}
    emptyStatus={searchingMail ? searchStatus : mailboxStatus}
    mailboxState={searchingMail ? (mailboxSearchPending ? "loading" : "ready") : mailboxState}
    emptyFolder={searchingMail ? mailFolders.all : currentFolder}
    listLabel={searchingMail ? "Mailbox search results" : currentFolder.listLabel}
    hasFilters={!searchingMail && hasFilters}
    nextCursor={searchingMail ? null : nextCursor}
    {paginationError}
    sparsePagination={queryLabels.length > 0 || Boolean(nativeShortcut)}
    {loadingMore}
    paginationPaused={loading && !loadingMore}
    onclearfilters={clearFilters}
    onretry={() => { if (selectedMailbox) void loadMessages(); else window.location.reload(); }}
    onloadmore={() => { if (nextCursor) void loadMessages(nextCursor); }}
    openOnNavigate={!searchingMail && splitView}
    onselect={(index) => searchingMail ? openSearchResult(mailboxSearchResults[index]) : revealMessage(index, { keepListFocus: splitView })}
    oncheckedchange={setChecked}
    ongroupcheckedchange={setGroupChecked}
    rowMenu={searchingMail ? undefined : messageActions}
  />
{/snippet}

{#snippet mailViewer()}
  {#if folder === "drafts" && activeMessage}
    {@const id = activeMessage.id}
    {@const path = currentFolder.path}
    {#key JSON.stringify([selectedMailbox, id])}
      <ComposeView
        mailboxId={selectedMailbox}
        {canSend}
        canSave={canModify}
        fromLabel={selectedMailboxDetails?.email ?? user?.email ?? ""}
        correspondents={composeCorrespondents}
        draftId={id}
        slot={`draft:${id}`}
        ondiscard={closeMessage}
        onqueued={openSentAfterSend}
        onrestore={() => restoreQueuedDraft(path, { key: `draft:${id}`, draftId: id, to: "", subject: "", body: "" })}
      />
    {/key}
  {:else}
  <MailViewer
    bind:this={mailViewerRef}
    message={activeMessage}
    messageId={focusedMessage}
    mailboxId={selectedMailbox}
    folderLabel={folderLabel}
    {folder}
    senderPhoto={activeSenderPhoto}
    {readerStatus}
    {readStatus}
    {bodyLoading}
    showEmpty={splitView}
    canGoPrevious={activePosition > 0}
    canGoNext={activePosition >= 0 && activePosition < navigationEntries.length - 1}
    {canModify}
    {canSend}
    {actionPending}
    categoryPending={categoryPending || !!taxonomyError || !categorySnapshot.taxonomy}
    {categoryError}
    categories={activeCategories}
    {labels}
    onprevious={() => revealMessage(navigationEntries[activePosition - 1].index)}
    onnext={() => revealMessage(navigationEntries[activePosition + 1].index)}
    onarchive={() => runMessageAction("archive")}
    ontrash={() => runMessageAction("trash")}
    onstar={() => runMessageAction(activeMessage?.starred ? "unstar" : "star")}
    onmarkread={() => { if (selectedMailbox && focusedMessage) void markMessageRead(selectedMailbox, focusedMessage); }}
    onsnooze={(until) => runMessageAction("snooze", { until })}
    ontogglelabel={(labelId, enabled) => runMessageAction(enabled ? "add-label" : "remove-label", { labelId })}
    oncategorychange={setMessageCategory}
    onreply={openReply}
    onforward={openForward}
  />
  {/if}
{/snippet}

<svelte:window onkeydown={handleMailboxShortcut} />

<svelte:head><title>{folderLabel} · Mailbit</title></svelte:head>

<Sidebar.Provider
  bind:open={sidebarOpen}
  onOpenChange={(open) => {
    if (!open && document.getElementById("mailbox-sidebar")?.contains(document.activeElement)) {
      document.getElementById("mailbox-sidebar-toggle")?.focus();
    }
  }}
  style="--sidebar-width: {sidebarWidth}px;"
  class={[
    "relative h-svh overflow-hidden",
    revealInbox && "onboarding-inbox-reveal",
    "has-data-[variant=inset]:bg-transparent",
    resizing && "[&_[data-slot=sidebar-gap]]:transition-none [&_[data-slot=sidebar-container]]:transition-none",
  ].filter(Boolean).join(" ")}
>
  <a href="#mailbox-main" class="sr-only focus:not-sr-only focus:absolute focus:top-9 focus:left-2 focus:z-30 focus:rounded-md focus:bg-background focus:px-3 focus:py-2">Skip to mailbox content</a>
  <Sidebar.Root id="mailbox-sidebar" inert={!sidebarOpen} variant="inset" class="bg-transparent windows-sidebar-surface motion-reduce:transition-none">
    <div class="h-8 shrink-0 select-none" data-tauri-drag-region aria-hidden="true"></div>
    <Sidebar.Content class={desktopSidebarContentClass}>
      <Sidebar.Group class="p-0">
        <Sidebar.GroupContent>
          <Sidebar.Menu aria-label="Actions" class="gap-0">
            {#each actions as action (action.label)}
              <Sidebar.MenuItem>
                <Sidebar.MenuButton class={desktopSidebarRowClass} isActive={selectedItem === action.label} aria-pressed={action.label === "Search" ? undefined : selectedItem === action.label} aria-haspopup={action.label === "Search" ? "dialog" : undefined} aria-keyshortcuts={action.label === "Search" ? "Meta+K Control+K" : action.label === "Compose" ? "Meta+N Control+N" : undefined} onclick={() => openMailboxItem(action.label)}>
                  <action.icon />
                  <span>{action.label}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
            {/each}
          </Sidebar.Menu>
        </Sidebar.GroupContent>
      </Sidebar.Group>
      <Sidebar.Group class="p-0 pt-7">
        <Sidebar.GroupLabel class={desktopSidebarLabelClass}>Mailbox</Sidebar.GroupLabel>
        <Sidebar.GroupContent>
          {#if !selectedMailbox && user}
            <a href="/settings?section=account" class="mb-2 flex items-center gap-2 rounded-md bg-primary/15 px-2 py-1.5 text-sm font-medium text-primary hover:bg-primary/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <span>{mailboxes.length ? "Manage mailboxes" : "Set up a mailbox"}</span>
              <ChevronRight class="ml-auto size-4 shrink-0" aria-hidden="true" />
            </a>
          {/if}
          <Sidebar.Menu class="gap-0">
            <Sidebar.MenuItem>
              <Sidebar.MenuButton isActive={!shortcut && selectedItem === "Inbox"} aria-pressed={!shortcut && selectedItem === "Inbox"} onclick={() => openMailboxItem("Inbox")} class={desktopSidebarRowClass}>
                <Inbox /><span>Inbox</span>
                {#if folder === "inbox"}
                  <span class="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{unreadCount}</span>
                {/if}
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
            {#each primaryFolders as item (item.label)}
              <Sidebar.MenuItem><Sidebar.MenuButton class={desktopSidebarRowClass} isActive={!shortcut && selectedItem === item.label} aria-pressed={!shortcut && selectedItem === item.label} onclick={() => openMailboxItem(item.label)}><item.icon /><span>{item.label}</span></Sidebar.MenuButton></Sidebar.MenuItem>
            {/each}
          </Sidebar.Menu>
          <Collapsible.Root bind:open={foldersOpen}>
            <Collapsible.Trigger class="my-1 h-8 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2">
              {foldersOpen ? "Show less" : "Show more"}
            </Collapsible.Trigger>
            <Collapsible.Content>
              <Sidebar.Menu class="gap-0">
                {#each secondaryFolders as item (item.label)}
                  <Sidebar.MenuItem><Sidebar.MenuButton class={desktopSidebarRowClass} isActive={!shortcut && selectedItem === item.label} aria-pressed={!shortcut && selectedItem === item.label} onclick={() => openMailboxItem(item.label)}><item.icon /><span>{item.label}</span></Sidebar.MenuButton></Sidebar.MenuItem>
                {/each}
              </Sidebar.Menu>
            </Collapsible.Content>
          </Collapsible.Root>
        </Sidebar.GroupContent>
      </Sidebar.Group>
      {#if selectedMailbox}
        <Sidebar.Group class="p-0 pt-5">
          <Sidebar.GroupLabel class={desktopSidebarLabelClass}>Labels</Sidebar.GroupLabel>
          <Popover.Root open={labelEditor === "sidebar"} onOpenChange={(open) => {
            if (open) editLabelPreferences("sidebar");
            else if (labelEditor === "sidebar") labelEditor = null;
          }}>
            <Popover.Trigger>
              {#snippet child({ props })}
                <Sidebar.GroupAction {...props} class="top-6 right-1" aria-label="Customize sidebar labels" title="Customize sidebar labels"><Ellipsis /></Sidebar.GroupAction>
              {/snippet}
            </Popover.Trigger>
            <Popover.Content side="right" align="start" sideOffset={8} class="grid w-72 gap-3 p-3" aria-label="Customize sidebar labels">
              <p class="text-sm font-medium">Sidebar labels</p>
              {@render labelChecklist()}
              {@render labelEditorActions()}
            </Popover.Content>
          </Popover.Root>
          <Sidebar.GroupContent>
            <Sidebar.Menu aria-label="Label shortcuts" class="gap-0">
              {#each sidebarLabels as label (label.key)}
                <Sidebar.MenuItem>
                  <Sidebar.MenuButton class={desktopSidebarRowClass} isActive={shortcut?.key === label.key && isMailView} aria-pressed={shortcut?.key === label.key && isMailView} title={`${label.name} · ${label.source}`} onclick={() => selectLabelShortcut(label)}>
                    <Tag class={!label.mailboxId ? categoryColor(categoryDefinitions.findIndex(({ id }) => id === label.id))?.ink : undefined} />
                    <span class="min-w-0 flex-1 truncate">{label.name}</span>
                    {#if sidebarLabels.some((other) => other.key !== label.key && other.name === label.name)}
                      <span class="max-w-24 truncate text-xs text-muted-foreground">{label.source}</span>
                    {/if}
                  </Sidebar.MenuButton>
                </Sidebar.MenuItem>
              {/each}
            </Sidebar.Menu>
          </Sidebar.GroupContent>
        </Sidebar.Group>
      {/if}
    </Sidebar.Content>
    <Sidebar.Footer>
      <Sidebar.Menu>
        {#if desktopUpdates.status === "ready"}
          <Sidebar.MenuItem>
            <Sidebar.MenuButton
              class={desktopSidebarRowClass}
              aria-disabled={desktopUpdates.restarting}
              onclick={() => void restartToUpdate(flushDraftSaves).catch((error: Error) => toast.error(error.message))}
            >
              <RefreshCw /><span>{desktopUpdates.restarting ? "Updating…" : "Restart to update"}</span>
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        {/if}
        <Sidebar.MenuItem>
          <Sidebar.MenuButton class={desktopSidebarRowClass}>
            {#snippet child({ props })}
              <a href="/settings" {...props}><Settings /><span>Settings</span></a>
            {/snippet}
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
        {#if user}
          {@const account = user}
          {#if connectedMailboxes.length}
            <Sidebar.MenuItem>
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <Sidebar.MenuButton {...props} class={desktopSidebarRowClass}>
                      <Inbox /><span class="flex-1">Mailboxes</span><ChevronsUpDown aria-hidden="true" />
                    </Sidebar.MenuButton>
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content side="top" align="start" class="w-64">
                  <DropdownMenu.Item onSelect={() => applyMailboxFilter(connectedMailboxes.map(({ id }) => id))}>Show all</DropdownMenu.Item>
                  <DropdownMenu.Separator />
                  {#each connectedMailboxes as mailbox (mailbox.id)}
                    {@const checked = visibleMailboxes.some(({ id }) => id === mailbox.id)}
                    <DropdownMenu.CheckboxItem
                      {checked}
                      disabled={checked && visibleMailboxes.length === 1}
                      onCheckedChange={(next) => applyMailboxFilter(next
                        ? [...visibleMailboxes.map(({ id }) => id), mailbox.id]
                        : visibleMailboxes.filter(({ id }) => id !== mailbox.id).map(({ id }) => id))}
                    >
                      <span class="truncate">{mailbox.email || (mailbox.provider === "google" ? "Gmail" : "Outlook")}</span>
                    </DropdownMenu.CheckboxItem>
                  {/each}
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </Sidebar.MenuItem>
          {/if}
          <Sidebar.MenuItem class="flex items-center gap-1">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                {#snippet child({ props })}
                  <Sidebar.MenuButton {...props} size="lg" class="min-w-0 flex-1 gap-2 hover:bg-black/8 dark:hover:bg-white/10" aria-label="Account menu">
                    <Avatar.Root class="size-8 shrink-0" aria-hidden="true">
                      {#if account.image}<Avatar.Image src={account.image} alt="" />{/if}
                      <Avatar.Fallback>{(account.name.trim() || account.email).split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</Avatar.Fallback>
                    </Avatar.Root>
                    <div class="grid min-w-0 flex-1 text-left leading-tight">
                      <span class="truncate font-medium">{account.name.trim() || "Account"}</span>
                    </div>
                  </Sidebar.MenuButton>
                {/snippet}
              </DropdownMenu.Trigger>
              <DropdownMenu.Content side="top" align="end" class="w-56">
                <DropdownMenu.Label class="min-w-0">
                  <span class="block truncate">{account.name || account.email}</span>
                  <span class="block truncate text-xs font-normal text-muted-foreground">{account.email}</span>
                </DropdownMenu.Label>
                <DropdownMenu.Separator />
                <DropdownMenu.Item onSelect={() => goto("/settings")}><Settings class="text-muted-foreground" /> Settings</DropdownMenu.Item>
                <DropdownMenu.Item onSelect={() => goto("/shortcuts")}><Keyboard class="text-muted-foreground" /> Keyboard shortcuts</DropdownMenu.Item>
                <DropdownMenu.Item onSelect={handleSignOut}><LogOut class="text-muted-foreground" /> Sign out</DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
            {#if desktopUpdates.status === "available" || desktopUpdates.status === "download-error"}
              {@const label = desktopUpdates.status === "download-error" ? "Retry update download" : "Download update"}
              <Button size="icon-sm" class="mr-1 shrink-0 rounded-full" aria-label={label} title={label}
                onclick={async () => {
                  await downloadDesktopUpdate();
                  if (desktopUpdates.status === "download-error") toast.error("Could not download the update. Check your connection and try again.");
                }}>
                <CloudDownload />
              </Button>
            {:else if desktopUpdates.status === "downloading"}
              {@const progress = desktopUpdates.progress}
              <div class="mr-1 grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
                role="progressbar" aria-label="Downloading update" aria-valuenow={progress}
                title={progress === undefined ? "Downloading update…" : `Downloading update… ${progress}%`}>
                <svg viewBox="0 0 24 24" class="size-5 -rotate-90" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.5" opacity="0.3" />
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.5"
                    stroke-linecap="round" pathLength="100" stroke-dasharray={`${progress ?? 25} 100`}
                    class={progress === undefined ? "origin-center motion-safe:animate-spin" : "motion-safe:transition-[stroke-dasharray]"} />
                </svg>
              </div>
            {/if}
          </Sidebar.MenuItem>
        {/if}
      </Sidebar.Menu>
    </Sidebar.Footer>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="absolute inset-y-0 -right-1 z-10 w-2 touch-none cursor-col-resize focus-visible:outline-2 focus-visible:outline-ring"
      role="separator"
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={sidebarWidth}
      tabindex="0"
      onpointerdown={resize}
      onkeydown={resizeWithKeyboard}
    ></div>
  </Sidebar.Root>
  <Sidebar.Inset id="mailbox-main" tabindex={-1} class="min-h-0 min-w-0 overflow-hidden border border-border/70 text-foreground md:peer-data-[variant=inset]:mt-0 md:peer-data-[variant=inset]:mb-0 md:peer-data-[variant=inset]:mr-0 md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0">
    {#if !isMailView || !splitView}
      {@render mailboxHeader()}
    {/if}
    {#if isMailView}
      <div class="flex min-h-0 min-w-0 flex-1">
        {#if splitView}
          <Resizable.PaneGroup direction="horizontal">
            <Resizable.Pane defaultSize={46} minSize={25}>
              <div class="flex h-full min-w-0 flex-col">
                {@render mailboxHeader()}
                <div class="min-h-0 flex-1">
                  {@render mailList()}
                </div>
              </div>
            </Resizable.Pane>
            <Resizable.Handle withHandle aria-label={`Resize ${folderLabel.toLowerCase()} and message reader`} />
            <Resizable.Pane defaultSize={54} minSize={30}>
              <div class="h-full min-h-0 min-w-0">
                {@render mailViewer()}
              </div>
            </Resizable.Pane>
          </Resizable.PaneGroup>
        {:else if activeMessage}
          <div class="min-h-0 min-w-0 flex-1">
            {@render mailViewer()}
          </div>
        {:else}
          {@render mailList()}
        {/if}
      </div>
    {:else if selectedItem === "Compose" && selectedMailbox}
      {@const sender = mailboxes.find((mailbox) => mailbox.id === (composeDraft.mailboxId ?? selectedMailbox))}
      {@const senderId = sender?.id ?? ""}
      <div class="min-h-0 min-w-0 flex-1">
        {#key JSON.stringify([senderId, composeDraft.key])}
          {@const draft = { ...composeDraft, mailboxId: senderId }}
          {@const path = currentFolder.path}
          <ComposeView
            mailboxId={senderId}
            canSend={sender?.connected && sender.canSend}
            canSave={sender?.connected && sender.canModify}
            slot={composeDraft.key}
            draftId={composeDraft.draftId}
            forwardMessageId={composeDraft.forwardMessageId}
            fromLabel={sender?.email ?? ""}
            fromOptions={composeSenders}
            correspondents={composeCorrespondents}
            onfromchange={(mailboxId, fields) => {
              composeDraft = { ...fields, mailboxId, key: crypto.randomUUID() };
            }}
            initialTo={composeDraft.to}
            initialCc={composeDraft.cc}
            initialBcc={composeDraft.bcc}
            initialSubject={composeDraft.subject}
            initialBody={composeDraft.body}
            initialHtml={composeDraft.html}
            ondiscard={closeCompose}
            onqueued={() => {
              if (mailboxInScope(senderId)) openSentAfterSend();
              else overlayItem = null;
            }}
            onrestore={() => restoreQueuedDraft(path, draft)}
          />
        {/key}
      </div>
    {:else if selectedItem === "Agent"}
      {#key JSON.stringify([user?.id, selectedMailbox])}
        <AgentChat mailboxId={selectedMailbox || undefined} />
      {/key}
    {:else}
      <MailEmptyState
        icon={actions.find((action) => action.label === selectedItem)?.icon ?? Mail}
        title={selectedItem}
        description="This view isn’t available yet."
        class="min-h-0 flex-1"
        announce
      />
    {/if}
  </Sidebar.Inset>
  <div class="mailbox-window-navigation fixed top-2 left-[92px] z-20 flex text-muted-foreground">
    <Sidebar.Trigger id="mailbox-sidebar-toggle" aria-controls="mailbox-sidebar" aria-keyshortcuts="Meta+B Control+B" class="text-muted-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground" aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} aria-expanded={sidebarOpen} />
    <Button variant="ghost" size="icon-sm" aria-label="Go back" onclick={() => history.back()}><ChevronLeft /></Button>
    <Button variant="ghost" size="icon-sm" aria-label="Go forward" onclick={() => history.forward()}><ChevronRight /></Button>
  </div>
</Sidebar.Provider>

{#if aiFilterMailbox}
  {#key aiFilterMailbox}
    <AiFilterDialog mailboxId={aiFilterMailbox} onapplied={categoriesChanged} onclose={() => {
      aiFilterMailbox = null;
      void tick().then(() => document.getElementById("category-views")?.focus());
    }} />
  {/key}
{/if}

<Dialog.Root open={labelEditor === "view"} onOpenChange={(open) => { if (!open && labelEditor === "view") labelEditor = null; }}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Edit view labels</Dialog.Title>
      <Dialog.Description>
        Show inbox mail with any selected label. With none selected, {categoryView === 1 ? "Standard" : selectedView ? viewName(selectedView) : "this view"} shows the full inbox.
      </Dialog.Description>
    </Dialog.Header>
    {@render labelChecklist()}
    <Dialog.Footer>
      {@render labelEditorActions()}
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

{#snippet labelChecklist()}
    {@const editorError = labelEditor === "sidebar" ? sidebarError : labelsError}
    {@const editorLoading = labelEditor === "sidebar" ? sidebarLoading : labelsLoading}
    {#if editorError}
      <div class="flex items-center justify-between gap-2">
        <p role="status" class="text-sm text-muted-foreground">{editorError}</p>
        <Button variant="outline" size="sm" onclick={() => labelEditor === "sidebar" ? void loadSidebarLabels(true) : void loadLabels(selectedMailbox, true)}>Retry</Button>
      </div>
    {/if}
    {#if editorLabelIds.length}
      <Item.Group class="max-h-64 overflow-y-auto rounded-xl bg-card ring-1 ring-foreground/10">
        {#each editorLabelIds as id, index (id)}
          {@const option = labelEditor === "sidebar" ? sidebarOptions.find((label) => label.key === id) : availableLabels.find((label) => label.id === id)}
          {@const name = option?.name ?? "Unavailable label"}
          {@const position = draftLabelIds.indexOf(id)}
          {@const source = option && "source" in option ? option.source : undefined}
          {@const checkboxId = `label-preference-${encodeURIComponent(id)}`}
          {#if index > 0}<Item.Separator />{/if}
          <Item.Root size="sm" role="listitem" class="rounded-none">
            <Item.Content class="min-w-0">
              <Item.Title class="max-w-full">
                <label for={checkboxId} class="min-w-0 cursor-pointer">
                  {#if option && id.startsWith("mailbit:") && labelEditor === "sidebar"}
                    <MessageCategoryBadge category={option.id} categories={categoryDefinitions} fallback={name} />
                  {:else}
                    <Badge variant="outline" class="max-w-full"><span class="truncate">{name}</span></Badge>
                  {/if}
                </label>
              </Item.Title>
              {#if source}<Item.Description id={`${checkboxId}-source`} class="truncate">{source}</Item.Description>{/if}
            </Item.Content>
            <Item.Actions>
              {#if labelEditor === "sidebar" && position >= 0}
                <Button variant="ghost" size="icon-sm" disabled={position === 0} aria-label={`Move ${name} up`} onclick={() => moveSidebarLabel(id, -1)}><ArrowUp /></Button>
                <Button variant="ghost" size="icon-sm" disabled={position === draftLabelIds.length - 1} aria-label={`Move ${name} down`} onclick={() => moveSidebarLabel(id, 1)}><ArrowDown /></Button>
              {/if}
              <Checkbox id={checkboxId} aria-describedby={source ? `${checkboxId}-source` : undefined}
                checked={position >= 0} disabled={labelEditor === "view" && position < 0 && draftLabelIds.length >= 50}
                onCheckedChange={(checked) => draftLabelIds = checked ? [...draftLabelIds, id] : draftLabelIds.filter((value) => value !== id)} />
            </Item.Actions>
          </Item.Root>
        {/each}
      </Item.Group>
    {:else if editorLoading}
      <p role="status" class="text-sm text-muted-foreground">Loading labels…</p>
    {:else if !editorError}
      <p class="text-sm text-muted-foreground">No labels available for this mailbox.</p>
    {/if}
{/snippet}

{#snippet labelEditorActions()}
  {@const unavailable = labelEditor === "sidebar" ? sidebarLoading || Boolean(sidebarError) : labelsLoading || Boolean(labelsError)}
  <div class="flex justify-end gap-2">
    <Button size="sm" variant="outline" onclick={() => labelEditor = null}>Cancel</Button>
    <Button size="sm" disabled={!editorLabelIds.length && unavailable} onclick={saveLabelPreferences}>Save</Button>
  </div>
{/snippet}

<Dialog.Root open={viewToDelete !== null} onOpenChange={(open) => { if (!open && !deletingView) viewToDelete = null; }}>
  <Dialog.Content showCloseButton={!deletingView}>
    <Dialog.Header>
      <Dialog.Title>Delete {viewToDelete ? viewName(viewToDelete) : "view"}?</Dialog.Title>
      <Dialog.Description>This removes the view, its categories, and its corrections. Your emails stay in your mailbox.</Dialog.Description>
    </Dialog.Header>
    {#if deleteViewError}<p role="alert" class="text-sm text-destructive">{deleteViewError}</p>{/if}
    <Dialog.Footer>
      <Button variant="outline" disabled={deletingView} onclick={() => viewToDelete = null}>Cancel</Button>
      <Button variant="destructive" disabled={deletingView} onclick={deleteView}>{deletingView ? "Deleting…" : "Delete view"}</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

{#snippet searchResultRow(message: Message, index: number, value: string)}
  {@const comfortable = uiSettings.mailListDensity === "comfortable"}
  {@const expandedAttachments =
    uiSettings.mailListDensity !== "compact"
    && visibleFields.includes("attachments")
    && hasAttachments(message)}
  <Command.Item
    {value}
    onSelect={() => openSearchResult(message)}
    class="w-full items-stretch gap-0 p-0 [&>svg]:hidden data-selected:bg-muted"
  >
    <div
      class={[
        "group pointer-events-none flex w-full min-w-0 rounded-md px-3 text-sm hover:bg-muted/70",
        comfortable ? "items-start gap-2.5 py-2.5" :
          expandedAttachments ? "items-start gap-2 py-2" : "items-center gap-2",
        uiSettings.mailListDensity === "compact" ? "min-h-8" :
          comfortable ? (expandedAttachments ? "min-h-[84px]" : "min-h-14") :
          expandedAttachments ? "min-h-20" : "min-h-10",
      ]}
    >
      <MailListRow
        {message}
        {index}
        {visibleFields}
        interactive={false}
        selectable={false}
        emptyFolder={mailFolders.all}
        mailboxId={selectedMailbox}
        categories={activeCategories}
        senderPhoto={photoEntries[photoKey(message)]?.photo ?? null}
      />
    </div>
  </Command.Item>
{/snippet}

<Command.Dialog bind:open={searchOpen} onCloseAutoFocus={restoreSearchFocus} title="Search Mailbit"
  description="Search all folders in the selected mailbox." shouldFilter={false} class="top-[12vh] sm:max-w-2xl">
  <Command.Input bind:value={mailSearch} maxlength={250} aria-label="Search this mailbox" placeholder="Search this mailbox…" />
  <Command.List class="min-h-44 max-h-[65vh] px-1 pb-2">
    {#if searchStatus}
      <p role="status" class="px-3 py-5 text-center text-sm text-muted-foreground">{searchStatus}</p>
    {:else if mailSearch.trim().length < 2}
      {#if searchSuggestions.length}
        <Command.Group heading="Recent">
          {#each searchSuggestions as message, index (message.id)}
            {@render searchResultRow(message, index, `recent:${message.id}`)}
          {/each}
        </Command.Group>
      {/if}
    {:else}
      <Command.Group heading="Mailbox results">
        {#each mailboxSearchResults as message, index (message.id)}
          {@render searchResultRow({ ...message, receivedAt: new Date(message.receivedAt) }, index, message.id)}
        {/each}
      </Command.Group>
    {/if}
  </Command.List>
</Command.Dialog>

<style>
  :global(.onboarding-inbox-reveal) { animation: inbox-reveal 950ms cubic-bezier(.22, 1, .36, 1) both; }
  @keyframes inbox-reveal {
    from { opacity: 0; filter: blur(8px); transform: scale(.99); }
    to { opacity: 1; filter: blur(0); transform: scale(1); }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.onboarding-inbox-reveal) { animation: none; }
  }
</style>
