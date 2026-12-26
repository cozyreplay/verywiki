<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/assets/branding/VeryWikiLogoLight.png">
    <img src="public/assets/branding/VeryWikiLogo.png" alt="VeryWiki logo" width="360">
  </picture>
</p>

<h1 align="center">VeryWiki</h1>

<p align="center">A free, open-source, lightweight wiki that runs on your own computer.<br>
Use it for personal notes, or as a website such as a fan wiki for a game or series.</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#install">Install</a> ·
  <a href="#using-verywiki">Using VeryWiki</a> ·
  <a href="#license">License</a>
</p>

## Features

**Writing**
- Write in Markdown, with a toolbar and a live preview
- Infoboxes beside the article, and captioned mini infoboxes inside it
- Unfinished work is saved as a draft in your browser
- A built-in writing guide

**Reading**
- Search article names and text
- Automatic table of contents
- Click an infobox picture to see it full size
- Dark mode, and adjustable text and infobox sizes

**Managing**
- Two types of wiki: no accounts, or accounts with an admin
- Revision history, with hidden copies of old versions for repairs
- Article locking (Advanced wikis)
- Your own name, bio, logos and contact email
- A reset that backs everything up first
- Updates from GitHub, installed from inside the wiki

**Lightweight**
- No database: each article is a plain text file
- No build step, and only one dependency to install (Express)

## Screenshots

![An article with its table of contents and infobox](screenshots/Screenshot%202026-12-07%20081421.png)

| First-time setup | Home page |
| :---: | :---: |
| ![Setup window asking what kind of wiki to make](screenshots/Screenshot%202026-12-07%20074829.png) | ![Home page with the logo and search box](screenshots/Screenshot%202026-12-07%20074847.png) |
| **Create an article** | **Edit with live preview** |
| ![Empty article editor with its toolbar](screenshots/Screenshot%202026-12-07%20074917.png) | ![Editing the writing guide beside its preview](screenshots/Screenshot%202026-12-07%20074936.png) |
| **Dark mode home page** | **Dark mode article** |
| ![Home page in dark mode](screenshots/Screenshot%202026-12-07%20075002.png) | ![Article page in dark mode](screenshots/Screenshot%202026-12-07%20075039.png) |
| **Settings** | |
| ![Display and wiki settings](screenshots/Screenshot%202026-12-07%20074945.png) | |

## Install

You need [Node.js](https://nodejs.org) 18 or newer.

1. Download VeryWiki, in either of these ways:
   - Get the packaged `VeryWiki.zip` from the [latest release](https://github.com/cozyreplay/verywiki/releases/latest).
   - On the repository page, click **Code**, then **Download ZIP**.
2. Unzip it into a folder of its own.
3. Start it:
   - **Windows:** double-click `start_wiki.bat`.
   - **macOS or Linux:** run `sh start_wiki.sh` in a terminal.
4. Open http://localhost:3000 in your browser.

The first start installs what VeryWiki needs, so it needs the internet that once. Keep the window open while you use the wiki. Closing it stops the wiki.

To start it by hand instead, run these in the VeryWiki folder:

```
npm install
npm start
```

### First-time setup

A setup window asks for the type of wiki, its name, bio, logo and an optional contact email. You can also add a light-colored logo to be shown in dark mode.

## Using VeryWiki

### Types of wiki

| | Simple Wiki | Advanced Wiki |
| --- | --- | --- |
| Accounts | None | Sign up and log in with a username and password |
| Who can write and edit | Anyone who can open the wiki | Logged-in users |
| Locking articles | No | The admin can lock any article |
| Revision history | Edits are listed under the wiki's name | Edits are listed under each editor's username |
| Managed by | Whoever is at the computer running it | The admin account |
| Extra protections | | Limits on password guessing, signups, publishing and editing; stricter cleanup of articles |

You can change the name, bio, logos and contact later in **Settings**. Changing the type of wiki needs a reset.

### Writing articles

Click **Create Page**. The **Writing guide** link on that page explains the article format. Each article is a text file in the `articles` folder. To use your own pictures, put them in `public/assets/images` and refer to them as `/assets/images/name.png`.

### Editing and history

Open an article and click **Edit**. **Save changes** updates the article; its file name stays the same, so links keep working. **History** lists the dates it was edited and who edited it. Earlier versions cannot be viewed on the website. Edits made directly to the files are not listed.

In an Advanced wiki, any logged-in user can edit an article unless the admin has **locked** it, using the button on the article page. Only the admin can edit a locked article.

There is no deleting from the website: remove the file in `articles`.

### Old versions

Before each edit, the old text is copied to `data/old-versions/<article file name>/`, named after the date and time (UTC). To undo an edit or repair vandalism, copy the wanted file into the `articles` folder and give it the article's file name.

Whoever manages the wiki can turn this off with **Keep a hidden copy of old versions** under **Settings**. While it is off, replaced text cannot be recovered. Copies already saved are kept, and can be deleted by hand to free space.

### Sharing with others

Only the computer running VeryWiki can open it, until you tick **Let other devices connect** during setup or under **Settings** on that computer. Your firewall may also ask for permission.

In a shared Simple wiki, anyone who can reach it can publish and edit. Use an Advanced wiki unless you trust everyone who can connect.

**Putting it on the internet:** VeryWiki does not encrypt connections itself. Put it behind a proxy that provides HTTPS, such as [Caddy](https://caddyserver.com), or passwords will travel unprotected. Finish the setup first, and turn on **Let other devices connect**. The proxy must send the `X-Forwarded-For` header, which Caddy does by default.

### Updates

On the computer running VeryWiki, a popup tells whoever manages the wiki when a new release is out. You can also click **Check for updates** under **Settings**, or turn the automatic check off there. **Update now** downloads the release from GitHub and replaces the program files; then close VeryWiki and start it again.

A popup you close with **Later** is not shown again until a newer version is out. **Show example popup**, also under **Settings**, shows what it looks like without installing anything.

The automatic check and the update need the internet. VeryWiki contacts only GitHub, and only for this.

**Coming from 3.5.0 or earlier?** Those versions cannot update themselves. Stop the wiki, download the new `VeryWiki.zip`, unzip it over your VeryWiki folder and start it again. The zip holds no `data` folder and none of your own articles or images, so they stay. Back them up first to be safe.

Your articles, images, accounts and wiki settings are not touched. Replaced files are copied to `backups/update-<version>-<date>/` first, including any changes you made to the program or the writing guide.

### Backups, reset and passwords

- **Back up** the `articles`, `data` and `public/assets/images` folders. `data` holds the accounts, wiki settings, revision histories and old versions.
- **Reset wiki to bare bones**, under **Settings**, removes articles, images, accounts, histories and wiki settings. The writing guide and its pictures stay. A copy is saved in the `backups` folder first. To restore it, stop the wiki and copy the files back.
- **Forgotten passwords** cannot be recovered. A user can sign up again under a new name. If the admin password is lost, stop the wiki, delete `data/wiki.json` and run the setup again with a new admin username.

### Problems

- **"Could not start VeryWiki: ... address already in use":** VeryWiki, or another program, is already using port 3000. Close it and try again.
- **Another device cannot connect:** check that sharing is on and that your firewall allows Node.js.

## License

VeryWiki is released under the [MIT License](LICENSE). The bundled copies of marked and DOMPurify in `public/vendor` keep their own licenses.
