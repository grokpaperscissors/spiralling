# Spiralling

Installable PWA. Tap a thought onto the matrix: perceived threat (x) vs actual threat to safety (y).

## Deploy (Netlify)
Drag this folder (or the zip, unzipped) onto Netlify's "Deploy manually" area, or put it in a Git repo and connect it.
No build step. Open the site over HTTPS on your phone, then Chrome menu -> Install app.

## Your data
Plots are stored in the browser's localStorage on the device, under `spiralling:v1`. Redeploying never touches them.
Use the ... menu -> Export JSON to back up.

## Try it with fake data
Open `/?demo` (nothing is saved).

## Files
index.html, styles.css, app.js, sw.js, manifest.webmanifest, 
