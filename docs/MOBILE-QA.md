# Mobile release checklist

These checks require real Android and iPhone devices; automated DOM tests do not verify keyboard, viewport, gestures, screen-reader behavior, or real networking.

- [ ] Android Chrome and iPhone Safari: sign in, reconnect after an interruption, sign out, and reload.
- [ ] At narrow widths and 200% text zoom, check the drawer, Back gesture, bottom navigation, dialogs, safe areas and keyboard; check for horizontal overflow.
- [ ] With TalkBack / VoiceOver, navigate the drawer, progress indicator, answer controls and confirmation dialogs.
- [ ] Begin a quiz, answer, exit, resume and submit; try slow/offline connections and verify queued scores sync once reconnected. Check timed-exam expiry.
- [ ] Redeem premium access; verify locked and unlocked content with a non-admin account. Check study material viewing and Live Quiz join/reconnect on both devices.
- [ ] Simulate offline then restart the browser and test shell loading; verify API calls and private/premium resources are absent from Cache Storage.

## Privacy limitation requiring follow-up
The service worker now caches only the public app shell, logo and manifest. The existing application still uses localStorage for profile data, quiz progress, question banks, bookmarks and queued scores. Some question-bank or saved-quiz data may include premium content. The shell also contains bundled public questions. This change does **not** meet a policy forbidding all local persistence of personal or premium content; redesign those stores and migrate existing data before claiming that policy is satisfied.

## Language
The current interface is English. A Nepali option needs approved translations, locale-aware formatting, language persistence and accessibility review; do not auto-translate clinical or exam content without review.
