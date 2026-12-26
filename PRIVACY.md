# Privacy Policy — InstaControl

**Effective date:** December 26, 2026  
**Extension:** InstaControl — Video Controls for Instagram  
**Developer:** OTK-98 (https://github.com/OTK-98/instacontrol)

## Summary

**InstaControl does not collect, store on external servers, share, sell, or transmit any personal data, browsing history, or user analytics.**

## What InstaControl Stores Locally

To remember your preferences, InstaControl uses your browser's local extension storage (`chrome.storage.local` / `browser.storage.local`) to save only these non-personal UI settings on your device:

- Whether the extension is enabled or paused
- Preferred skip interval (`3s`, `5s`, `10s`, or `15s`)
- Control bar position (`auto`, `bottom`, or `top`)
- Always-show vs. hover-to-reveal preference
- Keyboard shortcuts toggle
- On-screen indicator (OSD) toggle
- Auto-loop disable toggle
- Preferred volume level (numeric `0.0`–`1.0`)
- Preferred UI language (`auto`, `ar`, or `en`)

These settings never leave your browser and are never sent to the developer or any third party.

## Permissions & Scope

- **`storage`:** Used strictly to save and load the local UI preferences listed above.
- **Content script match (`instagram.com`):** Runs exclusively on `https://www.instagram.com/*`, `https://instagram.com/*`, and `https://m.instagram.com/*` solely to detect HTML5 `<video>` elements and display an isolated Shadow DOM video control bar.
- **Remote code & third-party requests:** InstaControl contains zero remote code, zero tracking scripts, zero ads, and makes zero external network requests.

## Data Deletion

You can reset all saved preferences anytime using the **Reset Defaults** button inside the extension popup, or remove all local data by uninstalling the extension.

## Contact

If you have questions or privacy concerns, please open an issue on GitHub:  
https://github.com/OTK-98/instacontrol/issues

---

*Disclaimer: InstaControl is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Instagram or Meta Platforms, Inc.*
