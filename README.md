# Opinion 404
Group decision rooms. Everyone rates options 0-3 and gets one veto. Vetoed options are out,
highest score wins, ties are broken by a fixed per-room dice roll. Non-voters show as "404".
- POST /api/rooms            create a room
- GET  /api/rooms/:id        live results
- POST /api/rooms/:id/vote   cast or change a vote (same name overwrites)
Zero dependencies. Reads PORT and DATA_DIR. Run: npm start
