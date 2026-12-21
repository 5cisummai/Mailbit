<script lang="ts">
  import { ApiError, request } from "$lib/api";
  import { Badge } from "$lib/components/ui/badge";
  import { Button } from "$lib/components/ui/button";
  import { Input } from "$lib/components/ui/input";
  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
  import { timeZonePreference } from "$lib/settings/time-zone.svelte";
  import { ChevronDown, ListChecks, LoaderCircle, Plus, Trash2 } from "@lucide/svelte";
  import MailEmptyState from "./MailEmptyState.svelte";
  import {
    ACTION_OPTIONS,
    CONDITION_OPTIONS,
    MAX_ACTIONS,
    MAX_CONDITIONS,
    actionLabel,
    availableActionKinds,
    conditionLabel,
    formatRuleDate,
    normalizeActions,
    summarizeAction,
    summarizeCondition,
    summarizeRule,
    type ActionKind,
    type ConditionKind,
    type MailRule,
    type RuleAction,
    type RuleCondition,
    type RuleConfig,
    type RuleRun,
  } from "./rules";

  let {
    mailboxId,
    mailboxEmail = null,
    canModify = true,
  }: {
    mailboxId: string;
    mailboxEmail?: string | null;
    canModify?: boolean;
  } = $props();

  type ConditionDraft = { kind: ConditionKind; value: string };
  type ActionDraft = { kind: ActionKind; category: string };

  let rules = $state.raw<MailRule[]>([]);
  let loading = $state(false);
  let error = $state("");
  let creating = $state(false);
  let formError = $state("");
  let disablingId = $state<string | null>(null);
  let expandedId = $state<string | null>(null);
  let runsByRule = $state.raw<Record<string, RuleRun[]>>({});
  let runsLoadingId = $state<string | null>(null);
  let runsError = $state("");
  let showForm = $state(false);

  let conditions = $state<ConditionDraft[]>([{ kind: "subjectContains", value: "" }]);
  let actions = $state<ActionDraft[]>([{ kind: "email.categorize", category: "" }]);

  const busy = $derived(loading || creating || disablingId !== null);
  const mailboxLabel = $derived(mailboxEmail?.trim() || "this mailbox");

  function blankCondition(): ConditionDraft {
    return { kind: "subjectContains", value: "" };
  }

  function blankAction(kind: ActionKind = "email.categorize"): ActionDraft {
    return { kind, category: "" };
  }

  function resetForm() {
    conditions = [blankCondition()];
    actions = [blankAction()];
    formError = "";
  }

  function rulesPath(id = mailboxId) {
    return `/v1/mailboxes/${encodeURIComponent(id)}/rules`;
  }

  async function loadRules(id: string, signal: AbortSignal, reload = false) {
    if (!id) {
      rules = [];
      error = "";
      loading = false;
      return;
    }
    loading = true;
    error = "";
    try {
      const list = await request<MailRule[]>(rulesPath(id), {
        signal,
        ...(reload ? { cache: "reload" as RequestCache } : {}),
      });
      if (signal.aborted) return;
      rules = Array.isArray(list) ? list : [];
    } catch (cause) {
      if (signal.aborted) return;
      error = cause instanceof ApiError
        ? cause.message
        : cause instanceof Error ? cause.message : "Could not load rules.";
      rules = [];
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  $effect(() => {
    const id = mailboxId;
    const controller = new AbortController();
    void loadRules(id, controller.signal);
    return () => controller.abort();
  });

  function setConditionKind(index: number, kind: string) {
    const option = CONDITION_OPTIONS.find((entry) => entry.value === kind);
    if (!option) return;
    conditions[index] = { ...conditions[index], kind: option.value };
  }

  function setActionKind(index: number, kind: string) {
    const option = ACTION_OPTIONS.find((entry) => entry.value === kind);
    if (!option) return;
    const next = actions.map((action, i) =>
      i === index ? { kind: option.value, category: option.value === "email.categorize" ? action.category : "" } : action,
    );
    actions = normalizeActions(next);
  }

  function addCondition() {
    if (conditions.length >= MAX_CONDITIONS || busy) return;
    conditions = [...conditions, blankCondition()];
  }

  function removeCondition(index: number) {
    if (conditions.length <= 1 || busy) return;
    conditions = conditions.filter((_, i) => i !== index);
  }

  function addAction() {
    if (actions.length >= MAX_ACTIONS || busy) return;
    const available = availableActionKinds(actions.map(({ kind }) => kind));
    const kind = available.find((value) => value !== "email.archive") ?? available[0];
    if (!kind) return;
    actions = normalizeActions([...actions, blankAction(kind)]);
  }

  function removeAction(index: number) {
    if (actions.length <= 1 || busy) return;
    actions = normalizeActions(actions.filter((_, i) => i !== index));
  }

  function buildConfig(): RuleConfig | null {
    const nextConditions: RuleCondition[] = [];
    for (const condition of conditions) {
      const value = condition.value.trim();
      if (!value) {
        formError = "Each condition needs a value.";
        return null;
      }
      nextConditions.push({ kind: condition.kind, value });
    }

    const nextActions: RuleAction[] = [];
    for (const action of normalizeActions(actions)) {
      if (action.kind === "email.categorize") {
        const category = action.category.trim();
        if (!category) {
          formError = "Enter a category name for categorize actions.";
          return null;
        }
        nextActions.push({ kind: "email.categorize", category });
      } else {
        nextActions.push({ kind: action.kind });
      }
    }

    if (!nextConditions.length || !nextActions.length) {
      formError = "Add at least one condition and one action.";
      return null;
    }

    return {
      version: 1,
      trigger: "email.received",
      conditions: nextConditions,
      actions: nextActions,
    };
  }

  async function createRule() {
    if (!mailboxId || creating) return;
    formError = "";
    const config = buildConfig();
    if (!config) return;
    creating = true;
    try {
      await request(rulesPath(), {
        method: "POST",
        body: JSON.stringify(config),
      });
      resetForm();
      showForm = false;
      await loadRules(mailboxId, AbortSignal.timeout(30_000), true);
    } catch (cause) {
      formError = cause instanceof ApiError
        ? cause.message
        : cause instanceof Error ? cause.message : "Could not create rule.";
    } finally {
      creating = false;
    }
  }

  async function disableRule(ruleId: string) {
    if (!mailboxId || disablingId) return;
    disablingId = ruleId;
    error = "";
    try {
      await request(`${rulesPath()}/${encodeURIComponent(ruleId)}`, { method: "DELETE" });
      await loadRules(mailboxId, AbortSignal.timeout(30_000), true);
    } catch (cause) {
      error = cause instanceof ApiError
        ? cause.message
        : cause instanceof Error ? cause.message : "Could not disable rule.";
    } finally {
      disablingId = null;
    }
  }

  async function toggleExpanded(ruleId: string) {
    if (expandedId === ruleId) {
      expandedId = null;
      runsError = "";
      return;
    }
    expandedId = ruleId;
    runsError = "";
    if (runsByRule[ruleId]) return;
    runsLoadingId = ruleId;
    try {
      const runs = await request<RuleRun[]>(
        `${rulesPath()}/${encodeURIComponent(ruleId)}/runs`,
        { signal: AbortSignal.timeout(30_000) },
      );
      runsByRule = { ...runsByRule, [ruleId]: Array.isArray(runs) ? runs : [] };
    } catch (cause) {
      runsError = cause instanceof ApiError
        ? cause.message
        : cause instanceof Error ? cause.message : "Could not load rule runs.";
    } finally {
      runsLoadingId = null;
    }
  }

  function runStatusLabel(status: string) {
    switch (status) {
      case "completed": return "Completed";
      case "failed": return "Failed";
      case "skipped": return "Skipped";
      case "stopped": return "Stopped";
      case "pending": return "Pending";
      case "running": return "Running";
      case "interrupted": return "Interrupted";
      default: return status;
    }
  }
</script>

{#if !mailboxId}
  <MailEmptyState
    icon={ListChecks}
    title="Rules"
    description="Select a mailbox to manage incoming mail rules."
    class="min-h-0 flex-1"
    announce
  />
{:else}
  <div class="flex h-full min-h-0 flex-col bg-background">
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6 sm:p-8">
        <header class="space-y-1">
          <h1 class="text-2xl font-semibold tracking-tight">Rules</h1>
          <p class="text-sm text-muted-foreground">
            Automatically act on new mail for {mailboxLabel}.
          </p>
        </header>

        {#if !canModify}
          <p class="text-sm text-muted-foreground" role="note">
            Mark as read and archive need mailbox modification access. You can still create categorize-only rules.
          </p>
        {/if}

        <section class="space-y-3" aria-label="Create rule">
          <div class="flex items-center justify-between gap-3">
            <h2 class="text-sm font-medium">New rule</h2>
            <Button
              size="sm"
              variant={showForm ? "outline" : "default"}
              disabled={busy}
              onclick={() => {
                showForm = !showForm;
                formError = "";
              }}
            >
              {#if showForm}
                Cancel
              {:else}
                <Plus class="size-4" /> Add rule
              {/if}
            </Button>
          </div>

          {#if showForm}
            <div class="space-y-4 rounded-xl border border-border p-4">
              <div class="space-y-1">
                <p class="text-xs font-medium text-muted-foreground">Trigger</p>
                <p class="text-sm">When an email is received</p>
              </div>

              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-medium text-muted-foreground">Conditions <span class="font-normal">(all must match)</span></p>
                  <Button size="sm" variant="ghost" disabled={busy || conditions.length >= MAX_CONDITIONS} onclick={addCondition}>
                    <Plus class="size-4" /> Add
                  </Button>
                </div>
                {#each conditions as condition, index (index)}
                  <div class="flex flex-wrap items-center gap-2">
                    <Select.Root
                      type="single"
                      value={condition.kind}
                      onValueChange={(value) => setConditionKind(index, value)}
                    >
                      <Select.Trigger size="sm" class="min-w-40 justify-between" disabled={busy} aria-label={`Condition ${index + 1} type`}>
                        {conditionLabel(condition.kind)}
                      </Select.Trigger>
                      <Select.Content>
                        {#each CONDITION_OPTIONS as option (option.value)}
                          <Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
                        {/each}
                      </Select.Content>
                    </Select.Root>
                    <Input
                      class="min-w-40 flex-1"
                      value={condition.value}
                      oninput={(event) => {
                        conditions[index] = { ...conditions[index], value: event.currentTarget.value };
                      }}
                      placeholder={CONDITION_OPTIONS.find((option) => option.value === condition.kind)?.placeholder}
                      maxlength={250}
                      disabled={busy}
                      aria-label={`Condition ${index + 1} value`}
                    />
                    {#if conditions.length > 1}
                      <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={`Remove condition ${index + 1}`} onclick={() => removeCondition(index)}>
                        <Trash2 class="size-4" />
                      </Button>
                    {/if}
                  </div>
                {/each}
              </div>

              <div class="space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-medium text-muted-foreground">Actions <span class="font-normal">(in order)</span></p>
                  <Button size="sm" variant="ghost" disabled={busy || actions.length >= MAX_ACTIONS || availableActionKinds(actions.map(({ kind }) => kind)).length === 0} onclick={addAction}>
                    <Plus class="size-4" /> Add
                  </Button>
                </div>
                {#each actions as action, index (index)}
                  {@const choices = availableActionKinds(actions.map(({ kind }) => kind), index)}
                  <div class="flex flex-wrap items-center gap-2">
                    <Select.Root
                      type="single"
                      value={action.kind}
                      onValueChange={(value) => setActionKind(index, value)}
                    >
                      <Select.Trigger size="sm" class="min-w-40 justify-between" disabled={busy} aria-label={`Action ${index + 1} type`}>
                        {actionLabel(action.kind)}
                      </Select.Trigger>
                      <Select.Content>
                        {#each ACTION_OPTIONS.filter((option) => choices.includes(option.value)) as option (option.value)}
                          <Select.Item value={option.value} label={option.label}>{option.label}</Select.Item>
                        {/each}
                      </Select.Content>
                    </Select.Root>
                    {#if action.kind === "email.categorize"}
                      <Input
                        class="min-w-40 flex-1"
                        value={action.category}
                        oninput={(event) => {
                          actions[index] = { ...actions[index], category: event.currentTarget.value };
                        }}
                        placeholder="Category name"
                        maxlength={250}
                        disabled={busy}
                        aria-label={`Action ${index + 1} category`}
                      />
                    {/if}
                    {#if actions.length > 1}
                      <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={`Remove action ${index + 1}`} onclick={() => removeAction(index)}>
                        <Trash2 class="size-4" />
                      </Button>
                    {/if}
                  </div>
                {/each}
                {#if actions.some(({ kind }) => kind === "email.archive")}
                  <p class="text-xs text-muted-foreground">Archive stays last because moving a message can change its ID.</p>
                {/if}
              </div>

              {#if formError}
                <p class="text-sm text-destructive" role="alert">{formError}</p>
              {/if}

              <div class="flex justify-end">
                <Button size="sm" disabled={busy} onclick={createRule}>
                  {#if creating}
                    <LoaderCircle class="size-4 animate-spin" /> Creating…
                  {:else}
                    Create rule
                  {/if}
                </Button>
              </div>
            </div>
          {/if}
        </section>

        <section class="space-y-3" aria-label="Existing rules">
          <h2 class="text-sm font-medium">Your rules</h2>

          {#if loading && !rules.length}
            <p class="text-sm text-muted-foreground" role="status">Loading rules…</p>
          {:else if error}
            <div class="flex flex-wrap items-center gap-3">
              <p class="text-sm text-destructive" role="alert">{error}</p>
              <Button size="sm" variant="outline" disabled={busy} onclick={() => loadRules(mailboxId, AbortSignal.timeout(30_000), true)}>
                Retry
              </Button>
            </div>
          {:else if !rules.length}
            <MailEmptyState
              icon={ListChecks}
              title="No rules yet"
              description="Create a rule to categorize, mark read, or archive matching mail."
              class="py-10"
              announce
            />
          {:else}
            <Item.Group class="overflow-hidden rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10">
              {#each rules as rule, index (rule.id)}
                {@const config = rule.config}
                {#if index > 0}<Item.Separator />{/if}
                <Item.Root size="sm" class="items-start rounded-none py-3">
                  <Item.Content class="gap-1.5">
                    <div class="flex flex-wrap items-center gap-2">
                      <Item.Title class="text-sm">{summarizeRule(config)}</Item.Title>
                      <Badge variant={rule.enabled ? "secondary" : "outline"}>
                        {rule.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </div>
                    <Item.Description>
                      Created {formatRuleDate(rule.createdAt, timeZonePreference.timeZone)}
                      {#if config.conditions.length > 1 || config.actions.length > 1}
                        · {config.conditions.map(summarizeCondition).join(" · ")} → {config.actions.map(summarizeAction).join(" → ")}
                      {/if}
                    </Item.Description>
                    <div class="pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        class="h-7 px-2 text-xs"
                        disabled={busy && expandedId !== rule.id}
                        aria-expanded={expandedId === rule.id}
                        onclick={() => toggleExpanded(rule.id)}
                      >
                        <ChevronDown class={["size-3.5 transition-transform", expandedId === rule.id && "rotate-180"]} />
                        Recent runs
                      </Button>
                      {#if expandedId === rule.id}
                        <div class="mt-2 space-y-1.5 rounded-md bg-muted/40 px-3 py-2 text-xs">
                          {#if runsLoadingId === rule.id}
                            <p class="text-muted-foreground" role="status">Loading runs…</p>
                          {:else if runsError}
                            <p class="text-destructive" role="alert">{runsError}</p>
                          {:else if !(runsByRule[rule.id]?.length)}
                            <p class="text-muted-foreground">No runs yet.</p>
                          {:else}
                            <ul class="space-y-1">
                              {#each runsByRule[rule.id] as run (run.messageId + run.createdAt)}
                                <li class="flex flex-wrap items-baseline justify-between gap-2">
                                  <span class="font-medium">{runStatusLabel(run.status)}</span>
                                  <span class="text-muted-foreground">
                                    {formatRuleDate(run.createdAt, timeZonePreference.timeZone)}
                                    · {run.messageId}
                                  </span>
                                </li>
                              {/each}
                            </ul>
                          {/if}
                        </div>
                      {/if}
                    </div>
                  </Item.Content>
                  <Item.Actions>
                    {#if rule.enabled}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onclick={() => disableRule(rule.id)}
                      >
                        {#if disablingId === rule.id}
                          <LoaderCircle class="size-4 animate-spin" /> Disabling…
                        {:else}
                          Disable
                        {/if}
                      </Button>
                    {/if}
                  </Item.Actions>
                </Item.Root>
              {/each}
            </Item.Group>
          {/if}
        </section>
      </div>
    </div>
  </div>
{/if}
