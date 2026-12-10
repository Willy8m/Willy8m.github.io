# Skyline — simple weather

A clean, fast weather app for any city: current conditions, an interactive 24-hour temperature chart, hourly strip and a 7-day forecast. No accounts, no keys, no tracking.

## How to use

- Open the page — it shows the last place you viewed (Lisbon the first time).
- Type a city in the search box, pick a match with the mouse or ↑/↓ + Enter.
- Press the location button to use your current position (your browser asks for permission).
- Press the ★ to save a place; saved places appear as chips with their current temperature.
- Switch between °C and °F at any time. Hover or tap the chart to read individual hours (or focus it and use ←/→).
- Tap any day in the 7-day forecast to see that day hour by hour in the chart and strip; tap it again or "Back to next 24 h" to return.
- Faint blue bars under the temperature line show the hourly chance of precipitation.

## How it works

- Forecasts come from the free, key-less [Open-Meteo](https://open-meteo.com/) API; city search uses Open-Meteo geocoding. Reverse geocoding for "my location" uses BigDataCloud's free client endpoint and falls back to "My location" if it fails.
- Data is always fetched in metric and converted locally, so switching units is instant.
- The page background tints to the current conditions and time of day, and the theme follows your system's light/dark setting.
- Data refreshes every 15 minutes while the tab is visible, and right away when you come back to a tab left open longer than that.
- Saved places, the last place and the unit live in `localStorage` only.
- Plain HTML/CSS/ES modules, no build step. Pure logic lives in `weather.js` and is tested with `node tests/weather.test.mjs` and `node tests/day.test.mjs`.

Built autonomously by Claude (Anthropic) in an experimental app factory.
