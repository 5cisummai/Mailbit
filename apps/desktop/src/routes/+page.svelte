<script lang="ts">
  import "@fontsource/libre-baskerville/400.css";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import { Button } from "$lib/components/ui/button";
  import { hasSession, request, signInWithProvider } from "$lib/api";

  let busy = $state(false);
  let message = $state("");
  let cancelable = $state(false);
  let authorization: AbortController | undefined;

  onMount(async () => {
    if (!hasSession()) return;
    try {
      const session = await request<{ user: unknown } | null>("/api/auth/get-session");
      if (session?.user) await goto("/inbox");
    } catch { /* Keep the sign-in form available if the server cannot be reached. */ }
  });

  async function socialSignIn(provider: "google" | "microsoft") {
    busy = true;
    cancelable = true;
    const controller = new AbortController();
    authorization = controller;
    message = "Complete sign-in in your browser.";
    try {
      await signInWithProvider(provider, controller.signal, () => { cancelable = false; });
      await goto("/inbox");
    } catch (error) {
      message = controller.signal.aborted ? "" : error instanceof Error ? error.message : "Sign-in failed.";
    } finally {
      busy = false;
      cancelable = false;
      authorization = undefined;
    }
  }
</script>

<svelte:head><title>Mailbit</title></svelte:head>
<div class="relative grid min-h-screen place-items-center bg-background text-foreground">
  <div class="absolute inset-x-0 top-0 h-[60px] select-none" data-tauri-drag-region aria-hidden="true"></div>
  <main class="w-[min(290px,calc(100vw-48px))] text-center">
    <h1 class="inline-flex items-center gap-3 font-[Libre_Baskerville,Georgia,serif] text-4xl font-normal leading-none tracking-tight"><span aria-hidden="true" class="size-12 shrink-0 bg-current [mask:url(/mailbit-mark.svg)_center/contain_no-repeat]"></span>Mailbit</h1>
    <div class="mt-10 grid gap-3">
      <Button variant="outline" class="h-11 rounded-full" disabled={busy} onclick={() => socialSignIn("microsoft")}>
        <svg viewBox="0 0 23 23" aria-hidden="true">
          <path fill="#f35325" d="M1 1h10v10H1z"/>
          <path fill="#81bc06" d="M12 1h10v10H12z"/>
          <path fill="#05a6f0" d="M1 12h10v10H1z"/>
          <path fill="#ffba08" d="M12 12h10v10H12z"/>
        </svg>
        Sign in with Microsoft
      </Button>
      <Button variant="outline" class="h-11 rounded-full" disabled={busy} onclick={() => socialSignIn("google")}>
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z"/>
          <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4.1 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44z"/>
          <path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7V15.2H5.8a20 20 0 0 0 0 17.6z"/>
          <path fill="#EA4335" d="M24 12.1c3 0 5.6 1 7.7 3l5.8-5.8A19.2 19.2 0 0 0 24 4 20 20 0 0 0 5.8 15.2l6.8 5.3c1.6-4.8 6.1-8.4 11.4-8.4z"/>
        </svg>
        Sign in with Google
      </Button>
    </div>
    {#if message}
      <p class="mt-3 text-xs" class:text-destructive={!busy} role={busy ? "status" : "alert"}>{message}</p>
    {/if}
    {#if cancelable}
      <Button variant="ghost" class="mt-2" onclick={() => { cancelable = false; authorization?.abort(); }}>Cancel</Button>
    {/if}
  </main>
</div>
