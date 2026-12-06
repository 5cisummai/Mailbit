<script lang="ts">
  import { fetchAttachment, messageAttachments } from "$lib/mail-attachments";
  import { request } from "$lib/api";
  import { emailLinkUrl } from "$lib/email-links";
  import { fetchRemoteImage, remoteImageUrl } from "$lib/remote-images";
  import { X } from "@lucide/svelte";
  import { openEmailLink } from "$lib/open-email-link";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  let { html, textScale = 1, autoLoadImages = false, attachmentPath, reusableAttachments = true }: { html: string; textScale?: number; autoLoadImages?: boolean; attachmentPath?: string; reusableAttachments?: boolean } = $props();
  let count = $state(0);
  let status = $state<"blocked" | "loading" | "complete" | "failed">("blocked");
  let dismissed = $state(false);
  let linkError = $state("");
  let loadImages: (() => Promise<void>) | undefined;

  function emailDocument() {
    return `<!doctype html><html lang="en" style="overflow: hidden !important"><head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; img-src blob:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
    <style>:root { color-scheme: light dark; } body { margin: 0; font: 14px/1.6 system-ui, sans-serif; overflow-wrap: anywhere; zoom: ${textScale}; } h2:first-child { margin-top: 0; } a[role="link"] { color: #2563eb; text-decoration: underline; cursor: pointer; }</style>
    </head><body data-mailbit-message style="display: flow-root !important"></body></html>`;
  }

  function renderEmail(frame: HTMLIFrameElement) {
    let observer: ResizeObserver | undefined;
    let pending = 0;
    const lifetime = new AbortController();
    const blobs = new SvelteSet<string>();

    function loadEmail() {
      const doc = frame.contentDocument;
      if (!doc?.body?.hasAttribute("data-mailbit-message")) return;
      frame.removeEventListener("load", loadEmail);
      const body = doc.body;
      const template = doc.createElement("template");
      template.innerHTML = html;
      template.content.querySelectorAll(
        "meta, base, link, script, iframe, frame, object, embed, portal, fencedframe, svg, math, template, audio, video, source, track, input",
      ).forEach((element) => element.remove());
      template.content.querySelectorAll("form").forEach((form) => form.replaceWith(...form.childNodes));

      const targets = new SvelteMap<string, HTMLImageElement[]>();
      const links = new WeakMap<Element, string>();
      const inline = new Map<string, HTMLImageElement[]>();
      for (const element of template.content.querySelectorAll("*")) {
        if (element.localName === "a" && element.namespaceURI === "http://www.w3.org/1999/xhtml") {
          const url = emailLinkUrl(element.getAttribute("href"));
          if (url) links.set(element, url);
        }
        if (element.localName === "img" && element.namespaceURI === "http://www.w3.org/1999/xhtml") {
          const image = element as HTMLImageElement;
          const source = image.getAttribute("src")?.trim();
          if (source && /^cid:/i.test(source)) {
            let cid = source.slice(4);
            try { cid = decodeURIComponent(cid); } catch { /* Keep the original ID. */ }
            const images = inline.get(cid) ?? [];
            images.push(image);
            inline.set(cid, images);
          }
          const url = remoteImageUrl(source);
          if (url) {
            const targetsForUrl = targets.get(url.href) ?? [];
            targetsForUrl.push(image);
            targets.set(url.href, targetsForUrl);
          }
        }
        for (const attribute of Array.from(element.attributes)) {
          if (/^(on|xmlns)/i.test(attribute.name) ||
              /^(?:src|srcset|href|xlink:href|background|poster|ping|action|formaction|attributionsrc|lowsrc|dynsrc|cite|longdesc)$/i.test(attribute.name)) {
            element.removeAttributeNode(attribute);
          }
        }
        if (links.has(element)) {
          element.setAttribute("role", "link");
          element.setAttribute("tabindex", "0");
        }
      }
      body.replaceChildren(template.content);

      if (attachmentPath && inline.size) {
        const path = attachmentPath;
        void messageAttachments(path, lifetime.signal, reusableAttachments).then(async (attachments) => {
          for (const file of attachments) {
            const images = file.contentId ? inline.get(file.contentId) : undefined;
            if (!images || file.kind !== "inline" || file.size > 10 * 1024 * 1024 ||
              !/^image\/(?:png|jpeg|gif|webp|avif)$/i.test(file.mediaType)) continue;
            const response = await fetchAttachment(path, file, lifetime.signal, reusableAttachments);
            const bytes = await response.blob();
            if (lifetime.signal.aborted || bytes.size > 10 * 1024 * 1024) return;
            const url = URL.createObjectURL(bytes.slice(0, bytes.size, file.mediaType));
            blobs.add(url);
            for (const image of images) image.src = url;
          }
        }).catch(() => {});
      }

      function activateLink(event: MouseEvent | KeyboardEvent) {
        if (event.type === "click" || event.type === "auxclick") event.preventDefault();
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const target = event.target as Node | null;
        const element = target?.nodeType === 1 ? target as Element : target?.parentElement;
        const anchor = element?.closest("a");
        const destination = anchor && emailLinkUrl(links.get(anchor) ?? null);
        if (!destination) return;
        if (event.type === "keydown") {
          const keyboardEvent = event as KeyboardEvent;
          if (keyboardEvent.repeat || (keyboardEvent.key !== "Enter" && keyboardEvent.key !== " ")) return;
        } else if (event.type !== "click" || (event as MouseEvent).button !== 0) return;
        event.preventDefault();
        linkError = "";
        void openEmailLink(destination).catch(() => {
          if (!lifetime.signal.aborted) linkError = "Could not open link.";
        });
      }

      const listenerOptions = { capture: true, signal: lifetime.signal };
      doc.addEventListener("click", activateLink, listenerOptions);
      doc.addEventListener("auxclick", activateLink, listenerOptions);
      doc.addEventListener("keydown", activateLink, listenerOptions);
      doc.addEventListener("submit", (event) => event.preventDefault(), listenerOptions);
      count = targets.size;
      status = "blocked";
      dismissed = false;
      loadImages = async () => {
        let loaded = 0;
        if (status === "loading" || status === "complete") return;
        status = "loading";
        const signal = lifetime.signal;
        const urls = [...targets.keys()].filter((url) => !targets.get(url)?.[0].hasAttribute("src"));
        try {
          const { images } = await request<{ images: { url: string; proxyUrl: string }[] }>("/v1/remote-images/sign", {
            method: "POST",
            body: JSON.stringify({ urls }),
            signal,
          });
          if (signal.aborted) return;
          const requested = new SvelteSet(urls);
          await Promise.allSettled(images.map(async ({ url, proxyUrl }) => {
            const proxy = remoteImageUrl(proxyUrl);
            if (!requested.delete(url) || !proxy || targets.has(proxy.href)) return;
            const blob = await fetchRemoteImage(proxyUrl, signal);
            if (!blob || signal.aborted) return;
            const src = URL.createObjectURL(blob);
            blobs.add(src);
            loaded++;
            for (const image of targets.get(url) ?? []) image.src = src;
          }));
          if (!signal.aborted) status = loaded === targets.size ? "complete" : "failed";
        } catch {
          if (!signal.aborted) status = "failed";
        }
      };
      if (autoLoadImages && targets.size) void loadImages();

      function measure() {
        pending = 0;
        frame.style.height = "1px";
        frame.style.height = `${Math.ceil(Math.max(1, body.scrollHeight, body.getBoundingClientRect().bottom))}px`;
      }
      measure();
      observer = new ResizeObserver(() => {
        if (!pending) pending = requestAnimationFrame(measure);
      });
      observer.observe(body, { box: "border-box" });
      observer.observe(frame);
    }

    frame.addEventListener("load", loadEmail);
    frame.srcdoc = emailDocument();
    return () => {
      lifetime.abort();
      for (const src of blobs) URL.revokeObjectURL(src);
      frame.removeEventListener("load", loadEmail);
      observer?.disconnect();
      cancelAnimationFrame(pending);
    };
  }
</script>

{#if linkError}<p role="status" class="mb-4 text-sm">{linkError}</p>{/if}
{#if count && status !== "complete" && !dismissed}
  <div class="mb-4 flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
    <span role="status">
      {status === "loading" ? "Loading remote images…" : status === "failed" ? "Some remote images could not be loaded." : "Remote images are blocked."}
    </span>
    <button class="rounded border px-2 py-1 disabled:opacity-50" type="button" disabled={status === "loading"} onclick={() => loadImages?.()}>
      {status === "failed" ? "Retry remote images" : "Load remote images"}
    </button>
    <button type="button" class="ml-auto rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Dismiss" title="Dismiss" onclick={() => dismissed = true}>
      <X class="size-4" />
    </button>
  </div>
{/if}
<!-- WebKit requires allow-scripts for the parent-owned listeners. The frame CSP forbids email scripts. -->
<iframe title="HTML message body" sandbox="allow-same-origin allow-scripts" class="block h-px w-full border-0" {@attach renderEmail}></iframe>
