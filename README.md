# Card Night

Uno, Bluff and Liar's Table for 2 to 5 friends, each on their own phone or laptop.

## Try it on your computer
Needs Node.js 18 or newer. In this folder:

    npm install
    npm start

Open http://localhost:3000. To test alone, open it in two tabs.

## Put it online so friends can join (Render, free)
1. On github.com create a new empty repository called `card-night`.
2. In this folder, run these one at a time (put your GitHub username in the remote line):

        git init
        git add .
        git commit -m "Card Night: Uno and Bluff"
        git branch -M main
        git remote add origin https://github.com/YOUR_USERNAME/card-night.git
        git push -u origin main

3. On render.com choose New, then Web Service, and pick the `card-night` repository.
4. Set Build Command to `npm install`, Start Command to `npm start`, choose the Free plan and deploy.
5. Open the link Render gives you, create a room, and share the invite link.

On the free plan the site sleeps after about 15 minutes without visitors, so the
first visit can take about a minute. Rooms are kept in memory and are lost when
the server restarts.

## Files
- `games/uno.js`, `games/bluff.js` and `games/liars.js`: the rules
- `server.js`: rooms and connections
- `public/`: screens, styling and animations

If you change a rule, update the matching text in `public/client.js` (`RULES`).
