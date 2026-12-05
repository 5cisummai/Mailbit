<script lang="ts">
  import { onMount } from "svelte";
  import { isTauri } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { Copy, Minus, Square, X } from "@lucide/svelte";
  import { toast } from "svelte-sonner";

  let visible = $state(false);
  let maximized = $state(false);
  let appWindow: ReturnType<typeof getCurrentWindow> | undefined;

  onMount(() => {
    if (!isTauri() || !/Windows/i.test(navigator.userAgent)) return;

    const currentWindow = getCurrentWindow();
    if (currentWindow.label !== "main") return;

    document.body.classList.add("windows-tauri");
    appWindow = currentWindow;
    visible = true;

    let unlisten: (() => void) | undefined;
    void currentWindow.isMaximized().then((value) => {
      maximized = value;
    }).catch(() => {
      toast.error("Could not check the window size.");
    });
    void currentWindow.onResized(async () => {
      try {
        maximized = await currentWindow.isMaximized();
      } catch {
        toast.error("Could not check the window size.");
      }
    }).then((dispose) => {
      unlisten = dispose;
    }).catch(() => {
      toast.error("Window controls could not be initialized. Restart Mailbit to try again.");
    });

    return () => {
      document.body.classList.remove("windows-tauri");
      unlisten?.();
    };
  });

  async function minimize() {
    try {
      await appWindow?.minimize();
    } catch {
      toast.error("Could not minimize the window.");
    }
  }

  async function toggleMaximize() {
    try {
      await appWindow?.toggleMaximize();
      maximized = await appWindow?.isMaximized() ?? false;
    } catch {
      toast.error("Could not maximize the window.");
    }
  }

  async function close() {
    try {
      await appWindow?.close();
    } catch {
      toast.error("Could not close the window.");
    }
  }
</script>

{#if visible}
  <div class="fixed right-0 top-0 z-[100] flex h-8 select-none">
    <button
      type="button"
      class="grid h-8 w-[46px] place-items-center text-foreground/80 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      aria-label="Minimize window"
      title="Minimize"
      onclick={minimize}
    ><Minus size={14} /></button>
    <button
      type="button"
      class="grid h-8 w-[46px] place-items-center text-foreground/80 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
      aria-label={maximized ? "Restore window" : "Maximize window"}
      title={maximized ? "Restore" : "Maximize"}
      onclick={toggleMaximize}
    >{#if maximized}<Copy size={12} />{:else}<Square size={12} />{/if}</button>
    <button
      type="button"
      class="grid h-8 w-[46px] place-items-center text-foreground/80 transition-colors hover:bg-[#c42b1c] hover:text-white focus-visible:outline-2 focus-visible:outline-ring"
      aria-label="Close window"
      title="Close"
      onclick={close}
    ><X size={14} /></button>
  </div>
{/if}
