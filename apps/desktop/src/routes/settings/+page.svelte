<script lang="ts">
  import { goto } from "$app/navigation";
  import { signOut } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Select from "$lib/components/ui/select";
  import { buttonVariants } from "$lib/components/ui/button";
  import { appearanceModes, mailListViews, uiSettings } from "$lib/settings/ui.svelte";
  import { ArrowLeft } from "@lucide/svelte";
</script>

<svelte:head><title>Settings · Mailbit</title></svelte:head>

<main class="min-h-svh bg-background px-6 py-10 text-foreground">
  <div class="mx-auto max-w-xl">
    <a href="/inbox" class={buttonVariants({ variant: "ghost", size: "sm" })}><ArrowLeft /> Back to inbox</a>
    <h1 class="mt-6 text-xl font-semibold">Settings</h1>
    <section class="mt-6 border-t pt-4">
      <Button variant="outline" size="sm" onclick={async () => { try { await signOut(); } catch { /* The local session is cleared even when the server is unavailable. */ } finally { await goto("/"); } }}>Sign out</Button>
    </section>
    <section aria-labelledby="appearance-heading" class="mt-6 border-t pt-4">
      <h2 id="appearance-heading" class="mb-4 text-sm font-medium">Appearance</h2>
      <div class="flex items-center gap-2">
        <span id="theme-label" class="text-xs text-muted-foreground">Theme</span>
        <Select.Root type="single" value={uiSettings.appearance} onValueChange={uiSettings.setAppearance}>
          <Select.Trigger size="sm" aria-labelledby="theme-label">
            {appearanceModes[uiSettings.appearance]}
          </Select.Trigger>
          <Select.Content>
            {#each Object.entries(appearanceModes) as [value, label] (value)}
              <Select.Item {value} {label}>{label}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
    </section>
    <section aria-label="Mail list" class="mt-6 border-t pt-4">
      <h2 class="mb-4 text-sm font-medium">Mail list</h2>
      <div class="flex items-center gap-2">
        <span id="mail-view-label" class="text-xs text-muted-foreground">View</span>
        <Select.Root type="single" value={uiSettings.mailListView} onValueChange={uiSettings.setMailListView}>
          <Select.Trigger size="sm" aria-labelledby="mail-view-label">
            {mailListViews[uiSettings.mailListView]}
          </Select.Trigger>
          <Select.Content>
            {#each Object.entries(mailListViews) as [value, label] (value)}
              <Select.Item {value} {label}>{label}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
    </section>
  </div>
</main>
