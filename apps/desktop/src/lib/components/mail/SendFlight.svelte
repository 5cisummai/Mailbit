<script lang="ts">
  import { Send } from "@lucide/svelte";
  import { onMount } from "svelte";
  let flight = $state<{ x: number; y: number; id: number } | null>(null);
  let nextId = 0;

  function launch(event: Event) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { x, y } = (event as CustomEvent<{ x: number; y: number }>).detail;
    flight = { x, y, id: ++nextId };
  }
  onMount(() => {
    window.addEventListener("mailbit-send-flight", launch);
    return () => window.removeEventListener("mailbit-send-flight", launch);
  });
</script>

{#if flight}
  {#key flight.id}
    <div class="send-flight pointer-events-none fixed z-40 text-primary" style:left="{flight.x}px" style:top="{flight.y}px" aria-hidden="true" onanimationend={() => { flight = null; }}>
      <Send size={24} />
    </div>
  {/key}
{/if}

<style>
  .send-flight {
    animation: send-flight 360ms cubic-bezier(0.35, 0, 0.7, 1) both;
  }

  @keyframes send-flight {
    from { transform: translate(-50%, -50%) scale(0.85); opacity: 0.8; }
    30% { transform: translate(calc(-50% - 9px), calc(-50% + 10px)) rotate(-9deg); opacity: 1; }
    to { transform: translate(calc(-50% + 110px), calc(-50% - 78px)) rotate(8deg) scale(0.55); opacity: 0; }
  }
</style>
