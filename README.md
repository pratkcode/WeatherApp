# Weather

An interactive weather site that runs on Vercel or on your own computer. The original desktop app is still in `main.py`.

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

## Run it locally

Create a `.env` file containing `OPENWEATHER_API_KEY=your_key`, then set up Python once:

    python3 -m venv venv
    venv/bin/pip install -r requirements.txt

Double-click `start.command`, or run:

    venv/bin/python server.py

It opens http://localhost:8765. Press Ctrl+C to stop. Set `PORT` to use another port.

## Put it on Vercel

1. Import the GitHub repo in Vercel. `vercel.json` already holds the build settings.
2. In **Settings > Environment Variables**, add `OPENWEATHER_API_KEY`.
3. Redeploy, because new variables only apply to new deployments.

## API key

The key is read from the environment or `.env` and is never sent to the browser. Don't commit `.env`.
It uses these free OpenWeather endpoints: current weather, 5-day forecast, air pollution forecast, UV index, geocoding and map tiles.

## Files

- `weather/core.py`: calls OpenWeather and caches replies
- `api/`: one small Vercel function per route
- `server.py`: local server
- `static/app.js`: the page's logic
- `static/sky.js`: animated sky
- `static/astro.js`: sun and moon positions
- `static/icons.js`, `static/sound.js`: weather icons and generated sounds
