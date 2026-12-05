<script lang="ts">
  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { toast } from "svelte-sonner";
  import { request, signOut } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Dialog from "$lib/components/ui/dialog";
  import * as Item from "$lib/components/ui/item";

  let exporting = $state(false);
  let confirming = $state(false);
  let deleting = $state(false);
  let deleted = $state(false);
  let error = $state("");

  async function exportData() {
    exporting = true;
    try {
      const data = JSON.stringify(await request("/v1/account/export"), null, 2);
      if (isTauri()) {
        if (await invoke<boolean>("save_account_export", { data })) toast.success("Account data saved.");
      } else {
        const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "mailbit-account.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "Could not export account data.");
    } finally {
      exporting = false;
    }
  }

  async function deleteAccount() {
    deleting = true;
    error = "";
    try {
      if (!deleted) {
        await request("/v1/account", { method: "DELETE" });
        deleted = true;
      }
      await signOut();
      await goto(resolve("/"));
      toast.success("Mailbit account deleted.");
    } catch (cause) {
      error = deleted ? "Account deleted. Retry to remove this device’s saved session." :
        cause instanceof Error ? cause.message : "Could not delete your account. Try again.";
    } finally {
      deleting = false;
    }
  }
</script>

<section aria-labelledby="account-data-heading" class="flex flex-col gap-2">
  <h2 id="account-data-heading" class="text-sm font-medium text-muted-foreground">Data</h2>
  <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <Item.Content>
        <Item.Title>Export account data</Item.Title>
        <Item.Description>Download a JSON copy of your Mailbit data.</Item.Description>
      </Item.Content>
      <Item.Actions>
        <Button size="sm" variant="outline" disabled={exporting} onclick={exportData}>{exporting ? "Preparing…" : "Export"}</Button>
      </Item.Actions>
    </Item.Root>
    <Item.Separator />
    <Item.Root size="sm" role="listitem" class="rounded-none">
      <Item.Content><Item.Title>Delete account</Item.Title></Item.Content>
      <Item.Actions>
        <Button size="sm" variant="outline" class="text-destructive hover:text-destructive" disabled={exporting}
          onclick={() => { error = ""; confirming = true; }}>Delete account</Button>
      </Item.Actions>
    </Item.Root>
  </Item.Group>
</section>

<Dialog.Root open={confirming} onOpenChange={(open) => { if (!deleting && !deleted) confirming = open; }}>
  <Dialog.Content showCloseButton={!deleting && !deleted}>
    <Dialog.Header>
      <Dialog.Title>Delete your Mailbit account?</Dialog.Title>
      <Dialog.Description>Your Mailbit data will be permanently deleted. Your email stays in Gmail or Outlook.</Dialog.Description>
    </Dialog.Header>
    {#if error}<p role="alert" class="text-sm text-destructive">{error}</p>{/if}
    <Dialog.Footer>
      {#if !deleted}
        <Button variant="outline" disabled={deleting} onclick={() => { confirming = false; }}>Cancel</Button>
      {/if}
      <Button variant="destructive" disabled={deleting} onclick={deleteAccount}>
        {deleted ? "Finish signing out" : deleting ? "Deleting…" : "Delete account"}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
