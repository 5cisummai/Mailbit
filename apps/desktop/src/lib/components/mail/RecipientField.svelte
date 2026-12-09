<script lang="ts">
  import { X } from "@lucide/svelte";
  import {
    parseAddressToken,
    serializeRecipientChips,
    splitRecipientValue,
    type RecipientChip,
  } from "./compose";
  import { filterCorrespondents, type Correspondent } from "./correspondent-index";

  let {
    id,
    value = $bindable(""),
    inputRef = $bindable<HTMLInputElement | null>(null),
    correspondents = [],
    placeholder = "",
    disabled = false,
    invalid = false,
    describedBy,
    class: className = "",
  }: {
    id: string;
    value?: string;
    inputRef?: HTMLInputElement | null;
    correspondents?: Correspondent[];
    placeholder?: string;
    disabled?: boolean;
    invalid?: boolean;
    describedBy?: string;
    class?: string;
  } = $props();

  let focused = $state(false);
  let highlightIndex = $state(-1);
  let suppressSuggestions = $state(false);

  const parsed = $derived(splitRecipientValue(value));
  const chips = $derived(parsed.chips);
  const draft = $derived(parsed.draft);
  const listId = $derived(`${id}-suggestions`);
  const suggestions = $derived(
    draft.trim().length >= 1
      ? filterCorrespondents(
          correspondents,
          draft,
          chips.map((chip) => chip.email),
        )
      : [],
  );
  const listOpen = $derived(focused && !suppressSuggestions && suggestions.length > 0);

  function bindInputRef(node: HTMLInputElement) {
    inputRef = node;
    return () => {
      if (inputRef === node) inputRef = null;
    };
  }

  function hasEmail(email: string, list: readonly RecipientChip[]) {
    const key = email.toLowerCase();
    return list.some((chip) => chip.email.toLowerCase() === key);
  }

  function withChip(list: readonly RecipientChip[], chip: RecipientChip) {
    if (hasEmail(chip.email, list)) return [...list];
    return [...list, chip];
  }

  function setRecipients(nextChips: readonly RecipientChip[], nextDraft: string) {
    value = serializeRecipientChips(nextChips, nextDraft);
  }

  function tryCommitDraft() {
    const chip = parseAddressToken(draft);
    if (!chip) return false;
    setRecipients(withChip(chips, chip), "");
    highlightIndex = -1;
    return true;
  }

  function selectCorrespondent(person: Correspondent) {
    setRecipients(
      withChip(chips, person.name ? { name: person.name, email: person.email } : { email: person.email }),
      "",
    );
    suppressSuggestions = true;
    highlightIndex = -1;
    inputRef?.focus();
  }

  function focusInput() {
    if (!disabled) inputRef?.focus();
  }

  function handleDraftInput(event: Event) {
    const nextDraft = (event.currentTarget as HTMLInputElement).value;
    suppressSuggestions = false;
    highlightIndex = focused && nextDraft.trim().length >= 1 ? 0 : -1;
    setRecipients(chips, nextDraft);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (disabled) return;

    if (listOpen) {
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          highlightIndex = (highlightIndex + 1) % suggestions.length;
          return;
        case "ArrowUp":
          event.preventDefault();
          highlightIndex = (highlightIndex - 1 + suggestions.length) % suggestions.length;
          return;
        case "Enter":
          if (highlightIndex >= 0 && highlightIndex < suggestions.length) {
            event.preventDefault();
            selectCorrespondent(suggestions[highlightIndex]);
            return;
          }
          break;
        case "Tab":
          if (highlightIndex >= 0 && highlightIndex < suggestions.length) {
            event.preventDefault();
            selectCorrespondent(suggestions[highlightIndex]);
          }
          return;
        case "Escape":
          event.preventDefault();
          suppressSuggestions = true;
          highlightIndex = -1;
          return;
        default:
          break;
      }
    }

    switch (event.key) {
      case "Enter":
      case "Tab":
        if (tryCommitDraft()) event.preventDefault();
        return;
      case ",":
      case ";":
        // Treat separators as commit keys only so they never round-trip into draft text.
        event.preventDefault();
        tryCommitDraft();
        return;
      case "Backspace":
        if (draft === "" && chips.length > 0) {
          event.preventDefault();
          setRecipients(chips.slice(0, -1), "");
        }
        return;
      case "Escape":
        suppressSuggestions = true;
        highlightIndex = -1;
        return;
      default:
        break;
    }
  }

  function handlePaste(event: ClipboardEvent) {
    if (disabled) return;
    const text = event.clipboardData?.getData("text") ?? "";
    if (!text) return;
    event.preventDefault();

    const input = inputRef;
    const start = input?.selectionStart ?? draft.length;
    const end = input?.selectionEnd ?? draft.length;
    const combined = `${draft.slice(0, start)}${text}${draft.slice(end)}`;
    const next = splitRecipientValue(combined);
    let nextChips = chips;
    for (const chip of next.chips) nextChips = withChip(nextChips, chip);
    suppressSuggestions = false;
    highlightIndex = focused && next.draft.trim().length >= 1 ? 0 : -1;
    setRecipients(nextChips, next.draft);
  }

  function handleBlur() {
    focused = false;
    highlightIndex = -1;
    tryCommitDraft();
  }
</script>

<div class={`relative ${className}`}>
  <div
    class="flex min-h-8 w-full flex-wrap items-center gap-1.5 rounded-md border-0 bg-transparent shadow-none focus-within:ring-2 dark:bg-transparent"
    onclick={focusInput}
    role="presentation"
  >
    {#each chips as chip, index (chip.email.toLowerCase())}
      {@const label = chip.name ?? chip.email}
      <span
        class="inline-flex max-w-full items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-sm"
        title={chip.email}
      >
        <span class="truncate">{label}</span>
        <button
          type="button"
          class="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          aria-label={`Remove ${label}`}
          {disabled}
          onclick={(event) => {
            event.stopPropagation();
            setRecipients(
              chips.filter((_, chipIndex) => chipIndex !== index),
              draft,
            );
            focusInput();
          }}
        >
          <X class="size-3" aria-hidden="true" />
        </button>
      </span>
    {/each}
    <input
      {id}
      {@attach bindInputRef}
      value={draft}
      class="h-8 min-w-[8rem] flex-1 border-0 bg-transparent px-0 shadow-none outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
      type="text"
      role="combobox"
      autocomplete="off"
      spellcheck={false}
      {placeholder}
      {disabled}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      aria-autocomplete="list"
      aria-expanded={listOpen}
      aria-controls={listOpen ? listId : undefined}
      aria-activedescendant={listOpen && highlightIndex >= 0 ? `${listId}-${highlightIndex}` : undefined}
      onfocus={() => {
        focused = true;
        highlightIndex = !suppressSuggestions && suggestions.length > 0 ? 0 : -1;
      }}
      onblur={handleBlur}
      oninput={handleDraftInput}
      onkeydown={handleKeydown}
      onpaste={handlePaste}
    />
  </div>

  {#if listOpen}
    <ul
      id={listId}
      role="listbox"
      class="absolute inset-x-0 top-full z-50 mt-1 max-h-48 overflow-y-auto rounded-md border bg-popover py-1 shadow"
    >
      {#each suggestions as person, index (`${person.email.toLowerCase()}-${index}`)}
        <li
          id={`${listId}-${index}`}
          role="option"
          aria-selected={highlightIndex === index}
        >
          <button
            type="button"
            tabindex="-1"
            class={`flex w-full flex-col items-start px-3 py-1.5 text-left text-sm ${highlightIndex === index ? "bg-muted" : ""}`}
            onmousedown={(event) => event.preventDefault()}
            onclick={() => selectCorrespondent(person)}
            onmouseenter={() => {
              highlightIndex = index;
            }}
          >
            <span class="truncate font-medium">{person.name ?? person.email}</span>
            {#if person.name}
              <span class="truncate text-muted-foreground">{person.email}</span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>
