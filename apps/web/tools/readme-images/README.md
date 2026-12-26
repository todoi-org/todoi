# README images

Films the pictures in the repository's README (`docs/images`) in the real app, in light and dark: the Board at the top, and the two animations. Run it when the app's looks change, from `apps/web`:

```sh
node tools/readme-images/record.mjs              # everything, a few minutes
node tools/readme-images/record.mjs item         # one of them: board, quick-add or item
```

To film them side by side, give each run a port of its own, such as `RECORD_PORT=3468`.

It needs PostgreSQL (a role that may create databases), [ffmpeg](https://ffmpeg.org), `gif2webp` (from [libwebp](https://developers.google.com/speed/webp/download)) and `npx playwright install chromium`. The app runs on port 3467, with a database and a folder of its own (`todoi_readme_images_3467` and `.tmp/readme-images-3467`), made anew for each take and removed at the end. `PG_URL` names another PostgreSQL than `postgres://localhost:5432`.

- `record.mjs`: starts the app, and tells each story.
- `film.mjs`: the camera. Every frame is a screenshot, with a pointer drawn on top; a real mouse and keyboard do the work.
- `gif.mjs`: turns the frames into a GIF whose main colors stay exact. `record.mjs` saves it as an animated WebP, about half the size.

Look at the result before you commit it, and update the alt texts in the README when a story changes.
