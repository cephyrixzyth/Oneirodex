# Playing together: tournaments, records and play-alongs

## Play from a link

Play a browser game with friends who are not in the room and have no account. Start the game, press **Invite** in the bar above it, and send the link or let them scan the code. In their browser they see and hear your game, and play as player 2, 3 or 4 with a keyboard, a gamepad or buttons on the screen. They can also only watch.

It works for couch games too: a friend beside you scans the code and chooses **Use this phone as a gamepad**.

The game runs in your browser only, so nobody needs the file, and any game with a second player works. Your friends feel a short delay; you do not. The list under **Invite** shows who is in and lets you send somebody away. The link ends when you end it or close the tab, and after 12 hours at the latest.

An admin has to turn this on with `ENABLE_PLAY_LINKS=true`, because whoever has a link gets in without an account while the game is open. Picture, sound and buttons go straight from browser to browser. On the same network that is all it takes. Friends elsewhere have to be able to open this server's address, and the two browsers need a helper to find each other: name a STUN or TURN server in `WEBRTC_ICE_SERVERS`. A STUN server learns the internet addresses of both sides, a TURN server also carries the (encrypted) picture. None is set, and none is used, until the admin names one. Child accounts cannot make a link.

## Show what you play

Under **Ways to play**, **Show what you play** makes an address for a screen that cannot sign in:

- **Stream overlay**: a card with the game, the system and your time. Add it to OBS as a browser source. The rest of the page is see-through.
- **Cabinet sign**: the game's name in large letters for the wide display above a cabinet.
- **Small display**: for an old phone or tablet. A display without a browser reads the picture address, a JPEG or PNG in the size you ask for, 64 to 1920 pixels. `&ink=1` gives black and white dots for electronic paper.

A challenge run you share shows its name and deaths too. Whoever has the address can see what you play right now and nothing else, and a private game is never shown. Take an address back on the same page.

## Tournaments

**Tournaments** in the menu puts people or teams against each other. Choose a kind:

- **Knockout**: lose once and you are out. You can play for third place too.
- **Double knockout**: you are out after losing twice.
- **League**: everyone plays everyone, once or twice. A win is 3 points and a draw is 1.

Tick the people who have an account here and write down anybody else, one name on each line. The host and everyone with an account who plays can fill in results. The next matches follow by themselves. Changing an earlier result clears the later matches it decided.

## Scores and times

On a game's page, **Scores and runs** keeps the household's boards. A board counts points, the fastest time, or the fewest of something, and can have a name such as "Hard" or "Any%". Each person appears once, with their best result.

For a time you can use the timer: **Split** marks a point on the way, and next time you see how far ahead of or behind your own best run you are. When somebody beats your record you get a notice. The latest results of everyone are under **Tournaments**.

Scores are typed in by the players. Oneirodex does not check them.

If your admin turned it on, the world's fastest times for the game are shown below yours, with links to where they come from.

## Challenge runs

Play a game with rules of your own, such as no deaths or one weapon. Start from an idea or write your own rules, count deaths, and keep a list of the characters who are with you, resting or lost for good. Only you see a run until you tick **Show it to the others here**.

## Board games

**Board games** (in the menu, under Social) lists the board games in the house. Everybody sees the whole list; you change your own. Fill in **How many of us** and **Minutes we have** to see what fits tonight, or order the list by what you have not played for the longest time.

Open **Plays** under a game to write down who played, the scores and who won. The names you used before are suggested, and people do not need an account. The page counts plays, wins, and the games nobody has touched.

You can bring in a list as a CSV file with a column called Name. The collection file you can export from BoardGameGeek works as it is. You see what will be added first, and games you already have are left alone.

## Play-alongs

A play-along is a book club for a game. Choose the game, name its parts in order, and ask people along. Everybody says which part they have finished. What someone writes about a part stays hidden until you have finished that part too; until then you only see how many comments are waiting. Name the parts so that they give nothing away.

## Up next

**Up next** is your own list of games to play, in the order you choose. Add games there or from a game's page. It also shows on Discover and in Big Picture. Only you see it.

## Name that game

You remember the boats and the yellow car, but not the name. Write down what you know under **Name that game**: when you played it, on which system, what kind of game it was, what you saw. The answer lists games in this library that fit, best first, and says which of your clues each one matches. It also shows how your words were read, so you can change them. Nothing leaves the server.

## Private games

**Make private** on a game's page keeps that game to yourself. Other people do not see that you play it, your time in it, your scores or your runs, and it stays out of your year in review picture. Your own pages still show it. Admins can still see it in the server's statistics.

## Guest mode

Hand your browser to somebody else without handing over your account. Open the account menu, choose **Guest mode** and pick a PIN of 4 to 8 digits. A guest can look through the games you can see and play them in the browser. They cannot change anything, download, read your messages, open settings or sign you out. What they play does not count as your play time and leaves your saves alone.

To leave, press **Guest mode** at the top and give the PIN, or your password if you forgot it. After five wrong tries you wait five minutes. Guest mode holds for that browser only; your other devices are not affected. Child accounts cannot turn it on.

## Wishes you can already play

If your admin turned it on, the **Wishlist** says when something you asked for is included with Game Pass or EA Play, and when it is about to leave.

**Look up Steam prices** on the Wishlist asks Steam for each of your open wishes, one after another, and shows the price, a discount, a free demo where there is one, and what all of them cost together. It only asks when you press it, and sends the titles without your name.
