import { toast } from "svelte-sonner";

const undoSendSeconds = 15;

export function queueSend(submit: () => Promise<void>, restore: () => void, processingLabel = "Sending email…") {
  const id = crypto.randomUUID();
  const deadline = Date.now() + undoSendSeconds * 1000;
  let pending = true;
  function closeNotice() {
    pending = false;
    clearInterval(countdown);
    toast.dismiss(id);
  }
  function undo() {
    if (!pending || Date.now() >= deadline) return;
    clearTimeout(timer);
    closeNotice();
    restore();
  }
  function showNotice() {
    const seconds = Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
    toast("Sending email…", {
      id,
      duration: Infinity,
      dismissible: false,
      action: { label: `Undo email (${seconds})`, onClick: undo },
    });
  }
  const countdown = setInterval(showNotice, 1000);
  const timer = setTimeout(async () => {
    closeNotice();
    const processing = toast.loading(processingLabel);
    try {
      await submit();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send message.", {
        duration: Infinity,
        action: { label: "Open draft", onClick: restore },
      });
    } finally {
      toast.dismiss(processing);
    }
  }, undoSendSeconds * 1000);
  showNotice();
}
