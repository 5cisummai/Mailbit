<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { ApiError, request } from "$lib/api";
  import { Button } from "$lib/components/ui/button";
  import * as Item from "$lib/components/ui/item";

  const planIds = ["free", "plus", "pro"] as const;
  type Plan = (typeof planIds)[number];
  type Billing = {
    plan: Plan;
    usedMicros: number;
    limitMicros: number;
    resetsAt: string;
    canManage: boolean;
    plans: Record<Plan, { name: string; monthlyPriceCents: number; aiMicros: number }>;
  };

  const lifetime = new AbortController();
  let billing = $state<Billing | null>(null);
  let loading = $state(false);
  let loadError = $state("");
  let actionError = $state("");
  let action = $state<Plan | "portal" | null>(null);
  const ratio = $derived(billing ? Math.max(0, billing.usedMicros / billing.limitMicros) : 0);
  const percent = $derived(Math.min(100, ratio * 100));
  const percentText = $derived(percent > 0 && percent < 1 ? "<1%" : `${Math.floor(percent)}%`);
  const currency = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  const shortCurrency = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  const resetFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

  function usageCost(micros: number) {
    return micros > 0 && micros < 10_000 ? `<${currency.format(0.01)}` : currency.format(micros / 1_000_000);
  }

  async function load() {
    if (loading || lifetime.signal.aborted) return;
    loading = true;
    loadError = "";
    try {
      billing = await request<Billing>("/v1/billing", {
        cache: "no-store",
        signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]),
      });
    } catch {
      if (!lifetime.signal.aborted) loadError = "Could not load your billing information.";
    } finally {
      loading = false;
    }
  }

  async function openBilling(target: "plus" | "pro" | "portal") {
    if (action) return;
    action = target;
    actionError = "";
    const native = isTauri();
    const popup = native ? null : window.open("about:blank", "_blank");
    try {
      if (!native && !popup) throw new Error("Allow popups to open Stripe.");
      if (popup) popup.opener = null;
      let path = target === "portal" ? "portal" : "checkout";
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(30_000)]);
      const result = await request<{ url: string }>(`/v1/billing/${path}`, {
        method: "POST", body: target === "portal" ? undefined : JSON.stringify({ plan: target }), signal,
      }).catch((error) => {
        if (target === "portal" || !(error instanceof ApiError) || error.status !== 409) throw error;
        path = "portal";
        return request<{ url: string }>("/v1/billing/portal", { method: "POST", signal });
      });
      signal.throwIfAborted();
      const url = new URL(result.url);
      const expectedHost = path === "portal" ? "billing.stripe.com" : "checkout.stripe.com";
      if (url.protocol !== "https:" || url.host !== expectedHost || url.username || url.password) {
        throw new Error("The billing link was invalid.");
      }
      if (native) await openUrl(url.href);
      else if (!popup?.closed) popup?.location.replace(url.href);
    } catch (error) {
      popup?.close();
      if (!lifetime.signal.aborted) actionError = error instanceof Error ? error.message : "Could not open billing.";
    } finally {
      action = null;
    }
  }

  onMount(() => {
    void load();
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener("focus", load);
      lifetime.abort();
    };
  });
</script>

<div class="flex flex-col gap-6">
  {#if loadError}
    <div class="flex items-center justify-between gap-3">
      <p role="status" class="text-sm text-muted-foreground">{loadError}</p>
      <Button size="sm" variant="outline" disabled={loading} onclick={load}>Retry</Button>
    </div>
  {:else if !billing}
    <p role="status" class="text-sm text-muted-foreground">Loading billing…</p>
  {/if}

  {#if billing}
    <section aria-labelledby="billing-usage" class="flex flex-col gap-2">
      <h2 id="billing-usage" class="text-sm font-medium text-muted-foreground">AI usage</h2>
      <div class="flex items-center gap-4 rounded-xl bg-card px-4 py-3 text-card-foreground shadow-xs ring-1 ring-foreground/10">
        <div
          class="grid size-12 shrink-0 place-items-center rounded-full p-[3px] text-primary"
          style:background={`conic-gradient(currentColor ${percent}%, var(--muted) 0)`}
          role="meter"
          aria-labelledby="billing-usage"
          aria-valuemin={0}
          aria-valuemax={billing.limitMicros}
          aria-valuenow={Math.min(billing.usedMicros, billing.limitMicros)}
          aria-valuetext={`${usageCost(billing.usedMicros)} of ${currency.format(billing.limitMicros / 1_000_000)} used`}
        >
          <span aria-hidden="true" class="grid size-full place-items-center rounded-full bg-card text-[10px] font-medium tabular-nums text-card-foreground">{percentText}</span>
        </div>
        <div>
          <p class="text-sm font-medium tabular-nums">{usageCost(billing.usedMicros)} of {currency.format(billing.limitMicros / 1_000_000)} used</p>
          <p class="text-xs text-muted-foreground">Resets {resetFormat.format(new Date(billing.resetsAt))}</p>
          {#if ratio >= 1}<p class="text-xs text-muted-foreground">AI features pause when the allowance is used up.</p>{/if}
        </div>
        <Button class="ml-auto" variant="ghost" size="sm" onclick={load} disabled={loading}>Refresh</Button>
      </div>
    </section>

    <section aria-labelledby="billing-plans" class="flex flex-col gap-2">
      <h2 id="billing-plans" class="text-sm font-medium text-muted-foreground">Plans</h2>
      <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
        {#each planIds as plan, index (plan)}
          {@const details = billing.plans[plan]}
          {#if index > 0}<Item.Separator />{/if}
          <Item.Root size="sm" role="listitem" class="rounded-none">
            <Item.Content>
              <Item.Title>{details.name}</Item.Title>
              <Item.Description>{shortCurrency.format(details.monthlyPriceCents / 100)}/month · {shortCurrency.format(details.aiMicros / 1_000_000)} AI allowance</Item.Description>
            </Item.Content>
            <Item.Actions>
              {#if billing.plan === plan}
                <span class="text-xs text-muted-foreground">Current plan</span>
              {:else if billing.plan === "free" && plan !== "free"}
                <Button size="sm" variant="outline" disabled={!!action} onclick={() => openBilling(plan)}>
                  {action === plan ? "Opening…" : `Choose ${details.name}`}
                </Button>
              {/if}
            </Item.Actions>
          </Item.Root>
        {/each}
      </Item.Group>
      {#if billing.canManage || billing.plan !== "free"}
        <Button class="self-end" size="sm" variant="outline" disabled={!!action} onclick={() => openBilling("portal")}>
          {action === "portal" ? "Opening…" : "Manage subscription"}
        </Button>
      {/if}
      {#if actionError}<p class="text-sm text-destructive" role="alert">{actionError}</p>{/if}
    </section>
  {/if}
</div>
