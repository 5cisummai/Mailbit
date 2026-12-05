<script lang="ts">
  import "@fontsource/libre-baskerville/400.css";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { apiOrigin, getSessionToken, hasSession, invalidateMailboxAccounts, request, signOut } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import { authorizeProvider, loadAccounts, type Mailbox, type Provider } from "$lib/settings/accounts";
  import gmailIcon from "../settings/gmail.svg";
  import outlookIcon from "../settings/outlook.svg";
  import AppearancePreview from "./AppearancePreview.svelte";
  import { completeOnboarding, prepareInboxReveal } from "$lib/onboarding";
  import { uiSettings, primaryColorIds, primaryColors } from "$lib/settings/ui.svelte";

  let stage = $state<"loading" | "connect" | "authorizing" | "customize" | "error">("loading");
  let mailboxes = $state<Mailbox[]>([]);
  let message = $state("");
  let finishing = $state(false);
  let userId = "";
  let inboxStatus = $state("");
  let authorization: AbortController | undefined;
  const lifetime = new AbortController();

  async function checkMailboxes() {
    stage = "loading";
    try {
      if (!hasSession()) { await goto("/"); return; }
      const session = await request<{ user: { id: string } } | null>("/api/auth/get-session", { signal: lifetime.signal });
      if (!session?.user) { await goto("/"); return; }
      userId = session.user.id;
      mailboxes = await loadAccounts(request, AbortSignal.any([lifetime.signal, AbortSignal.timeout(30_000)]));
      if (lifetime.signal.aborted) return;
      const connected = mailboxes.find((mailbox) => mailbox.connected);
      if (connected) { startCustomization(connected.id); return; }
      stage = "connect";
    } catch (error) {
      if (lifetime.signal.aborted) return;
      message = error instanceof Error ? error.message : "Could not load your mailboxes.";
      stage = "error";
    }
  }

  function startCustomization(mailboxId: string) {
    stage = "customize";
    inboxStatus = "Loading your inbox…";
    const base = `/v1/mailboxes/${encodeURIComponent(mailboxId)}`;
    void Promise.all([request(`${base}/messages?limit=30&folder=inbox&view=1`), request(`${base}/labels`)])
      .then(() => { if (!lifetime.signal.aborted) inboxStatus = "You can change these anytime in Settings."; })
      .catch(() => { if (!lifetime.signal.aborted) inboxStatus = "Your inbox will load when you continue."; });
  }

  async function finish() {
    if (finishing) return;
    finishing = true;
    completeOnboarding(userId);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    prepareInboxReveal();
    await goto("/inbox");
  }

  function openAuthorizationWindow() {
    if (isTauri()) return { open: openUrl, isClosed: () => false, close: () => {} };
    const popup = window.open("about:blank", "_blank");
    if (!popup) throw new Error("Allow popups for Mailbit to continue.");
    popup.opener = null;
    return {
      async open(url: string) { popup!.location.replace(url); },
      isClosed: () => popup.closed,
      close: () => popup.close(),
    };
  }

  async function connect(provider: Provider, mailboxId?: string) {
    authorization = new AbortController();
    const controller = authorization;
    message = "";
    stage = "authorizing";
    try {
      const id = await authorizeProvider(provider, {
        request, getToken: getSessionToken, apiOrigin, openWindow: openAuthorizationWindow,
        signal: AbortSignal.any([lifetime.signal, controller.signal]),
      }, mailboxId);
      if (lifetime.signal.aborted) return;
      if (!id) { message = "Mailbox connection canceled. Try again when you're ready."; stage = "connect"; return; }
      invalidateMailboxAccounts();
      startCustomization(id);
    } catch (error) {
      if (lifetime.signal.aborted) return;
      message = controller.signal.aborted ? "Mailbox connection canceled." :
        error instanceof Error ? error.message : "Could not connect your mailbox. Try again.";
      stage = "connect";
    } finally {
      authorization = undefined;
    }
  }

  async function leave() {
    try { await signOut(); await goto("/"); }
    catch { message = "Could not sign out. Try again."; }
  }

  onMount(() => {
    void checkMailboxes();
    return () => lifetime.abort();
  });
</script>

<svelte:head><title>Connect your email · Mailbit</title></svelte:head>
<div class="relative grid min-h-screen place-items-center bg-background text-foreground">
  <div class="absolute inset-x-0 top-0 h-[60px] select-none" data-tauri-drag-region aria-hidden="true"></div>
  <main class={stage === "customize" ? "w-[min(960px,calc(100vw-48px))] py-10" : "w-[min(340px,calc(100vw-48px))] text-center"}>
    {#key stage}
      <div class="onboarding-stage" class:leaving={finishing}>
        {#if stage === "loading"}
          <p class="text-sm text-muted-foreground" role="status">Loading your account…</p>
        {:else if stage === "error"}
          <h1 class="text-xl font-medium">Couldn't load your account</h1>
          <p class="mt-2 text-sm text-muted-foreground" role="alert">{message}</p>
          <Button class="mt-6 rounded-full" onclick={checkMailboxes}>Try again</Button>
        {:else if stage === "authorizing"}
          <h1 class="text-xl font-medium">Connect your email</h1>
          <p class="mt-2 text-sm text-muted-foreground" role="status">Finish connecting in your browser.</p>
          <Button variant="outline" class="mt-6 rounded-full" onclick={() => authorization?.abort()}>Cancel</Button>
        {:else if stage === "customize"}
          <div class="mb-6 text-center">
            <h1 class="font-[Libre_Baskerville,Georgia,serif] text-[28px] tracking-[-0.04em]">Make it yours</h1>
          </div>
          <div class="mb-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <fieldset><legend class="mb-2 text-sm font-medium">Appearance</legend><div class="flex gap-1 rounded-lg bg-muted p-1">
              {#each ["system", "light", "dark"] as mode}
                <label class="choice"><input class="sr-only" type="radio" name="appearance" checked={uiSettings.appearance === mode} onchange={() => uiSettings.setAppearance(mode)} /><span>{mode === "system" ? "System" : mode === "light" ? "Light" : "Dark"}</span></label>
              {/each}
            </div></fieldset>
            <fieldset><legend class="mb-2 text-sm font-medium">Density</legend><div class="flex gap-1 rounded-lg bg-muted p-1">
              {#each ["comfortable", "balanced", "compact"] as density}
                <label class="choice"><input class="sr-only" type="radio" name="density" checked={uiSettings.mailListDensity === density} onchange={() => uiSettings.setMailListDensity(density)} /><span>{density === "comfortable" ? "Relaxed" : density === "balanced" ? "Balanced" : "Compact"}</span></label>
              {/each}
            </div></fieldset>
            <fieldset><legend class="mb-2 text-sm font-medium">Reading pane</legend><div class="flex gap-1 rounded-lg bg-muted p-1">
              {#each ["split", "full"] as view}
                <label class="choice"><input class="sr-only" type="radio" name="view" checked={uiSettings.mailListView === view} onchange={() => uiSettings.setMailListView(view)} /><span>{view === "split" ? "Split" : "Full width"}</span></label>
              {/each}
            </div></fieldset>
            <fieldset><legend class="mb-2 text-sm font-medium">Accent color</legend><div class="flex flex-wrap gap-2 py-2">
              {#each primaryColorIds as id}
                <label class="cursor-pointer"><input class="peer sr-only" type="radio" name="color" checked={uiSettings.primaryColor === id} onchange={() => uiSettings.setPrimaryColor(id)} /><span class="block size-5 rounded-full border border-foreground/10 peer-checked:ring-2 peer-checked:ring-foreground peer-checked:ring-offset-2 peer-checked:ring-offset-background peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4" style:background={primaryColors[id].light}></span><span class="sr-only">{primaryColors[id].label}</span></label>
              {/each}
            </div></fieldset>
          </div>
          <AppearancePreview />
          <div class="mt-7 flex flex-wrap items-center justify-between gap-3"><p class="text-xs text-muted-foreground" role="status">{inboxStatus}</p><Button class="rounded-full px-6" disabled={finishing} onclick={finish}>Open inbox</Button></div>
        {:else}
          <h1 class="font-[Libre_Baskerville,Georgia,serif] text-[30px] tracking-[-0.04em]">Welcome to Mailbit</h1>
          <p class="mt-3 text-sm leading-relaxed text-muted-foreground">Connect your email to see your inbox. Mailbit will ask for permission to read, organize, and send email.</p>
          <div class="mt-7 grid gap-3">
            {#each mailboxes.filter((mailbox) => !mailbox.connected) as mailbox (mailbox.id)}
              <Button variant="outline" class="h-11 rounded-full" onclick={() => connect(mailbox.provider, mailbox.id)}>
                <img src={mailbox.provider === "google" ? gmailIcon : outlookIcon} alt="" class="size-4" />
                Reconnect {mailbox.email || (mailbox.provider === "google" ? "Gmail" : "Outlook")}
              </Button>
            {/each}
            <Button variant="outline" class="h-11 rounded-full" onclick={() => connect("google")}><img src={gmailIcon} alt="" class="size-4" />Connect Gmail</Button>
            <Button variant="outline" class="h-11 rounded-full" onclick={() => connect("microsoft")}><img src={outlookIcon} alt="" class="size-4" />Connect Outlook</Button>
          </div>
          {#if message}<p class="mt-3 text-sm text-destructive" role="alert">{message}</p>{/if}
          <Button variant="ghost" class="mt-4" onclick={leave}>Sign out</Button>
        {/if}
      </div>
    {/key}
  </main>
</div>

<style>
  .choice { flex:1; min-width:0; cursor:pointer; text-align:center; }
  .choice span { display:block; white-space:nowrap; border-radius:6px; padding:6px 7px; font-size:12px; color:var(--muted-foreground); }
  .choice input:checked + span { background:var(--background); color:var(--foreground); box-shadow:0 1px 3px #00000014; }
  .choice input:focus-visible + span { outline:2px solid var(--ring); outline-offset:2px; }
  .onboarding-stage { animation: arrive 220ms ease-out both; }
  .onboarding-stage.leaving { animation: leave 350ms cubic-bezier(.4, 0, 1, 1) forwards; pointer-events: none; }
  @keyframes arrive { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes leave { to { opacity: 0; filter: blur(8px); transform: scale(.99); } }
  @media (prefers-reduced-motion: reduce) { .onboarding-stage, .onboarding-stage.leaving { animation: none; } }
</style>
