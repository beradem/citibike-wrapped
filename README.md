# NYC Bike Wrapped

A Spotify-Wrapped-style story of your Citi Bike year: rides, miles, hills climbed, the weather you rode through, money, busiest day, map, badges.

**Private by design:** everything runs in your browser. Your ride history is never uploaded anywhere. The only network calls are for public data: hourly NYC weather from Open-Meteo (dates only) and this site's own files.

## Use it
1. Open the site and drag **🚲 Get my rides** to your bookmarks bar.
2. Log in at https://account.citibikenyc.com/ride-history and click the bookmark. It presses "Show more" until every ride is loaded, opens each ride, and sends them to the Wrapped tab. About two minutes for 400 rides.
3. Your Wrapped appears. Laptop or desktop browser only.

No bookmark? Paste `scraper.js` into the browser console on the ride history page. It downloads `citibike-rides.json`, which you drop onto the site.

## Files
- `index.html`: the site (landing, story, stats, map)
- `engine.js`: turns ride text into stats (runs in the browser)
- `scraper.js`: the bookmark / console script that reads your ride history
- `data/nyc.json`: station locations, neighborhoods, elevation grid, borough outlines

## Host it
It is a static site: any static host works (GitHub Pages, Netlify, Vercel, Cloudflare Pages). No server or build step.

## Notes
- Distances are estimates: the straight line between stations times 1.15.
- Not affiliated with Citi Bike or Lyft. Weather: Open-Meteo (non-commercial use). Elevation: USGS via AWS Terrain Tiles. Neighborhoods: NYC open data.
