# Asset Rich

A small desktop workspace for organizing an image collection. Browse existing
folders, add tags and favorites, and try optional AI tag suggestions locally
with Ollama or in the cloud with Roboflow. You can also enable experimental
image generation using your own OpenAI API key. The desktop app uses Tauri, Rust, and vanilla
HTML, CSS, and JavaScript. The separate landing page is in [`site/`](site/).

## Project status

Asset Rich is an early development project, not a finished release.
There are no signed installers yet. Development validation so far has been on
macOS; Windows and Linux have not been verified.

The automated tests use synthetic data and mocked API calls. Live OpenAI image
generation and AI review have not yet been verified end to end; access and
billing depend on your OpenAI account. Local Ollama tag suggestions have been
tried on a small set of illustrations and can include incorrect guesses.
Roboflow tag suggestions have been tried on one illustration; model output can
be incomplete or inaccurate.

## Run from source

Install Git, Node.js with npm, Rust, and the
[Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your
operating system, then:

```sh
git clone https://github.com/devrei/assets-builder.git
cd assets-builder
npm ci
npm run tauri dev
```

The gallery works without an API key. Image generation and AI review are off
by default; enable them in Settings to use your own OpenAI API key and a billed
API account.

To build locally, use `npm run tauri build`. Distribution builds may require
platform-specific signing and prerequisites.

## Use

1. Choose an image folder in Library. PNG, JPEG, GIF, and WebP files in that
   folder and its subfolders appear in the gallery. Browse, search filenames
   and tags, filter favorites, and sort by filesystem creation date or name.
   Images whose creation date is unavailable appear last in date sorts.
2. Select an image to view its details on a separate screen and edit its tags
   and favorite status. Files aren't moved, renamed, or edited. Images over
   20 MB are listed but cannot be previewed.
   To suggest tags for one image locally, install and start
   [Ollama](https://ollama.com/), then run `ollama pull lfm3-omni` for the
   default model. To choose another installed image-capable model, enter its
   name in Settings and save it.
   Alternatively, save your own Roboflow API key in Settings and select
   Roboflow as the provider. Select **Suggest tags**, then **Send image** to
   confirm the upload; successful requests use credits and may incur charges.
   Set a different model ID in Settings if desired; it must support images and
   Roboflow's direct LMM inference endpoint, not just Workflows.
   Review or edit the English
   suggestions and save the details. Suggestions can be inaccurate and are
   not saved automatically.
3. Optionally enable OpenAI image generation and review in Settings, then add
   an OpenAI API key and a reusable style guide.
   In the folder view, write a prompt or select a saved one. Prompts are local
   to their folder unless you allow them to be added to other folders; choose
   a shared prompt in another folder and add it before using it there.
4. Generate one image or a batch of five, then review and save selected PNGs
   to the folder selected when generation started. A folder's run history
   shows each prompt, outcome, and links to saved images.
5. Optionally select **Review with AI** on a generated image for feedback and
   a suggested revised prompt. Use the suggestion to load it into the folder
   workspace, where you can edit it before generating again. In Settings, you
   can switch from on-demand review to automatic review of every generated
   image. Reviews are saved in the run history; they do not automatically
   generate new images.

Generated results exist only in the current session until saved. Save any
images you want to keep before generating again or closing the app.
Disabling OpenAI hides its controls without deleting saved prompts, run
history, settings, or the API key. Unsaved results remain in the current
session and become accessible again if OpenAI is re-enabled.
The size buttons add a target to the prompt, not the API's actual output
dimensions. After review, you can optionally resize to that target with
transparent padding; enlarging may reduce quality. The optional filename
context is sent as prompt text and does not change saved filenames.

The prompt and style guide each allow up to 500 Unicode characters; filename
context remains limited to 255. Existing longer saved text is preserved, but
must be shortened before it can be used or saved again. The combined request
can exceed 500 characters because it includes these fields and app-added
instructions. Images are separate inputs. Character limits are not token or
spending limits; Ollama and Roboflow tag requests use fixed prompts.

If macOS reports a Keychain authentication error, unlock the **login**
keychain in Keychain Access and allow Asset Rich access if prompted.
The keychain password is usually your Mac login password, but it can be
different. Restart the app and check Settings again. Do not enter your OpenAI
API key into a macOS password prompt or share either password.

## Language and appearance

The desktop app and landing page support English, Mexican Spanish, Tagalog,
Korean, Hindi, Simplified Chinese (Mandarin), and Japanese, with light and dark
themes. Use the language and theme selectors to switch; each surface saves its
own preferences locally. Desktop preferences are stored in SQLite, while the
landing page uses browser storage.

The desktop app also offers Sage (the default), Neutral gray, and Cool slate
palettes. The palette and light/dark theme can be selected independently.
Image previews have a contrasting frame; this does not change the image files.
The palette selector is not available on the landing page.

Translations were generated with a local AI model and have not been
professionally reviewed. User-provided content is not translated. System
dialogs and technical details from the operating system or API may remain in
their original language.

## Privacy and limitations

Browsing and tagging work offline. Image UUIDs and paths, tags, favorites,
folder path, saved prompts, run history, AI feedback, style guide, and gallery thumbnails are stored in
`library.sqlite3` in the app's local data directory, **not encrypted by the app**.
Each indexed path has a persistent UUID, including images without tags. The
UUID is separate from the UUID used in generated filenames.

The app does not automatically track or relink files moved or renamed outside
it. A newly scanned path receives a new UUID, and its old tags and favorite
status do not follow it. The original record remains at the old path; if a
different file is placed there, it inherits that record's UUID and details.
Close the app and back up the data directory separately from your images. Its
location is determined by [Tauri's app data directory](https://v2.tauri.app/reference/javascript/api/namespacepath/#appdatadir)
and the app identifier `io.github.devrei.assetsbuilder`.
API keys are stored separately in the operating system's credential store;
the app never includes a shared key. Linux requires a working Secret Service.

On first launch, settings and image details from the previous `library.json`
are imported into SQLite in one transaction. The original JSON is left in
place as a backup; later changes are saved only to SQLite. Existing SQLite
libraries are upgraded transactionally, preserving settings, image details
(including records for missing files), and cached thumbnails. Close older app
versions before upgrading and do not use them against the same library.
If an older library is missing its prompt-folder table, the upgrade restores
each saved prompt's original folder. Links to other folders cannot be
recovered if that table is missing; shared prompts can be added there again.
Older saved run images remain in history even if their original result positions
were not recorded.

When you ask for tag suggestions, the selected image is resized and sent
either to Ollama on this computer or, after confirmation, to Roboflow's cloud
API. The default models are `lfm3-omni` for Ollama and `qwen3_5-2b` for
Roboflow; both can be changed in Settings. Roboflow requires your API key and
uses credits for model execution time. Other models may require different
capabilities or produce incompatible responses. Filenames and existing tags are not sent to either
provider. Ollama and its model must be installed separately, and the model
download requires an internet connection. Review Roboflow's
[pricing](https://docs.roboflow.com/deployment/roboflow-cloud/serverless-api/model-pricing)
and your account's billing settings before use.

When you generate, the prompt, size and filename context (if supplied), and
saved style guide are sent to OpenAI using
the `gpt-image-2.5-flare` model. API usage is billed separately and model access
or organization verification may be required. The app does not upload existing
library images. Review the [OpenAI API documentation](https://developers.openai.com/api/docs/guides/image-generation)
and your provider settings before use.

AI review sends the generated image, original prompt, and full generation
request (including any style guide, target size, and filename context) to
OpenAI using `gpt-6-luna`. Each review is an additional billable API call;
automatic review makes one call per generated image. Feedback can be mistaken
and should be reviewed by the user. Review is off until explicitly requested,
unless automatic review is enabled in Settings.

The gallery loads thumbnails in pages and caches them in SQLite. The cache can
grow as more images and folders are viewed. Images are rescanned when the
library is refreshed; search and sorting run on the loaded list, so very large
libraries can still take time. Symlinks are not followed. Tags and favorites
are local to this app, not embedded in image files. AI tag suggestions are
available one image at a time; the app does not provide bulk tagging,
synchronization, image editing, or publishing.

## Develop

```sh
npm test
cargo test --manifest-path src-tauri/Cargo.toml
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
```

After editing the message catalogs, run `npm run build:catalog` to validate and
regenerate the copies bundled with the desktop app and landing page.

Desktop gallery, prompt history, and review rendering live in `src/components/`;
`src/main.js` connects them to app state and Tauri commands. The landing page
keeps browser preference handling in `site/preferences.js`.

Open `site/index.html` to preview the landing page, which links to separate
Technology and FAQ pages. It is a static website, not the desktop app.
Its canonical URLs, social-preview metadata, and `site/sitemap.xml` assume
`site/` is published at `https://devrei.github.io/assets-builder/`; update
them if the address changes. Social previews use the English metadata and
`site/social-preview.png`. Its editable source is `site/social-preview.svg`;
regenerate the PNG with `rsvg-convert -o site/social-preview.png site/social-preview.svg`.

## Contributing

Bug reports and suggestions are welcome in
[GitHub Issues](https://github.com/devrei/assets-builder/issues). Include your
operating system, steps to reproduce, and any relevant error message. Remove
API keys, private prompts, file paths, and other sensitive information before
sharing logs or screenshots.

## License

MIT; see [LICENSE](LICENSE).
