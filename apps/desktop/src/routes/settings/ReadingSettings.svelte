<script lang="ts">
  import { Checkbox } from "$lib/components/ui/checkbox";
  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
  import { markReadOptions, readingSettings, readingTextSizes } from "$lib/settings/reading.svelte";
</script>

<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title id="reading-size-label">Message text size</Item.Title>
    <Item.Description id="reading-size-description">Adjust the size of message text.</Item.Description>
  </Item.Content>
  <Item.Actions>
    <Select.Root type="single" value={readingSettings.textSize} onValueChange={readingSettings.setTextSize}>
      <Select.Trigger size="sm" class="min-w-32 justify-between" aria-labelledby="reading-size-label" aria-describedby="reading-size-description">
        {readingTextSizes[readingSettings.textSize]}
      </Select.Trigger>
      <Select.Content>
        {#each Object.entries(readingTextSizes) as [value, label] (value)}
          <Select.Item {value} {label}>{label}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title><label for="plain-text-reading">Read as plain text</label></Item.Title>
    <Item.Description id="plain-text-description">Show message text without formatting or remote images.</Item.Description>
  </Item.Content>
  <Item.Actions>
    <Checkbox id="plain-text-reading" aria-describedby="plain-text-description" checked={readingSettings.plainText} onCheckedChange={(checked) => readingSettings.setPlainText(checked === true)} />
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title><label for="conversation-view">Conversation view</label></Item.Title>
    <Item.Description id="conversation-view-description">Show related messages in the reader.</Item.Description>
  </Item.Content>
  <Item.Actions>
    <Checkbox id="conversation-view" aria-describedby="conversation-view-description" checked={readingSettings.conversationView} onCheckedChange={(checked) => readingSettings.setConversationView(checked === true)} />
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title id="mark-read-label">Mark as read</Item.Title>
    <Item.Description id="mark-read-description">Choose when a message is marked as read.</Item.Description>
  </Item.Content>
  <Item.Actions>
    <Select.Root type="single" value={readingSettings.markRead} onValueChange={readingSettings.setMarkRead}>
      <Select.Trigger size="sm" class="min-w-32 justify-between" aria-labelledby="mark-read-label" aria-describedby="mark-read-description">
        {markReadOptions[readingSettings.markRead]}
      </Select.Trigger>
      <Select.Content>
        {#each Object.entries(markReadOptions) as [value, label] (value)}
          <Select.Item {value} {label}>{label}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </Item.Actions>
</Item.Root>
