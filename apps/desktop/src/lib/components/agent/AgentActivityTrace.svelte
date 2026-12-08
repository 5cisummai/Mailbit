<script lang="ts">
  import { Mail, Search, Terminal } from "@lucide/svelte";
  import type { AgentActivity } from "$lib/api";
  import AgentMarkdown from "./AgentMarkdown.svelte";
  import * as Trace from "$lib/components/ui/trace";

  let { items, notes = [], active = false, writing = false, durationMs }: {
    items: AgentActivity[];
    notes?: string[];
    active?: boolean;
    writing?: boolean;
    durationMs?: number;
  } = $props();

  const icons = { code: Terminal, search: Search, read: Mail };
  const labels = {
    code: { running: "Running code", done: "Ran code", error: "Code failed" },
    search: { running: "Searching mail", done: "Searched mail", error: "Search failed" },
    read: { running: "Reading email", done: "Read email", error: "Read failed" },
  };

  function formatDuration(ms: number) {
    const seconds = Math.max(1, Math.round(ms / 1000));
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
</script>

{#snippet details()}
  {#each items as item (item.id)}
    {#if item.action === "reasoning" && item.summary}
      <Trace.Collapsible>
        <Trace.CollapsibleTrigger class="underline-offset-4 hover:underline focus-visible:underline [&>[data-slot=trace-icon]]:hidden">
          <Trace.Line class="text-base" status={item.status === "running" ? "running" : undefined}>
            <Trace.Title>{item.status === "running" ? "Reasoning" : "Reasoning summary"}</Trace.Title>
            {#if item.durationMs !== undefined}
              <Trace.Description>{formatDuration(item.durationMs)}</Trace.Description>
            {/if}
          </Trace.Line>
        </Trace.CollapsibleTrigger>
        <Trace.CollapsibleContent>
          <AgentMarkdown text={item.summary} streaming={item.status === "running"} />
        </Trace.CollapsibleContent>
      </Trace.Collapsible>
    {:else if item.action === "reasoning"}
      <Trace.Line class="text-base" status={item.status === "running" ? "running" : undefined}>
        <Trace.Title>Reasoning</Trace.Title>
        {#if item.durationMs !== undefined}
          <Trace.Description>{formatDuration(item.durationMs)}</Trace.Description>
        {/if}
      </Trace.Line>
    {:else}
      {@const Icon = icons[item.action]}
      {@const label = labels[item.action][item.status]}
      {#snippet toolLine()}
        <Trace.Line class="text-base" status={item.status === "done" ? undefined : item.status}>
          <Trace.Icon><Icon /></Trace.Icon>
          <Trace.Title>{label}</Trace.Title>
          {#if item.count !== undefined}
            <Trace.Description>{item.count} {item.count === 1 ? "match" : "matches"}</Trace.Description>
          {/if}
        </Trace.Line>
      {/snippet}
      {#if item.code !== undefined || item.query !== undefined || item.preview?.length || item.error}
        <Trace.Collapsible>
          <Trace.CollapsibleTrigger>
            {@render toolLine()}
          </Trace.CollapsibleTrigger>
          <Trace.CollapsibleContent>
            <div class="flex min-w-0 flex-col gap-2 text-base">
              {#if item.code !== undefined}
                <pre class="max-h-60 overflow-auto rounded-md border bg-muted px-3 py-2 text-xs text-foreground"><code>{item.code}</code></pre>
              {/if}
              {#if item.query !== undefined}
                <p class="wrap-break-word"><span class="text-foreground">Query:</span> {item.query}</p>
              {/if}
              {#if item.preview?.length}
                <ul class="flex flex-col gap-2">
                  {#each item.preview as email}
                    <li class="min-w-0 wrap-break-word">
                      <p class="text-foreground">{email.subject || "(No subject)"}</p>
                      {#if email.sender}<p class="text-xs">{email.sender}</p>{/if}
                      {#if email.receivedAt}
                        <time class="text-xs" datetime={email.receivedAt}>
                          {new Date(email.receivedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                        </time>
                      {/if}
                      {#if email.snippet}<p class="mt-1 whitespace-pre-wrap break-words text-xs">{email.snippet}</p>{/if}
                    </li>
                  {/each}
                </ul>
                {#if (item.count ?? 0) > item.preview.length}
                  <p class="text-xs">Showing {item.preview.length} of {item.count} matches</p>
                {/if}
              {/if}
              {#if item.error}<p class="text-destructive">{item.error}</p>{/if}
            </div>
          </Trace.CollapsibleContent>
        </Trace.Collapsible>
      {:else}
        {@render toolLine()}
      {/if}
    {/if}
  {/each}
  {#each notes as note}
    <p class="text-base wrap-break-word text-muted-foreground">{note}</p>
  {/each}
{/snippet}

<Trace.Root aria-label="Agent activity" class="gap-1 text-base [&_[data-slot=trace-line]]:text-base">
  {#if durationMs !== undefined}
    <Trace.Collapsible>
      <Trace.CollapsibleTrigger>
        <Trace.Line class="text-base"><Trace.Title>Worked for {formatDuration(durationMs)}</Trace.Title></Trace.Line>
      </Trace.CollapsibleTrigger>
      <Trace.CollapsibleContent>
        <Trace.Root class="gap-1 text-base [&_[data-slot=trace-line]]:text-base">
          {#if !items.length && !notes.length}
            <Trace.Line class="text-base"><Trace.Title>Prepared a reply</Trace.Title></Trace.Line>
          {:else}
            {@render details()}
          {/if}
        </Trace.Root>
      </Trace.CollapsibleContent>
    </Trace.Collapsible>
  {:else}
    {@render details()}
    {#if active && !writing && !items.some(({ status }) => status === "running")}
      <Trace.Line status="running" role="status" class="text-base">
        <Trace.Title class="motion-safe:animate-pulse">Planning next moves</Trace.Title>
      </Trace.Line>
    {/if}
  {/if}
</Trace.Root>
