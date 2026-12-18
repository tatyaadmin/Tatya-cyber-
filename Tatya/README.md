# tatya · Website builder

One Cloudflare Worker file serves the website and the secure backend. It installs as an app on Android, iPhone, Windows and Mac (browser menu → Install / Add to Home screen).

## Firebase
The web configuration for `tatya-data-analytics` is built in (`src/firebase-config.json`), so no Firebase variables are needed. A `FIREBASE_API_KEY` or `FIREBASE_PROJECT_ID` variable on the host overrides it, so delete old or wrong ones.
Still required in the Firebase console: enable Email/Password and Google sign-in, add your site's domain to Authorized domains, create Firestore and publish `firestore.rules`. Analytics is not switched on.

## Set up from a phone (about 30 minutes)

### 1. AI keys (server-side only)
Create keys at Google AI Studio (Gemini), console.groq.com (Groq) and openrouter.ai/keys. Add them **only** as host environment variables (table below), never in code, GitHub or chat. Requests go to Gemini first, then Groq, then OpenRouter, automatically and silently. Users never see provider names. Any key you leave out is skipped. Free tiers have daily limits; one website build uses roughly 8 to 12 requests.

### 2. Firebase (console.firebase.google.com → tatya-data-analytics)
1. Authentication → Sign-in method → enable **Email/Password** and **Google**.
2. Firestore Database → Create database.
3. Firestore → Rules → paste `firestore.rules`, replace `you@example.com` with your email, Publish.
   If this project already holds data for another app, **merge** these rules with the existing ones instead of replacing them.
4. Project settings → copy the **Web API Key**.

### 3. Backblaze B2 (optional)
Create a **private** bucket, then an application key limited to that bucket with read and write access.

### 4. Cloudflare
1. dash.cloudflare.com → Workers & Pages → Create → start from "Hello World" → Deploy.
2. Edit code → delete everything → paste all of `dist/worker.js` → Deploy.
   (Alternative: push this folder to GitHub and connect the repository in Workers. Run `npm run build` as the build command.)
3. Worker → Settings → Variables and Secrets. Add:

| Name | Type | Value |
|---|---|---|
| GEMINI_API_KEY | Secret | your Gemini key |
| GROQ_API_KEY | Secret | your Groq key |
| OPENROUTER_API_KEY | Secret | your OpenRouter key |
| GEMINI_MODELS, GROQ_MODELS, OPENROUTER_MODELS | Text | optional, comma-separated model ids, tried in order |
| FIREBASE_API_KEY | Text | Web API Key |
| FIREBASE_PROJECT_ID | Text | tatya-data-analytics |
| FIREBASE_APP_ID | Text | 1:1093650217478:web:0134fbfb78c9519b7aa187 |
| B2_KEY_ID | Secret | |
| B2_APPLICATION_KEY | Secret | |
| B2_BUCKET | Text | your bucket name |
| B2_ENDPOINT | Text | https://s3.ca-east-006.backblazeb2.com |
| ADMIN_EMAILS | Text | your email |

4. Firebase → Authentication → Settings → Authorized domains → add your `....workers.dev` address.
5. Open the address. To become administrator: create your account, Settings → Send email verification, confirm, sign out and in.

## Deploy on Netlify instead
1. Put the whole folder in a GitHub repository, keeping the folder structure.
2. Netlify → Add new project → Import from GitHub. `netlify.toml` sets the build command and publish folder.
3. Project configuration → Environment variables: add the variables from the table above. Mark GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, B2_KEY_ID and B2_APPLICATION_KEY as secret.
4. Redeploy, then add your `....netlify.app` address in Firebase → Authentication → Authorized domains.

Netlify stops a request after 60 seconds, so writing a large file with a slow free model may time out (press Retry), and uploads above about 4.5 MB fail. Cloudflare does not have the 60 second stop.

## Run on a computer (optional)
`cp .env.example .env`, fill it in, then `npm run build && npm start` (Node 20+, no packages to install). The same command works on Render.

## tatya.html
The same website as one file. Opened from your phone storage it shows the public pages. To use accounts from it, enter your Worker address under Settings and add `ALLOWED_ORIGINS=null` to the Worker. Google sign-in does not work from a local file. Using the Worker address directly is recommended.

## What is and is not done
| Area | Status |
|---|---|
| Homepage, categories, six agents, chat, blueprint, approval gate | Built and tested with stand-in services |
| File-by-file website generation, preview, changes, undo, source ZIP | Built and tested with stand-in AI |
| Email/password accounts, per-user isolation, dashboard, admin | Built; tested with stand-in Firebase, **not yet against your live project** |
| Gemini → Groq → OpenRouter automatic failover | Built; 13 failover tests pass with stand-in providers; **not yet run against the live providers** |
| Backblaze upload, backup, signed download | Signing matches AWS's published example; **not yet run against your bucket** |
| Google sign-in, password reset, email verification | Written, **untested** (need live Firebase) |
| Generated server code / databases | Written as files only; never executed by tatya |
| Real payments, Supabase, SQL/MongoDB, direct AI providers, one-click deploy | **Not built**; shown as unavailable in Admin |
| Live updates across devices | Not built; reload to see changes |
| Uploads of images, PDF, Office files | Stored in B2; agents cannot read their contents |
| Stored files | B2 files remain when a project is deleted; remove them in Backblaze |
| Uploads | Pass through the Worker (no bucket CORS setup needed); downloads use signed links |

## Limits
* Rate limiting is per server instance, so it is best-effort.
* Token usage is written with the user's own permission, so treat admin totals as indicative, not billing data.
* Admin view covers the first 12 clients.
* Automated checks do not click through forms or test a server.

## Files in chat
Ask for a file in plain words ("Give me an HTML file", "Create a Python script", "Create a complete website and give me the ZIP"). The agent's reply shows a file card with name, type, size, **Download file** and **Preview** (HTML runs in a sandboxed frame; other types show the code). Several files also get **Download all as ZIP**. Ask "add a footer to it" to change a file you were given; the newest version is used. Questions such as "What is a JSON file?" still get a normal text answer.
Limits: text files only (no images or PDFs), up to 20 files and about 800 KB per reply, and strings that look like secret keys are replaced with `YOUR_API_KEY`. Files live in the conversation, separate from the project's built website. Detection is by wording, so if a request is not recognised, say "give me the file".

## Tests
`npm test` (needs Python with Playwright). External services are replaced by `tests/mock.mjs`, which is never part of the app.
