# Zyflow website: rules for AI agents

This repository builds zyflow.eu. Whatever lands on `main` goes live. The repository is public: anything you push, on any branch, can be read by anyone.

- Never push to `main` and never merge a pull request. Jakob approves and merges.
- Never commit private notes, partner material, contact details, passwords or keys.

The rest of this file is for **editing the text of existing Journal posts** (zyflow.eu/blog), mostly the Slovenian ones. For other work, follow what the person asks.

## Where the text is

One folder per post: `content/blog/<post>/sl.md` (Slovenian) and `en.md` (English). The part between the two `---` lines holds settings; the article starts after it.

To find a post from its web address, search the `sl.md` files for the last part of the address: `zyflow.eu/sl/blog/polnjenje-e-kolesa-bled` has `slug: polnjenje-e-kolesa-bled`.

## What you may change

Work only on the posts and the language the person names. In that file you may change:

- the article text
- `title` (7 words or fewer)
- `seoTitle`, the title Google shows (60 characters or fewer)
- `description` (one or two sentences, 160 characters or fewer, ends with a full stop)
- `dateUpdated`: set it to today when you change the article

## What you must not change

- `slug`, `translationKey`, `status`, `datePublished`, `author`, `hero`, `sources`, `relatedPosts` and every other setting. A changed `slug` breaks the page's address.
- Photos and any other file, the English version included. If a correction also applies to the English text, say so and let the person decide.
- Link targets: in `[text](/blog/key:something)` you may change the text, never the part in round brackets.
- Lines that start with `:::`. They draw boxes, tables and cards. The text between them is fine to edit; keep the `###` before each question in a `:::faq` block.
- The quote line that starts with `> `, when `hero` uses `images/cover-sl.jpg`. That sentence is also drawn on the cover picture. If the person wants it changed, change it and write "Cover picture needs a new render" in the pull request.

## Facts

- Never add or change a fact on your own: distances, climbs, prices, opening hours, names, dates, laws, fines. Change one only when the person gives you the correct one, and list it in the pull request with their source.
- Never remove "še ni potrjeno" or a similar caveat just to make a sentence smoother. It marks something nobody has checked.
- If a sentence looks wrong or contradicts another one, ask the person. Do not guess.

## Slovenian style

- Informal *ti*, plain and direct, sentence case in headings. Written like a person talks, not translated from English.
- Keep the writer's meaning. When asked to fix grammar, fix grammar; do not rewrite the paragraph.
- No emoji, no exclamation marks, no "najboljši" or similar praise without a reason.
- Use route names, never codes such as D2, G7 or K16.
- Decline place names: "v Šmohorju", not "v kraju Šmohor".
- After every edit, read the whole paragraph again. Look for half sentences, a sentence that repeats the one before it, and wrong word endings.

The full voice guide is section 3 of `content/blog/README.md`.

## Steps

1. Start from the newest version: `git fetch origin`, then a new branch from `origin/main` named `journal-text/<short-topic>`. Several posts can share one branch.
2. The first time only: `npm ci` (needs Node 24).
3. Make the edits. Show the person each changed passage, before and after.
4. Check: `npm run blog:check -- <post>`. Fix every error. Warnings that were there before your edit can stay.
5. Preview:
   - `IMAGE_ENCODE_BUDGET_MIN=0.05 npm run blog:preview` builds the site in under a minute. The setting skips photo conversion, which otherwise takes very long the first time.
   - `npm run serve:headers` shows it. Open `http://127.0.0.1:4173/sl/blog/<slug>` and let the person read the page.
   - Build again after more edits.
6. Look at `git diff --stat origin/main`. It must list only the `sl.md` files the person asked about. Undo anything else you changed.
7. When the person says it is ready, commit, push the branch and open one pull request to `main`. In the description, list the posts, what changed in a line each, and every changed fact with its source.
8. Stop there. Tell the person that Jakob will review it and that it goes live once merged.
