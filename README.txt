humm.. : what's in this folder

Vercel deploys this repo automatically on every push.
  index.html, sw.js, manifests, icons ......... the app
  api/search.js ............................... song search (Audius, + YouTube when YT_API_KEY is set)
  api/notify.js + package.json ................ phone notifications (keys are set in Vercel, not here)
  supabase-setup.sql .......................... the full database (run in Supabase SQL Editor)
  supabase-v17.sql ............................ just the v17 update (favourites, history, chat, storage meter)
  email/ ...................................... email templates to paste into Supabase → Auth → Emails

Never upload notifications-setup.txt (it has the private key) to GitHub.
