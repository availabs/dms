# LexicalEdit: a switch to leave out the `:` emoji menu

**Initiatives:** [tes_chat_pattern](../../../../../planning/initiatives/tes_chat_pattern.md) · **Status:** built · **Created by:** rdubowsky@albany.edu · **Edited by:** —

## Objective

Let a caller with its own `:` emoji menu turn off the editor's. Chat's composer now has one with every
emoji (dms-template `planning/tessera/tasks/current/chat-emoji.md`). With both mounted, one `:` would
open two menus.

## Change

`emojiPicker: { hide }` on `LexicalEdit` (`ui/components/lexical/editor/index.tsx`, through `UpdateEditor`
to `editor.tsx`), the same shape as the existing `componentPicker.hide` for the `/` menu. Unset (every
caller but chat) renders `EmojiPickerPlugin` as before. About 7 lines.

Not changed: the library's own `:` menu, whose emoji list (`utils/emoji-list.ts`) holds 2 emoji beside
the theme's icons. Page rich text keeps it as it is (owner, 2026-12-17: chat only).

## Testing

- [x] 2026-12-17, headless Chrome with the real components (dms-template's chat harness, in the chat
      task): the chat composer with the switch shows only chat's menu; a `LexicalEdit` without it still
      opens the library's menu on `:gri`.
