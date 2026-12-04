<script lang="ts">
  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
  import { remoteImageModes } from "$lib/settings/privacy";
  import { privacySettings } from "$lib/settings/privacy.svelte";
</script>

<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title id="remote-images-label">Remote images in messages</Item.Title>
    <Item.Description id="remote-images-description">
      Block images by default or load them through Mailbit's proxy. You can still load blocked images per message.
      A unique image URL can reveal that a message was opened, even through the proxy.
      This preference is stored on this device.
    </Item.Description>
  </Item.Content>
  <Item.Actions>
    <Select.Root type="single" value={privacySettings.remoteImages} onValueChange={privacySettings.setRemoteImages}>
      <Select.Trigger size="sm" class="min-w-40 justify-between" aria-labelledby="remote-images-label" aria-describedby="remote-images-description">
        {remoteImageModes[privacySettings.remoteImages]}
      </Select.Trigger>
      <Select.Content>
        {#each Object.entries(remoteImageModes) as [value, label] (value)}
          <Select.Item {value} {label}>{label}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title>Sender photos</Item.Title>
    <Item.Description>
      Separate from message images, Mailbit may look up Google contact or Microsoft contact and directory photos
      through its server. Choosing Never for mail list avatars stops new lookups; photos already loaded may still
      appear in the reader.
    </Item.Description>
  </Item.Content>
</Item.Root>
