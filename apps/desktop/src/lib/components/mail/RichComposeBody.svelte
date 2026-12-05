<script lang="ts">
  import { Editor } from "@tiptap/core";
  import StarterKit from "@tiptap/starter-kit";
  import DOMPurify from "dompurify";
  import { Bold, CircleHelp, Italic, Link, List, ListOrdered, Paperclip, Quote, Underline } from "@lucide/svelte";
  import { onMount } from "svelte";
  import * as Card from "$lib/components/ui/card";
  import { Button } from "$lib/components/ui/button";

  let { initialText, initialHtml, disabled, invalid, onattach, onchange, oninitialtext }: {
    initialText: string;
    initialHtml?: string;
    disabled: boolean;
    invalid: boolean;
    onattach: () => void;
    oninitialtext: (text: string) => void;
    onchange: (text: string, html: string) => void;
  } = $props();

  let element: HTMLDivElement;
  let editor: Editor | undefined = $state.raw();
  let revision = $state(0);
  let linkOpen = $state(false);
  let linkAddress = $state("");
  let linkField: HTMLInputElement | undefined = $state();
  let linkError = $state(false);

  onMount(() => {
    const instance = new Editor({
      element,
      enableInputRules: true,
      extensions: [StarterKit.configure({
        heading: false, code: false, codeBlock: false, horizontalRule: false,
        link: { openOnClick: false, HTMLAttributes: { target: null, rel: null } },
      })],
      content: initialHtml ? DOMPurify.sanitize(initialHtml, {
        ALLOWED_TAGS: ["p", "br", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "blockquote", "a"],
        ALLOWED_ATTR: ["href", "start"],
      }) : {
        type: "doc",
        content: initialText.split("\n").map((line) => ({
          type: "paragraph",
          content: line ? [{ type: "text", text: line }] : [],
        })),
      },
      editorProps: {
        attributes: { role: "textbox", "aria-label": "Message", "aria-multiline": "true" },
      },
      onTransaction: () => { revision++; },
      onUpdate: ({ editor }) => onchange(editor.getText({ blockSeparator: "\n" }), editor.getHTML()),
    });
    editor = instance;
    if (initialHtml) oninitialtext(instance.getText({ blockSeparator: "\n" }));
    return () => instance.destroy();
  });

  $effect(() => {
    editor?.setEditable(!disabled, false);
    editor?.view.dom.setAttribute("aria-invalid", String(invalid));
    if (invalid) editor?.view.dom.setAttribute("aria-describedby", "compose-error");
    else editor?.view.dom.removeAttribute("aria-describedby");
  });

  export function focus(position?: "start") {
    editor?.commands.focus(position);
  }

  const tools = [
    { label: "Bold", icon: Bold, name: "bold", run: (e: Editor) => e.chain().focus().toggleBold().run() },
    { label: "Italic", icon: Italic, name: "italic", run: (e: Editor) => e.chain().focus().toggleItalic().run() },
    { label: "Underline", icon: Underline, name: "underline", run: (e: Editor) => e.chain().focus().toggleUnderline().run() },
    { label: "Bulleted list", icon: List, name: "bulletList", run: (e: Editor) => e.chain().focus().toggleBulletList().run() },
    { label: "Numbered list", icon: ListOrdered, name: "orderedList", run: (e: Editor) => e.chain().focus().toggleOrderedList().run() },
    { label: "Quote", icon: Quote, name: "blockquote", run: (e: Editor) => e.chain().focus().toggleBlockquote().run() },
  ];

  function openLink() {
    linkAddress = editor?.getAttributes("link").href ?? "";
    linkError = false;
    linkOpen = !linkOpen;
  }

  $effect(() => {
    if (linkOpen) linkField?.focus();
  });

  function editLink() {
    if (!editor || disabled) return;
    const href = linkAddress.trim();
    if (href && !/^(https?:\/\/|mailto:)/i.test(href)) {
      linkError = true;
      return;
    }
    linkOpen = false;
    if (!href) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    if (editor.state.selection.empty && !editor.isActive("link")) {
      editor.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
  }
</script>

<Card.Root class="flex-1 gap-0 py-0">
  <Card.Header class="border-b border-border bg-muted/35 px-3 py-2 [.border-b]:pb-2">
    <div role="group" aria-label="Message tools" class="flex flex-wrap items-center gap-1">
      <Button variant="ghost" size="icon-sm" {disabled} aria-label="Attach files" title="Attach files" onclick={onattach}><Paperclip /></Button>
      {#each tools as tool (tool.name)}
        {@const active = (revision >= 0) && (editor?.isActive(tool.name) ?? false)}
        <Button variant={active ? "secondary" : "ghost"} size="icon-sm" disabled={disabled || !editor} aria-label={tool.label} title={tool.label}
          aria-pressed={active} onmousedown={(event) => event.preventDefault()} onclick={() => editor && tool.run(editor)}><tool.icon /></Button>
      {/each}
      <Button variant="ghost" size="icon-sm" disabled={disabled || !editor} aria-label="Edit link" title="Edit link"
        onmousedown={(event) => event.preventDefault()} onclick={openLink} aria-expanded={linkOpen}><Link /></Button>
    </div>
    {#if linkOpen}
      <form class="mt-1 flex flex-wrap items-center gap-2" onsubmit={(event) => { event.preventDefault(); editLink(); }}>
        <input class="rounded-md border bg-background px-2 py-1 text-sm" aria-label="Link address" placeholder="https://"
          bind:this={linkField} bind:value={linkAddress} aria-invalid={linkError} {disabled} />
        <Button type="submit" size="sm" {disabled}>{linkAddress.trim() ? "Apply link" : "Remove link"}</Button>
        <Button type="button" size="sm" variant="ghost" onclick={() => { linkOpen = false; focus(); }}>Cancel</Button>
        {#if linkError}<span role="alert" class="text-sm text-destructive">Enter an HTTP, HTTPS, or mailto address.</span>{/if}
      </form>
    {/if}
    <details class="text-xs text-muted-foreground">
      <summary class="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1 hover:bg-muted">
        <CircleHelp size={14} aria-hidden="true" /> Markdown shortcuts
      </summary>
      <p class="px-2 py-1 leading-6">
        Type <code>**bold**</code> or <code>*italic*</code> to format text.
        Start a line with <code>-</code>, <code>1.</code>, or <code>&gt;</code> and press Space for a list or quote.
      </p>
    </details>
  </Card.Header>
  <Card.Content class="flex-1 px-4 py-3">
    <div bind:this={element} class="compose-editor flex-1 text-sm leading-7"></div>
  </Card.Content>
</Card.Root>

<style>
  .compose-editor :global(.tiptap) { min-height: 240px; outline: none; overflow-wrap: anywhere; }
  .compose-editor :global(.tiptap:focus-visible) { outline: 2px solid var(--ring); border-radius: 4px; }
  .compose-editor :global(.tiptap > p:only-child:has(> br.ProseMirror-trailingBreak)::before) {
    content: "Write your message…";
    color: var(--muted-foreground);
    float: left;
    height: 0;
    pointer-events: none;
  }
  .compose-editor :global(ul), .compose-editor :global(ol) { padding-inline-start: 1.5rem; }
  .compose-editor :global(ul) { list-style: disc; }
  .compose-editor :global(ol) { list-style: decimal; }
  .compose-editor :global(blockquote) {
    margin-block: 0.5rem;
    border-inline-start: 3px solid var(--muted-foreground);
    padding-inline-start: 0.75rem;
    color: var(--muted-foreground);
  }
  .compose-editor :global(a) { text-decoration: underline; }
</style>
