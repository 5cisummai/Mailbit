<script lang="ts">
  import * as Collapsible from "$lib/components/ui/collapsible";
  import { browser } from "$app/environment";
  import { goto } from "$app/navigation";
  import * as DropdownMenu from "$lib/components/ui/dropdown-menu";
  import { Button, buttonVariants } from "$lib/components/ui/button";
  import * as Avatar from "$lib/components/ui/avatar";
  import { MediaQuery, SvelteSet } from "svelte/reactivity";
  import * as Command from "$lib/components/ui/command";
  import { uiSettings } from "$lib/settings/ui.svelte";
  import { readingSettings } from "$lib/settings/reading.svelte";
  import { onMount, tick } from "svelte";
  import { ApiError, hasSession, request, signOut } from "$lib/api";
  import type { Taxonomy } from "$lib/settings/categorization";
  import MailList from "./MailList.svelte";
  import MailViewer from "./MailViewer.svelte";
  import AiFilterDialog from "./AiFilterDialog.svelte";
  import { createCategoryCorrections, type MessageCategory } from "./category-corrections";
  import { refreshCategoryBatches } from "./category-refresh";
  import { acceptCategorySnapshot, clearMessageCategories, initialCategorySnapshot, rejectStaleTaxonomy } from "./category-snapshot";
  import { createReadTracker } from "./read-tracker";
  import { mailFolderRoutes, mailFolders, type MailFolderId } from "./folders";
  import {
    groupEntriesByCategory,
    hasAttachments,
    sampleLabels,
    timeGroup,
    timeGroups,
    type MailLabel,
    type Message,
    type MessageAction,
    type MessageEntry,
  } from "./types";
  import * as Resizable from "$lib/components/ui/resizable";
  import * as Sidebar from "$lib/components/ui/sidebar";
  import { desktopSidebarContentClass, desktopSidebarLabelClass, desktopSidebarRowClass, desktopSidebarWidth } from "$lib/components/ui/sidebar/desktop-sidebar";
  import { Inbox, Send, FileText, Archive, Search, Mail, SquarePen, Star, Trash2, Navigation, Clock, CircleAlert, Settings, ChevronLeft, ChevronRight, ChevronsUpDown, LogOut, ListFilter, Ellipsis, SlidersHorizontal, MailOpen, List, Layers, ArrowDownWideNarrow, ArrowUpNarrowWide, UserRound, Type, RotateCcw, RefreshCw, Columns2, PanelTop, Paperclip, ArrowLeft, Sparkles } from "@lucide/svelte";

  let { folder }: { folder: MailFolderId } = $props();
  const currentFolder = $derived(mailFolders[folder]);
  const folderLabel = $derived(currentFolder.label);

  type Mailbox = { id: string; provider: "google" | "microsoft"; connected: boolean; canModify?: boolean; email?: string | null };
  type ApiMessage = Omit<Message, "receivedAt"> & { receivedAt: string };
  type SessionUser = { name: string; email: string; image?: string | null };
  let user = $state<SessionUser | null>(null);
  let messages = $state<Message[]>([]);
  let mailboxes = $state<Mailbox[]>([]);
  let selectedMailbox = $state("");
  let nextCursor = $state<string | null>(null);
  let paginationError = $state("");
  let loading = $state(false);
  let mailboxStatus = $state("Loading your mailbox…");
  let readerStatus = $state("");
  let readStatus = $state("");
  let bodyLoading = $state(false);
  let refreshStatus = $state("");
  let labels = $state<MailLabel[]>([]);
  let actionPending = $state(false);
  let categoryPending = $state(false);
  let categoryErrors = $state<Record<string, string>>({});
  let categorySnapshot = $state(initialCategorySnapshot());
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
  let aiFilterMailbox = $state<{ id: string; label: string } | null>(null);

  $effect(() => {
    if (aiFilterMailbox && aiFilterMailbox.id !== selectedMailbox) aiFilterMailbox = null;
  });

  function categoriesChanged(mailboxId: string, version: number, confirmed: boolean) {
    if (!mounted || selectedMailbox !== mailboxId) return;
    if (version >= categorySnapshot.minimumVersion) {
      categoryRefreshController?.abort();
      categorySnapshot = confirmed
        ? rejectStaleTaxonomy(categorySnapshot, version)
        : { ...categorySnapshot, taxonomy: null, revision: categorySnapshot.revision + 1 };
      messages = clearMessageCategories(messages);
      taxonomyError = "Refreshing mailbox categories.";
    }
    if (loading) refreshPending = true;
    else void loadMessages(undefined, true);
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
    if (!mounted || !selectedMailbox || !categorySnapshot.taxonomy) return;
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
      },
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

  async function loadMessages(cursor?: string, manual = false) {
    if (!mounted || !selectedMailbox || loading || (cursor && cursor !== nextCursor)) return;
    loading = true;
    if (cursor) paginationError = "";
    const activeFolder = folder;
    if (manual) refreshStatus = `Refreshing ${mailFolders[activeFolder].label.toLowerCase()}…`;
    if (!cursor && !messages.length) mailboxStatus = "Loading messages…";
    const mailboxId = selectedMailbox;
    const readSnapshot = readTracker.snapshot();
    const correctionRevision = categoryCorrections.snapshot();
    const taxonomyRevision = categorySnapshot.revision;
    try {
      const params = new URLSearchParams({ limit: "30", folder: activeFolder });
      if (cursor) params.set("cursor", cursor);
      const result = await request<{ messages: ApiMessage[]; nextCursor: string | null; taxonomy: Taxonomy | null }>(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages?${params}`);
      if (!mounted || selectedMailbox !== mailboxId || folder !== activeFolder) return;
      if (cursor && result.nextCursor === cursor) throw new Error("Could not advance to the next page.");
      const snapshot = applyCategorySnapshot(result.taxonomy, taxonomyRevision);
      const snapshotStatus = snapshot.status;
      const loaded = result.messages.map((message) => {
        const summary = {
          ...message,
          category: snapshotStatus === "accepted" ? message.category : undefined,
          unread: readTracker.wasReadSince(mailboxId, message.id, readSnapshot) ? false : message.unread,
          receivedAt: new Date(message.receivedAt),
        };
        return snapshotStatus === "accepted"
          ? categoryCorrections.merge(mailboxId, summary, correctionRevision, categorySnapshot.taxonomy!.version)
          : summary;
      });
      const existing = new Map(messages.map((message) => [message.id, message]));
      const incoming = new Map(loaded.map((message) => [message.id, message]));
      function mergeSummary(previous: Message, summary: Message): Message {
        return {
          ...previous,
          ...summary,
          category: snapshotStatus === "stale" ? previous.category : summary.category,
          senderEmail: summary.senderEmail ?? previous.senderEmail,
          body: summary.body ?? previous.body,
          html: summary.html ?? previous.html,
          to: summary.to ?? previous.to,
          cc: summary.cc ?? previous.cc,
          replyTo: summary.replyTo ?? previous.replyTo,
          attachments: summary.attachments ?? previous.attachments,
        };
      }
      if (cursor) {
        messages = [
          ...messages.map((message) => incoming.has(message.id) ? mergeSummary(message, incoming.get(message.id)!) : message),
          ...[...incoming.values()].filter((message) => !existing.has(message.id)),
        ];
        loadedMore = true;
      } else if (!loadedMore && result.nextCursor === null) {
        messages = [...incoming.values()].map((summary) => {
          const previous = existing.get(summary.id);
          return previous ? mergeSummary(previous, summary) : summary;
        });
        if (focusedMessage && !incoming.has(focusedMessage)) {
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
      mailboxStatus = messages.length ? "" : mailFolders[activeFolder].emptyStatus;
      if (snapshotStatus === "accepted" && (snapshot.changed || !cursor)) {
        refreshMissingCategories(result.messages.map((message) => message.id));
      } else if (snapshotStatus === "stale" && categorySnapshot.taxonomy) {
        refreshMissingCategories();
      }
      if (manual) refreshStatus = `${mailFolders[activeFolder].label} refreshed.`;
    } catch (error) {
      if (!mounted || selectedMailbox !== mailboxId || folder !== activeFolder) return;
      const message = error instanceof Error ? error.message : "Could not load messages.";
      if (cursor) paginationError = `Could not load more messages. ${message}`;
      else if (!messages.length) mailboxStatus = message;
      if (manual) refreshStatus = `Could not refresh ${mailFolders[activeFolder].label.toLowerCase()}. ${message}`;
    } finally {
      loading = false;
      if (mounted && refreshPending && document.visibilityState === "visible") {
        refreshPending = false;
        void loadMessages();
      }
    }
  }

  onMount(() => {
    mounted = true;
    function refreshWhenVisible() {
      if (document.visibilityState !== "visible" || !selectedMailbox) return;
      if (loading) refreshPending = true;
      else {
        refreshPending = false;
        void loadMessages();
      }
    }
    const timer = window.setInterval(refreshWhenVisible, 60_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);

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
        const connected = mailboxes.find((mailbox) => mailbox.connected);
        if (connected) {
          selectedMailbox = connected.id;
          await Promise.all([loadMessages(), loadLabels(connected.id)]);
        }
        else mailboxStatus = mailboxes.length ? "Sign out and sign in again to grant mailbox access." : "No mailboxes are connected yet.";
      } catch (error) {
        if (!mounted) return;
        if (error instanceof ApiError && error.status === 401) await goto("/");
        else mailboxStatus = error instanceof Error ? error.message : "Could not load your mailbox.";
      }
    })();

    return () => {
      mounted = false;
      categoryRefreshController?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  });

  async function handleSignOut() {
    try {
      await signOut();
    } catch {
      // signOut clears the local session even if the server is unavailable.
    } finally {
      user = null;
      await goto("/");
    }
  }

  const filters = {
    all: { label: "All messages", icon: Inbox },
    unread: { label: "Unread", icon: Mail },
    read: { label: "Read", icon: MailOpen },
  };
  const groupingOptions = {
    status: { label: "Read status", icon: Layers },
    time: { label: "Time", icon: Clock },
    none: { label: "None", icon: List },
  };
  const sortOptions = {
    newest: { label: "Newest first", icon: ArrowDownWideNarrow },
    oldest: { label: "Oldest first", icon: ArrowUpNarrowWide },
    sender: { label: "Sender", icon: UserRound },
    subject: { label: "Subject", icon: Type },
  };
  const rowFields = {
    sender: { label: "Sender" },
    attachments: { label: "Attachments", icon: Paperclip },
    time: { label: "Received time", icon: Clock },
  } satisfies Record<string, { label: string; icon?: typeof Paperclip }>;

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
  const showCategorySubgroups = $derived(folder === "inbox" && categorySubgroups);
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

  const entries: MessageEntry[] = $derived(messages.map((message, index) => ({ message, index })));
  const visibleEntries = $derived.by(() => {
    const result = entries.filter(({ message }) =>
      (mailFilter === "all" || message.unread === (mailFilter === "unread")) &&
      (labelFilter.length === 0 || labelFilter.includes(message.label ?? "")) &&
      (!attachmentsOnly || hasAttachments(message))
    );
    if (sortOrder === "oldest" || sortOrder === "newest") {
      const direction = sortOrder === "oldest" ? 1 : -1;
      result.sort((a, b) => direction * (+a.message.receivedAt - +b.message.receivedAt));
    }
    if (sortOrder === "sender" || sortOrder === "subject") {
      const field = sortOrder;
      result.sort((a, b) => a.message[field].localeCompare(b.message[field]));
    }
    return result;
  });

  const visibleGroups = $derived.by(() => {
    const labels = grouping === "time"
      ? (sortOrder === "oldest" ? [...timeGroups].reverse() : timeGroups)
      : grouping === "label"
        ? [...Object.keys(sampleLabels), ...(showCategorySubgroups ? ["Unlabeled"] : [])]
        : ["Unread", "Read"];
    return labels.map((name) => ({
      name,
      entries: visibleEntries.filter(({ message }) => {
        if (grouping === "time") return timeGroup(message.receivedAt) === name;
        if (grouping === "label") return (message.label ?? "Unlabeled") === name;
        return message.unread === (name === "Unread");
      }),
    })).filter((group) => group.entries.length > 0);
  });

  const categoryGroups = $derived(showCategorySubgroups
    ? (grouping === "none" ? [{ name: "", entries: visibleEntries }] : visibleGroups)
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
  const navigationEntries = $derived(showCategorySubgroups
    ? categoryGroups.flatMap((group) => collapsedGroups.has(group.key) ? [] :
      group.categories.flatMap((category) => collapsedGroups.has(category.key) ? [] : category.entries))
    : visibleEntries);

  function clearFilters() {
    mailFilter = "all";
    labelFilter = [];
    attachmentsOnly = false;
  }
  const unreadCount = $derived(messages.filter((message) => message.unread).length);
  const checkedMessages = new SvelteSet<string>();
  function setChecked(subject: string, checked: boolean) {
    if (checked) checkedMessages.add(subject);
    else checkedMessages.delete(subject);
  }

  let searchOpen = $state(false);
  let focusedMessage = $state<string | null>(null);
  let readerRequest = 0;
  const activeMessage = $derived(messages.find((message) => message.id === focusedMessage));
  const activeMessageId = $derived(activeMessage?.id);
  const categoryError = $derived(focusedMessage ? categoryErrors[JSON.stringify([selectedMailbox, focusedMessage])] ?? "" : "");
  const selectedProvider = $derived(mailboxes.find((mailbox) => mailbox.id === selectedMailbox)?.provider);
  let senderPhotos = $state<Record<string, string | null>>({});
  let senderPhotoMailbox = $state("");
  const supportsSenderPhoto = $derived(selectedProvider === "microsoft" || selectedProvider === "google");
  const activeSenderPhoto = $derived(
    supportsSenderPhoto && activeMessageId ? senderPhotos[activeMessageId] ?? null : null
  );
  const activePosition = $derived(navigationEntries.findIndex(({ message }) => message.id === focusedMessage));
  let mailViewerRef: { focusSubject: () => void } | undefined = $state();

  $effect(() => {
    const mailboxId = selectedMailbox;
    if (senderPhotoMailbox === mailboxId) return;
    senderPhotoMailbox = mailboxId;
    senderPhotos = {};
  });

  $effect(() => {
    const mailboxId = selectedMailbox;
    const provider = selectedProvider;
    const canLoadPhoto = provider === "microsoft" || provider === "google";
    if (!mailboxId || !canLoadPhoto || uiSettings.mailListAvatars === "never") return;

    const pending = visibleEntries
      .slice(0, 40)
      .map(({ message }) => message.id)
      .filter((id) => !(id in senderPhotos));
    if (activeMessageId && !(activeMessageId in senderPhotos) && !pending.includes(activeMessageId)) {
      pending.unshift(activeMessageId);
    }
    if (!pending.length) return;

    const controller = new AbortController();
    let active = true;
    const concurrency = 4;
    let cursor = 0;
    let snapshot = { ...senderPhotos };

    async function loadOne(messageId: string) {
      let photo: string | null = null;
      try {
        ({ photo } = await request<{ photo: string | null }>(
          `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/sender-photo`,
          { signal: controller.signal }
        ));
      } catch {
        if (controller.signal.aborted) return;
        photo = null;
      }
      if (!active || selectedMailbox !== mailboxId) return;
      snapshot = { ...snapshot, [messageId]: photo };
      senderPhotos = snapshot;
    }

    async function run() {
      const workers = Array.from({ length: Math.min(concurrency, pending.length) }, async () => {
        while (active && cursor < pending.length) {
          const messageId = pending[cursor++];
          if (!messageId) break;
          await loadOne(messageId);
        }
      });
      await Promise.all(workers);
    }

    void run();
    return () => {
      active = false;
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
    if (index !== -1) document.getElementById(`open-message-${index}`)?.focus();
  }

  async function loadLabels(mailboxId = selectedMailbox) {
    if (!mailboxId) {
      labels = [];
      return;
    }
    try {
      const result = await request<{ labels: MailLabel[] }>(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/labels`);
      if (mounted && selectedMailbox === mailboxId) labels = result.labels;
    } catch {
      if (mounted && selectedMailbox === mailboxId) labels = [];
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
    focusedMessage = null;
    readerRequest++;
    bodyLoading = false;
    readerStatus = "";
    readStatus = "";
    if (fallback && fallback.message.id !== id) focusedMessage = fallback.message.id;
  }

  async function setMessageCategory(category: MessageCategory) {
    const mailboxId = selectedMailbox;
    const messageId = focusedMessage;
    const version = categorySnapshot.taxonomy?.version;
    if (!mailboxId || !messageId || categoryPending || version === undefined || taxonomyError) return;
    const key = JSON.stringify([mailboxId, messageId]);
    categoryPending = true;
    delete categoryErrors[key];
    try {
      const savedCategory = await categoryCorrections.save(mailboxId, messageId, category, version);
      if (mounted && selectedMailbox === mailboxId && categorySnapshot.taxonomy?.version === version) updateMessage(messageId, { category: savedCategory });
    } catch (error) {
      if (mounted && selectedMailbox === mailboxId && error instanceof ApiError && error.status === 409) {
        if (version >= categorySnapshot.minimumVersion) {
          categoryRefreshController?.abort();
          categorySnapshot = rejectStaleTaxonomy(categorySnapshot, version);
          messages = clearMessageCategories(messages);
          taxonomyError = "Categories changed. Refreshing mailbox categories.";
        }
        categoryErrors[key] = "Categories changed. Refreshing; choose a category again.";
        if (loading) refreshPending = true;
        else void loadMessages(undefined, true);
      } else if (mounted) {
        categoryErrors[key] = error instanceof Error ? error.message : "Could not update category.";
      }
    } finally {
      categoryPending = false;
    }
  }

  async function runMessageAction(action: MessageAction, options: { until?: string; labelId?: string } = {}) {
    const messageId = focusedMessage;
    const mailboxId = selectedMailbox;
    if (!messageId || !mailboxId || actionPending) return;
    if (!canModify) {
      readerStatus = "Sign out and sign in again to grant mailbox write access.";
      return;
    }
    actionPending = true;
    readerStatus = "";
    try {
      await request(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}`, {
        method: "PATCH",
        body: JSON.stringify({ action, ...options }),
      });
      if (!mounted || selectedMailbox !== mailboxId || focusedMessage !== messageId) return;
      switch (action) {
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
            updateMessage(messageId, { labelIds: current.filter((label) => label !== options.labelId) });
          }
          break;
        default: {
          const _exhaustive: never = action;
          void _exhaustive;
          break;
        }
      }
    } catch (error) {
      if (mounted && selectedMailbox === mailboxId && focusedMessage === messageId) {
        readerStatus = error instanceof Error ? error.message : "Could not update message.";
      }
    } finally {
      actionPending = false;
    }
  }

  function handleSearchShortcut(event: KeyboardEvent) {
    if (event.key.toLowerCase() !== "k" || (!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey) return;
    event.preventDefault();
    searchOpen = !searchOpen;
  }

  async function markMessageRead(mailboxId: string, messageId: string) {
    if (!mailboxes.find((mailbox) => mailbox.id === mailboxId)?.canModify) {
      if (mounted && selectedMailbox === mailboxId && focusedMessage === messageId) {
        readStatus = "Could not mark this message as read. Sign out and sign in again to grant mailbox write access.";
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
      if (!mounted || selectedMailbox !== mailboxId) return;
      updateMessage(messageId, { unread: false });
      if (focusedMessage === messageId) readStatus = "";
    } catch (error) {
      if (mounted && selectedMailbox === mailboxId && focusedMessage === messageId) {
        const detail = error instanceof ApiError && error.status === 403
          ? " Sign out and sign in again to grant mailbox write access."
          : error instanceof Error ? ` ${error.message}` : "";
        readStatus = `Could not mark this message as read.${detail}`;
      }
    }
  }

  async function revealMessage(index: number) {
    searchOpen = false;
    overlayItem = null;
    const selected = messages[index];
    if (!selected) return;
    focusedMessage = selected.id;
    const requestId = ++readerRequest;
    if (selected && selectedMailbox) {
      const mailboxId = selectedMailbox;
      const correctionRevision = categoryCorrections.snapshot();
      const taxonomyRevision = categorySnapshot.revision;
      bodyLoading = true;
      readerStatus = "";
      readStatus = "";
      try {
        const result = await request<{ message: ApiMessage; taxonomy: Taxonomy | null }>(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(selected.id)}`);
        const currentIndex = messages.findIndex((message) => message.id === selected.id);
        if (mounted && selectedMailbox === mailboxId && currentIndex !== -1) {
          const snapshot = applyCategorySnapshot(result.taxonomy, taxonomyRevision);
          const snapshotStatus = snapshot.status;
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
          if (snapshotStatus === "accepted" && snapshot.changed) refreshMissingCategories([selected.id]);
          else if (snapshotStatus === "stale" && categorySnapshot.taxonomy) refreshMissingCategories();
        }
        if (mounted && requestId === readerRequest && focusedMessage === selected.id && selectedMailbox === mailboxId) {
          bodyLoading = false;
        }
        if (readingSettings.markRead === "opening" && mounted && selectedMailbox === mailboxId && (messages.find((message) => message.id === selected.id)?.unread ?? selected.unread)) {
          void markMessageRead(mailboxId, selected.id);
        }
      } catch (error) {
        if (mounted && requestId === readerRequest && focusedMessage === selected.id && selectedMailbox === mailboxId) {
          bodyLoading = false;
          readerStatus = error instanceof Error ? error.message : "Could not load message.";
        }
      }
    }
    if (!mounted || requestId !== readerRequest || focusedMessage !== selected.id) return;
    await tick();
    if (!mounted || requestId !== readerRequest || focusedMessage !== selected.id) return;
    const currentIndex = messages.findIndex((message) => message.id === selected.id);
    const row = document.getElementById(`message-${currentIndex}`);
    mailViewerRef?.focusSubject();
    row?.scrollIntoView({ block: "nearest" });
  }

  const actions = [
    { label: "Compose", icon: SquarePen },
    { label: "Search", icon: Search },
    { label: "Agent", icon: Navigation },
  ];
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
  const selectedItem = $derived(overlayItem ?? folderLabel);
  const isMailView = $derived(overlayItem === null);

  function openMailboxItem(label: string) {
    if (label === "Search") {
      searchOpen = true;
      return;
    }
    const path = mailFolderRoutes[label];
    if (path) {
      overlayItem = null;
      if (path !== currentFolder.path) void goto(path);
      return;
    }
    overlayItem = label;
  }

  const minWidth = 160;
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
  <header class="flex h-10 shrink-0 items-center gap-1 px-3" data-tauri-drag-region>
    <div class="flex min-w-0 flex-1 items-center gap-2 transition-[padding] duration-200 ease-in-out max-md:pl-48 {sidebarOpen ? 'pl-0' : 'pl-48'}" data-tauri-drag-region>
      {#if isMailView && activeMessage && !splitView}
        <Button variant="ghost" size="sm" onclick={closeMessage}><ArrowLeft /> {folderLabel}</Button>
      {:else}
        {#if isMailView}
          {@const FolderIcon = currentFolder.icon}
          <FolderIcon size={16} class="pointer-events-none shrink-0 text-muted-foreground" />
        {/if}
        <span class="pointer-events-none truncate text-sm font-medium">{selectedItem}</span>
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
        <RefreshCw />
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
          <DropdownMenu.Separator />
          <DropdownMenu.Item disabled={!hasFilters} onSelect={clearFilters}><RotateCcw class="text-muted-foreground" />Clear filters</DropdownMenu.Item>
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
          {#if folder === "inbox"}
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
          <DropdownMenu.CheckboxGroup bind:value={visibleFields}>
            {#each Object.entries(rowFields) as [value, field] (value)}
              <DropdownMenu.CheckboxItem {value}>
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
          </DropdownMenu.CheckboxGroup>
          <DropdownMenu.CheckboxItem
            checked={uiSettings.mailListLabels.checked}
            onCheckedChange={(checked) => uiSettings.mailListLabels.set(checked === true)}
          >Labels</DropdownMenu.CheckboxItem>
          {#if folder === "inbox"}
            <DropdownMenu.Separator />
            <DropdownMenu.Item disabled={!selectedMailbox || !selectedMailboxDetails?.connected} onSelect={() => {
              if (selectedMailboxDetails) aiFilterMailbox = { id: selectedMailboxDetails.id, label: selectedMailboxDetails.email || `${selectedMailboxDetails.provider === "google" ? "Gmail" : "Outlook"} mailbox ${selectedMailboxDetails.id}` };
            }}><Sparkles class="text-muted-foreground" />AI filter</DropdownMenu.Item>
          {/if}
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

{#snippet mailList()}
  <MailList
    {grouping}
    {visibleEntries}
    {visibleGroups}
    {showCategorySubgroups}
    {categoryGroups}
    categories={activeCategories}
    isGroupOpen={(key) => !collapsedGroups.has(key)}
    ongroupopenchange={setGroupOpen}
    {visibleFields}
    focusedMessageId={focusedMessage}
    {senderPhotos}
    isChecked={(subject) => checkedMessages.has(subject)}
    emptyStatus={mailboxStatus}
    listLabel={currentFolder.listLabel}
    {hasFilters}
    {nextCursor}
    {paginationError}
    {loading}
    onclearfilters={clearFilters}
    onloadmore={() => { if (nextCursor) void loadMessages(nextCursor); }}
    onselect={revealMessage}
    oncheckedchange={setChecked}
  />
{/snippet}

{#snippet mailViewer()}
  <MailViewer
    bind:this={mailViewerRef}
    message={activeMessage}
    messageId={focusedMessage}
    mailboxId={selectedMailbox}
    folderLabel={folderLabel}
    senderPhoto={activeSenderPhoto}
    {readerStatus}
    {readStatus}
    {bodyLoading}
    showEmpty={splitView}
    canGoPrevious={activePosition > 0}
    canGoNext={activePosition >= 0 && activePosition < navigationEntries.length - 1}
    {canModify}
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
  />
{/snippet}

<svelte:window onkeydown={handleSearchShortcut} />

<svelte:head><title>{folderLabel} · Mailbit</title></svelte:head>

<Sidebar.Provider
  bind:open={sidebarOpen}
  style="--sidebar-width: {sidebarWidth}px;"
  class={[
    "relative h-svh overflow-hidden",
    "has-data-[variant=inset]:bg-transparent",
    resizing && "[&_[data-slot=sidebar-gap]]:transition-none [&_[data-slot=sidebar-container]]:transition-none",
  ].filter(Boolean).join(" ")}
>
  <Sidebar.Root variant="inset" class="bg-transparent motion-reduce:transition-none">
    <div class="h-8 shrink-0 select-none" data-tauri-drag-region aria-hidden="true"></div>
    <Sidebar.Content class={desktopSidebarContentClass}>
      <Sidebar.Group class="p-0">
        <Sidebar.GroupContent>
          <Sidebar.Menu aria-label="Actions" class="gap-0">
            {#each actions as action (action.label)}
              <Sidebar.MenuItem>
                <Sidebar.MenuButton class={desktopSidebarRowClass} isActive={selectedItem === action.label} aria-pressed={selectedItem === action.label} onclick={() => openMailboxItem(action.label)}>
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
          <Sidebar.Menu class="gap-0">
            <Sidebar.MenuItem>
              <Sidebar.MenuButton isActive={selectedItem === "Inbox"} aria-pressed={selectedItem === "Inbox"} onclick={() => openMailboxItem("Inbox")} class={desktopSidebarRowClass}>
                <Inbox /><span>Inbox</span>
                {#if folder === "inbox"}
                  <span class="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{unreadCount}</span>
                {/if}
              </Sidebar.MenuButton>
            </Sidebar.MenuItem>
            {#each primaryFolders as item (item.label)}
              <Sidebar.MenuItem><Sidebar.MenuButton class={desktopSidebarRowClass} isActive={selectedItem === item.label} aria-pressed={selectedItem === item.label} onclick={() => openMailboxItem(item.label)}><item.icon /><span>{item.label}</span></Sidebar.MenuButton></Sidebar.MenuItem>
            {/each}
          </Sidebar.Menu>
          <Collapsible.Root bind:open={foldersOpen}>
            <Collapsible.Trigger class="my-1 h-8 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2">
              {foldersOpen ? "Show less" : "Show more"}
            </Collapsible.Trigger>
            <Collapsible.Content>
              <Sidebar.Menu class="gap-0">
                {#each secondaryFolders as item (item.label)}
                  <Sidebar.MenuItem><Sidebar.MenuButton class={desktopSidebarRowClass} isActive={selectedItem === item.label} aria-pressed={selectedItem === item.label} onclick={() => openMailboxItem(item.label)}><item.icon /><span>{item.label}</span></Sidebar.MenuButton></Sidebar.MenuItem>
                {/each}
              </Sidebar.Menu>
            </Collapsible.Content>
          </Collapsible.Root>
        </Sidebar.GroupContent>
      </Sidebar.Group>
    </Sidebar.Content>
    <Sidebar.Footer>
      <Sidebar.Menu>
        <Sidebar.MenuItem>
          <Sidebar.MenuButton class={desktopSidebarRowClass}>
            {#snippet child({ props })}
              <a href="/settings" {...props}><Settings /><span>Settings</span></a>
            {/snippet}
          </Sidebar.MenuButton>
        </Sidebar.MenuItem>
        {#if user}
          {@const account = user}
          <Sidebar.MenuItem>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                {#snippet child({ props })}
                  <Sidebar.MenuButton {...props} size="lg" class="gap-2 hover:bg-black/8 dark:hover:bg-white/10" aria-label="Account menu">
                    <Avatar.Root class="size-8 shrink-0" aria-hidden="true">
                      {#if account.image}<Avatar.Image src={account.image} alt="" />{/if}
                      <Avatar.Fallback>{(account.name.trim() || account.email).split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</Avatar.Fallback>
                    </Avatar.Root>
                    <div class="grid min-w-0 flex-1 text-left leading-tight">
                      <span class="truncate font-medium">{account.name || account.email}</span>
                      <span class="truncate text-xs text-muted-foreground">{account.email}</span>
                    </div>
                    <ChevronsUpDown class="ml-auto shrink-0 text-muted-foreground" />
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
                <DropdownMenu.Item onSelect={handleSignOut}><LogOut class="text-muted-foreground" /> Sign out</DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Root>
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
  <Sidebar.Inset class="min-h-0 min-w-0 overflow-hidden border border-border/70 text-foreground md:peer-data-[variant=inset]:mt-0 md:peer-data-[variant=inset]:mb-0 md:peer-data-[variant=inset]:mr-0 md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-0">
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
    {:else}
      <div aria-live="polite" class="grid min-h-0 flex-1 place-content-center gap-1 text-center">
        <h1 class="text-sm font-medium">{selectedItem}</h1>
        <p class="text-xs text-muted-foreground">This view isn’t available yet.</p>
      </div>
    {/if}
  </Sidebar.Inset>
  <div class="fixed top-2 left-[92px] z-20 flex text-muted-foreground">
    <Sidebar.Trigger class="text-muted-foreground aria-expanded:bg-transparent aria-expanded:text-muted-foreground" aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"} aria-expanded={sidebarOpen} />
    <Button variant="ghost" size="icon-sm" aria-label="Go back" onclick={() => history.back()}><ChevronLeft /></Button>
    <Button variant="ghost" size="icon-sm" aria-label="Go forward" onclick={() => history.forward()}><ChevronRight /></Button>
  </div>
</Sidebar.Provider>

{#if aiFilterMailbox}
  {#key aiFilterMailbox.id}
    <AiFilterDialog mailboxId={aiFilterMailbox.id} mailboxLabel={aiFilterMailbox.label} onapplied={categoriesChanged} onclose={() => {
      aiFilterMailbox = null;
      void tick().then(() => document.getElementById("display-options")?.focus());
    }} />
  {/key}
{/if}

<Command.Dialog bind:open={searchOpen} title="Search Mailbit" description="Find emails or jump to a mailbox folder.">
  <Command.Input placeholder="Search emails, senders, labels, or folders…" />
  <Command.List>
    <Command.Empty>No results found.</Command.Empty>
    <Command.Group heading="Emails">
      {#each messages as message, index (message.id)}
        <Command.Item
          value={`message-${index}`}
          keywords={[message.sender, message.subject, message.preview, ...(message.label ? [message.label] : []), ...(message.attachments ?? [])]}
          onSelect={() => revealMessage(index)}
        >
          <Mail />
          <div class="min-w-0">
            <div class="truncate">{message.subject}</div>
            <div class="truncate text-xs text-muted-foreground">{message.sender} · {message.label}</div>
          </div>
        </Command.Item>
      {/each}
    </Command.Group>
    <Command.Group heading="Folders">
      {#each [{ label: "Inbox", icon: Inbox }, ...primaryFolders, ...secondaryFolders] as item (item.label)}
        <Command.Item value={item.label} onSelect={() => { openMailboxItem(item.label); searchOpen = false; }}>
          <item.icon />
          <span>{item.label}</span>
        </Command.Item>
      {/each}
    </Command.Group>
  </Command.List>
</Command.Dialog>
