# Run Log

A free, simple website for your running, built from your own Strava data. It shows your totals, a year in review, goals for the year, training charts with every past year for comparison, personal records, your shoes, your all-time totals, a log of your latest 50 runs, and trackers for big goals: a half marathon in every state, the World Marathon Majors, a bucket list, and the races you're planning next.

- **No servers.** It's plain HTML, CSS and JavaScript. Your data sits in one file, `data/activities.js`.
- **Optional auto refresh** every 2 days with GitHub Actions, using your own Strava API app. Your keys live in GitHub's secret store, never in the code.
- **No maps.** It never stores GPS routes or start and end points.
- **Free to host** on GitHub Pages, Netlify, or any web host. It also works when you just open `index.html` on your computer.
- **About 20 minutes to set up.**

It comes with made-up sample data, so you can see how it looks before you add your own.

---

## What you need

- Your **Strava account**.
- **Python 3** to turn your Strava data into the site's data file. Macs and most Linux computers already have it. On Windows, get it from [python.org](https://www.python.org/downloads/).
- A **GitHub account** if you want to put the site online. It's free: [github.com/signup](https://github.com/signup).

---

## Setup

### 1. Make your copy

1. At the top of this page, click the green **Use this template** button, then **Create a new repository**.
2. Name it, for example `running`. Your site will be at `https://<your-github-username>.github.io/running`.
3. Pick **Public** if you want a free GitHub Pages site, then click **Create repository**.
4. Download it to your computer: **Code → Download ZIP**, then unzip it. (Or use `git clone` if you know git.)

### 2. Look at the sample site

Open `index.html` in your web browser. You'll see the site filled with fake runs. Everything you see comes from files in the `data/` folder.

### 3. Add your own activities

Pick **one** of these.

**Option A: your Strava data export (recommended)**

1. On Strava, go to **Settings → My Account → Download or Delete Your Account → Request Your Archive**.
2. Strava emails you a link to a zip file, usually within a few hours. Download it.
3. Unzip it into a folder named `export` inside your project. You should have `export/activities.csv`.
4. Open a terminal in your project folder and run:

   ```bash
   python3 scripts/import_strava_export.py --months 12
   ```

   Leave out `--months 12` to load your whole history. Add `--hide-names` to show "Run" instead of your activity titles. Add `--tz America/New_York` (or your own time zone) if your computer is set to a different one.

5. Reload `index.html`. It now shows your activities.

The export has no personal best list, so the **Records** section hides itself. Everything else fills in. Your shoes show up when your archive includes `shoes.csv`.

**Option B: Claude with the Strava connector**

If you use Claude with the Strava connector turned on, open this folder in Claude Code and ask it to:

1. Use the Strava connector's `list_activities` for the last 12 months, paging until there are no more pages, and save each page as-is to `data/raw/<date>_pageN.json`.
2. Optionally save `get_gear` to `data/raw/gear.json` and your running best efforts to `data/raw/best_efforts.json`.
3. Write `data/raw/meta.json` with `fetched_at` (now) and `coverage_start`.
4. Run `python3 scripts/build_data.py`.

This way also fills in your personal records and shoe mileage. Tell Claude never to save GPS routes or start and end points.

**Option C: auto refresh from the Strava API**

See [Auto refresh every 2 days](#auto-refresh-every-2-days) below. It downloads your last 12 months for you.

**Option D: keep the sample data** while you try things out. You can run `python3 scripts/make_sample_data.py` to get fresh sample data at any time.

### 4. Make it yours

Every file below is plain text. Open it in any text editor, change it, save it and reload the page.

| File | What it's for |
|---|---|
| `data/site.js` | The browser tab title and your Instagram handle. Leave the handle empty to hide it. |
| `photos.js` and `photos/` | Your hero photo at the top, and an optional photo gallery. Put picture files in `photos/` and list them in `photos.js`. |
| `data/states.js` | Half marathons by state. Each race lights up its state on the map. DC counts too. |
| `data/majors.js` | The World Marathon Majors you've finished, plus your bucket list marathons. |
| `data/plan.js` | Races you're planning, shown on a timeline. Mark each one `idea`, `planned` or `booked`. |
| `data/goals.js` | Your goals for the year: miles, a first marathon, a trail run each month, and halves in new states. Progress fills in from your data. |

The sample goal files have made-up races. Replace them with your own, or empty a list (`[]`) to hide that section.

### 5. Put it online with GitHub Pages

1. Upload your changed files to your repository. On GitHub you can drag them onto **Add file → Upload files**, or use `git push`.
2. In your repository, go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Set **Branch** to **main** and the folder to **/ (root)**, then click **Save**.

After a minute or two, your site's address shows at the top of that page.

To update your site later, get a new Strava export (or ask Claude to refresh), run the script again, and upload the new `data/activities.js`. Or set up the auto refresh below.

### 6. Auto refresh every 2 days (optional)

A GitHub Action in `.github/workflows/refresh.yml` can download your latest Strava data every other day, rebuild `data/activities.js`, and commit it. GitHub Pages then updates your site. It does nothing until you add the three secrets below.

1. **Make a Strava API app.** Go to [strava.com/settings/api](https://www.strava.com/settings/api). Give it any name and website, and set **Authorization Callback Domain** to `localhost`. Note the **Client ID** and **Client Secret**.
2. **Get a refresh token, one time.** On your computer, run:

   ```bash
   python3 scripts/strava_auth.py
   ```

   Paste your Client ID and Secret, open the link it prints, click **Authorize**, and paste back the address you land on (it starts with `http://localhost` and won't load, which is fine). It prints your refresh token. It asks only for read access, and it leaves out activities you set to "Only you".
3. **Add three secrets to your repository.** Go to **Settings → Secrets and variables → Actions → New repository secret** and add `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET` and `STRAVA_REFRESH_TOKEN`.
4. **Run it once.** Go to the **Actions** tab, pick **Refresh Strava data**, and click **Run workflow**. After that it runs on its own every 2 days.

Good to know:

- Your keys stay in GitHub's secret store. Never paste them into a file in this project.
- It downloads the last 12 months and your shoes. Personal records aren't in the Strava API, so the **Records** section hides itself unless you add them another way (Option B).
- GitHub pauses scheduled Actions in repositories with no activity for 60 days. Click **Run workflow** again to wake it up.
- You can also run it on your own computer: set the three values as environment variables, then run `python3 scripts/fetch_strava.py` and `python3 scripts/build_data.py`.

---

## Privacy

Please read this before you put your site online.

- **What gets published:** whatever is in `data/activities.js` and the goal files. That's the date and time of each activity, the sport, distance, moving time, elevation, the activity title, and shoe names. Race names, dates and times from the goal files show too.
- **What never gets published:** GPS routes, maps, start and end points, heart rate, and anything from your Strava profile. The scripts don't read GPS files at all.
- **Activity titles and times can say a lot.** A title like "Run to Mom's house" or a run at the same time every day can hint at where you live or your routine. Use `--hide-names` if you want generic titles.
- **Private Strava activities are included** in your export. If you have activities you set to "Only you" on Strava, look through `data/activities.js` before you publish, or delete those rows.
- **Raw data stays on your computer.** The `export/` and `data/raw/` folders are in `.gitignore`, so git won't upload them.
- **No passwords, tokens or keys** are stored in this project. The optional auto refresh reads your Strava keys from GitHub's secret store. Don't put them in any file.
- **Auto refresh publishes as it goes.** If you turn it on, each new activity shows on your site within 2 days, without you checking it first.
- **Search engines:** the page tells search engines not to list it (`noindex`). Remove that line in `index.html` if you want it to be found.
- **A public repository is public.** Anyone can see the files in a public GitHub repository, including `data/activities.js`.

---

## Disclaimer

This is a free, personal project shared as is, with no warranty. It is not made by, affiliated with, or endorsed by Strava, Inc. Strava is a trademark of Strava, Inc. You are responsible for the data you publish and for following [Strava's terms](https://www.strava.com/legal/terms). Nothing on the site is training or medical advice.

---

## License and credits

- Code: MIT License. See `LICENSE`. You're free to use, change and share it.
- Inspired by [pateltales/strava-run-site](https://github.com/pateltales/strava-run-site).
- US map shapes: "Blank US Map (states only)" by Heitordp, [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Blank_US_Map_(states_only).svg), CC0 1.0 (public domain).

Made by [machine230](https://github.com/machine230). See it in action at [mayachar.fyi/running](https://mayachar.fyi/running/).
