# Publish to a hub

A **hub** is a DMS server that hosts many sites. Anyone can sign up there and get a site of their own at
`https://<name>.<hub>`. This guide takes a static app from a folder on your computer to an address anyone can
open, then updates it and rolls it back. How to write the app itself: [static-apps.md](./static-apps.md).

## 1. Sign up in the browser

```bash
dms signup --hub https://<hub>
```

This prints the hub's sign-up page and, in a terminal, offers to open it. Fill in the form yourself: your
name, your site's name (its address), your email and a password. Neither the CLI nor an agent creates
accounts. An agent's `hub_signup_link` tool gives you the same page.

Your site's address is `https://<your site>.<hub>`. Use it in every step below.

## 2. Sign in from your terminal or your agent

- **Terminal:** `dms login --host https://<your site>.<hub>`. It prints a link and a code. Open the link,
  where you're signed in to your site, and approve. No password is typed in the terminal. The CLI works out
  your site from the address; you don't need `--app`.
- **Agent in a chat app** (Claude.ai, ChatGPT): add a connector with the URL `https://<your site>.<hub>/mcp`
  and approve on your site's page when it opens.
- **Agent on your computer** (the `dms-mcp` server): set `DMS_HOST` to your site's address and use
  `dms_login`, or run `dms login` first: the two share the sign-in.

## 3. Publish

```bash
dms publish ./my-app
```

The folder needs a `dms-app.json` (`{"name": "Notes", "entry": "index.html", "kinds": [...]}`). The command:

1. creates the app on your site if it isn't there yet (named by the manifest's `name`, or `--name`), at
   `/<name>` (or `--base-url`);
2. pushes the folder to the app's **working files**, removing files the folder no longer has;
3. publishes them as **version 1** and prints the version and the app's address.

An agent does the same with `static_app_create`, `static_app_write_file` (or `static_app_push_dir` on your
computer), `static_app_check` and `static_app_publish`.

## 4. Update

Change the files and run `dms publish ./my-app` again: that makes version 2. Until you publish, your changes
are only in the working files and visitors keep the version they had. To look at unpublished changes, run
`dms preview` (or `static_app_preview`): it prints a link to the working files, good for an hour. Anyone with
the link can open it until then, so keep it to yourself.

If a file can't be pushed (a bad name, a refused write), `dms publish` stops and publishes nothing.

## 5. Roll back

```bash
dms releases            # every version, newest first, and which one is live
dms rollback            # the version before the live one
dms rollback 3          # version 3
```

Rolling back only changes which version is live. Nothing is deleted, and your working files stay as they
are. Agents: `static_app_releases` and `static_app_rollback`. Run these in the app's folder, or add
`--name <app>` when your site has more than one app.

## What visitors see

- **Before the first publish:** the working files, as soon as they are written.
- **After it:** the live version. It stays the same until you publish or roll back.
- Each app is served from its own address (e.g. `https://<your site>--notes.…`, depending on the hub), so apps can't read each
  other's stored data. The site page at `https://<your site>.<hub>/<app>` shows it in a frame.

## Email confirmation

When the hub sends email, it asks you to confirm your address after sign-up. Until you do, publishing is held:
`dms publish` pushes your files and then says publishing is on hold. Open the link in the email (check spam),
then publish again. A hub that doesn't send email doesn't hold anything.

## The commands

| Step | CLI | MCP tool |
|---|---|---|
| Sign up | `dms signup --hub <url>` | `hub_signup_link` |
| Sign in | `dms login --host <your site>` | the connector, or `dms_login` |
| Publish | `dms publish [folder] [--name] [--base-url] [--note]` | `static_app_publish { name, note? }` |
| Versions | `dms releases [--name]` | `static_app_releases { name }` |
| Roll back | `dms rollback [version] [--name]` | `static_app_rollback { name, version? }` |
| Preview | `dms preview [--name]` | `static_app_preview { name }` |
