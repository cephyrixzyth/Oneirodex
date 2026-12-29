# Shelf

**Shelf** in the menu keeps what the library folder does not: the copies and consoles you own, how complete your series are, and game keys the household has to spare.

## Copies

Record a copy on a game's page, under **My copies**: condition, what came in the box, what you paid, what it is worth today, where it lives and who borrowed it. The Shelf page lists them all and has three more lists:

- **Doubles:** two or more physical copies of a game for the same system, also when they are in two libraries.
- **Missing parts:** copies without their box or manual.
- **Insurance:** physical copies and hardware with a total per currency. It uses what an item is worth today, or the price paid when that is not filled in, and says how many have neither.

A copy can also hold separate grades for the game, the box and the manual, who graded it and the certificate number, up to 8 photos, and fields of your own, such as the shop. Photos are made smaller, and the place and time a phone writes into them are left out.

A game the library does not have can be on the shelf too: add it under **Games that are not in the library**. When a game leaves the library, your copies of it stay on the shelf.

Each list can be downloaded as a spreadsheet (CSV), or printed. **Show as cards** prints it as cards to cut out, with a code on each that opens the game. To get a PDF, choose **Print or save as PDF** and pick PDF as the printer.

## Bring in a spreadsheet

**Bring in a spreadsheet**, at the bottom of **Everything**, reads a CSV file from Excel, Google Sheets or a collection app. It needs a column called Title or Name. System, edition, region, condition, what came in the box, price, value, currency, date, place, barcode and notes are read when they are there, under the names most apps use.

You see each row before anything is saved: which game of the library it belongs to, what is left out, and cells that could not be read. A name that two systems share is only tied to a library game when the row says the system. A date such as 03/04/2020 can be two days, so it is left empty. The same file again adds nothing, because a game with the same system, edition and region is already on the shelf. A file can hold 5,000 rows.

## Scan boxes

**Scan boxes** adds one box after another. Use a barcode scanner, the camera, a photo, or type the digits. The camera only works on the server's `https://` address; a photo works anywhere. Pictures are read in your browser and are not sent.

The first time a barcode is scanned, you say which game it is. After that everyone here gets the answer at once. An admin can also let the server ask a public barcode list, with `ENABLE_BARCODE_LOOKUP=true`. It is off by default, sends the barcode and nothing else to UPCitemdb, needs no account and answers 100 codes a day.

## What it is worth

Open **Photos and value** on a copy for links to a price guide and to finished eBay sales. Nothing is sent until you open one. Type what you find under **Worth today**: Oneirodex keeps each answer and draws a line of how it went, for the copy and for the whole shelf.

## Swap list

Edit a copy and tick **On the swap list**, and say what you would like for it. Others see the game, its condition and its photos, never the price, the place or your notes. **I would like this** sends the owner a notice. Child accounts do not see the list, and nobody sees a game their account cannot open.

## Tap or scan to play

On a game's page, under **My copies**, **Tap or scan to play** has a code to print and an address for an NFC tag. Stick it on a box or a card, and a phone or tablet that scans or taps it opens the game, or starts it at once. Chrome on Android can write the tag for you over `https://`; elsewhere, paste the address into a tag app. The tag holds an address and no password, so whoever uses it has to be signed in.

## Hardware

Consoles, handhelds, controllers and other gear, with serial number, value and up to five receipts each (PDF, JPEG, PNG or WebP, 8 MB). Copies, hardware and receipts are visible to you alone, except for what you put on the swap list.

## Series

A series shows which of its games are in the library, which are missing and which are not out yet. **Add to wishlist** asks for a missing one. The game page names the series a game is in.

Series come from IGDB, so only games matched there have one. New games are looked up after a scan; a librarian can press **Look up now** for the rest. Child accounts see the games they have, and not what is missing.

## Spare keys

Add a key left over from a bundle, and anyone in the household can take it. Everyone sees the game, the store and the note. The key itself is shown to whoever takes it and to the member who added it. **Put back** returns a key you did not use. Child accounts do not see this page.

## Download on a console

A modified Switch, PS3, PS Vita or PSP can download games from this server by itself.

1. Open the account menu, then **Consoles**. Name the console and choose **Create address**. The addresses are shown once.
2. Enter the one for your console there:
   - **Switch:** add it as a file source in an installer that reads a JSON index. The list holds NSP, NSZ, XCI and XCZ files.
   - **PS3:** in PKGi's `config.txt`, as `url` followed by the address.
   - **PSP:** in PKGi's `config.txt`, as `url_games` followed by the address.
   - **PS Vita:** in PKGj's `config.txt`, as `url_games` for Vita games and `url_psp_games` for PSP games.

   The PlayStation lists hold PKG files.

The address works like a password: whoever has it can download what you can. Make one per console, and revoke it under **Account → API tokens** when the console leaves the house. Older consoles often cannot open `https://` addresses; use the server's `http://` address inside your own network.
