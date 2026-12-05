<script lang="ts">
  import { Badge } from "$lib/components/ui/badge";
  import type { CategoryDefinition } from "$lib/settings/categorization";
  import { messageCategoryLabel } from "./types";
  import { categoryColor } from "./category-colors";

  let { category, categories, fallback }: {
    category?: string;
    categories: CategoryDefinition[];
    fallback?: string;
  } = $props();

  const label = $derived(messageCategoryLabel(category, categories));
  const color = $derived(categoryColor(categories.findIndex((item) => item.id === category)));
</script>

{#if label}
  <Badge class={["border-0", color?.fill, color?.ink]}>{label}</Badge>
{:else if fallback}
  <Badge variant="secondary">{fallback}</Badge>
{/if}
