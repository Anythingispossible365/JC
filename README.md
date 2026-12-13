# JC Practice

A family web app for Junior Cycle exam practice: step-by-step Maths, English skills and typed answers,
points and levels, focus rules, parent marking and points-for-money swaps.

Plain HTML/CSS/JS (no build step) + Supabase (database, logins, and all points rules).

## One-time setup

1. **Database.** Supabase → SQL Editor → New query: paste and run `supabase/01_schema.sql`, then
   `supabase/02_seed_questions.sql`.
2. **Logins.** Supabase → Authentication → Sign In / Providers → Email: either turn off
   "Confirm email", or keep it on and confirm each account from the email it sends.
3. **Hosting.** Vercel → Add New → Project → import this GitHub repo. Framework preset: *Other*,
   no build command, output directory: root. Every push to `main` redeploys.
4. **Accounts.** Open the Vercel link. Parent creates an account first (choose *I'm a parent*),
   sets the PIN in Settings and notes the invite code. The student then creates an account with
   that code.
5. **iPhone/iPad.** Open the link in Safari → Share → *Add to Home Screen*. Set up Guided Access in
   Settings → Accessibility → Guided Access. Remove extra keyboards in Settings → General → Keyboard.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `config.js` | Supabase URL and publishable key (safe to be public) |
| `supabase/01_schema.sql` | Tables, security rules, scoring and penalty logic |
| `supabase/02_seed_questions.sql` | Starter questions (3 Maths, 3 English from the 2026 paper) |

## Adding questions

Each question has `parts` (shown one at a time) and matching rows in `question_keys`
(the answers, which students can never read). Part types:

- `mcq`: `{"type":"mcq","prompt":"…","options":["…","…"],"explain":"…"}`, key = the correct option text
- `input`: typed with the maths keypad, key = accepted answers separated by `|` (e.g. `22/5|4.4`)
- `typed`: free writing marked by a parent, key answer = `null`, points = maximum points

English passages are not stored in the app: the student reads the text in the printed paper.

## Points rules (all in the database)

- Correct part: its points. Wrong part: −50% (4+ options / typed number), −75% (3 options), −100% (2 options). First attempt only.
- Completion bonus: 3 → +10, 5 → +25, 10 → +60, 20 → +150.
- Leaving the app: under 5 s once = warning; first time = question lost and −10% of session points;
  second time = session ended, its points lost and −25. Never below the start of the current level.
- Trust mode (default): every session earns points. A parent can switch on "Require parent PIN" so sessions only count when started with the PIN (Guided Access on).
- Typed answers: parent picks H1–H8 (H1 = 100% … H8 = 15% of max points).
- Swaps: default 20 points = €1, minimum 50 points, €20/month. Swapping never lowers the level.
