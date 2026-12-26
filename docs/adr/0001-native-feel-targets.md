# Native-feel speed targets

Todoi should feel like an app installed on the computer, not a website. We measure that against four numbers, and every change to the sync engine is judged by them:

| Moment | Target |
| --- | --- |
| View switch | the next frame (16 ms) to a view opened before on this device; 100 ms at most otherwise, once the app is running |
| Your own edit | the next frame, never waiting for the server |
| Return visit | the last-known workspace on screen in under 1 s, before the network answers |
| Change from another device | visible within about 2 s |

Switching views inside the app is the main goal. Switching back to a browser tab that was left open is held to the same view-switch target. These numbers apply in browsers on desktop and mobile, the only platforms we plan for. Looser targets (100 ms for every view switch, about 10 s for other devices' changes) were rejected because they would not feel native.
