# Weather

A weather site you run on your own computer. The original desktop app is still in `main.py`.

![Sunset sky above the current weather, saved cities and forecast timeline](docs/sunset.jpg)

Drag the timeline and the sky, numbers and advice all move through the next five days.

| Clear night | Rain |
| --- | --- |
| ![Starry night sky with the temperature](docs/night.jpg) | ![Rain falling behind the temperature](docs/rain.jpg) |

**Charts, day-by-day forecast, sun, wind, air quality and moon**

![Temperature chart beside the daily forecast, with detail cards below](docs/forecast.jpg)

**Best times for activities, what to wear and a live weather map**

![Activity planner and clothing advice above the live map](docs/planner.jpg)

**On a phone**

<img src="docs/phone.jpg" alt="Phone layout of the weather page" width="280">

## Start it

Double-click `start.command`, or run:

    venv/bin/python server.py

It opens http://localhost:8765. Press Ctrl+C to stop. Set `PORT` to use another port.

## API key

`server.py` reads `OPENWEATHER_API_KEY` from `.env` and never sends it to the browser. Don't commit `.env`.
It uses these free OpenWeather endpoints: current weather, 5-day forecast, air pollution forecast, UV index, geocoding and map tiles.

## Files

- `server.py`: serves the page, calls OpenWeather, caches replies
- `static/app.js`: the page's logic
- `static/sky.js`: animated sky
- `static/astro.js`: sun and moon positions
- `static/icons.js`, `static/sound.js`: weather icons and generated sounds
