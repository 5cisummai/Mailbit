<script lang="ts">
  import * as Item from "$lib/components/ui/item";
  import * as Select from "$lib/components/ui/select";
  import { Checkbox } from "$lib/components/ui/checkbox";
  import { remoteImageModes } from "$lib/settings/privacy";
  import { privacySettings } from "$lib/settings/privacy.svelte";
  import { readingSettings } from "$lib/settings/reading.svelte";
  import { mailListAvatarModes, uiSettings } from "$lib/settings/ui.svelte";
</script>

<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title id="remote-images-label">Remote images in messages</Item.Title>
    <Item.Description id="remote-images-description" class="line-clamp-none">
      Remote images can let senders know when you open a message.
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
    <Item.Title id="privacy-avatars-label">Sender avatars</Item.Title>
    <Item.Description id="privacy-avatars-description" class="line-clamp-none">
      Control whether Mailbit loads sender photos.
    </Item.Description>
  </Item.Content>
  <Item.Actions>
    <Select.Root type="single" value={uiSettings.mailListAvatars} onValueChange={uiSettings.setMailListAvatars}>
      <Select.Trigger size="sm" class="min-w-40 justify-between" aria-labelledby="privacy-avatars-label" aria-describedby="privacy-avatars-description">
        {mailListAvatarModes[uiSettings.mailListAvatars]}
      </Select.Trigger>
      <Select.Content>
        {#each Object.entries(mailListAvatarModes) as [value, label] (value)}
          <Select.Item {value} {label}>{label}</Select.Item>
        {/each}
      </Select.Content>
    </Select.Root>
  </Item.Actions>
</Item.Root>
<Item.Separator />
<Item.Root size="sm" role="listitem" class="rounded-none">
  <Item.Content>
    <Item.Title><label for="privacy-plain-text">Read as plain text</label></Item.Title>
    <Item.Description id="privacy-plain-text-description">Hide formatting and remote images.</Item.Description>
  </Item.Content>
  <Item.Actions>
    <Checkbox id="privacy-plain-text" aria-describedby="privacy-plain-text-description" checked={readingSettings.plainText} onCheckedChange={(checked) => readingSettings.setPlainText(checked === true)} />
  </Item.Actions>
</Item.Root>
