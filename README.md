# Orbit Browser

Orbit is a small browser-style website with two ways to open pages:

- **Direkt** loads a page in the visitor's browser.
- **Orbit-Server** searches Wikipedia on the server and displays a simplified, read-only result.

The server mode deliberately accepts only Wikipedia search and article requests. It is not an unrestricted web proxy.

## Run locally

Use Node.js 20 or newer:

```sh
npm start
```

Then open `http://localhost:3000`.

## Deploy

The included `render.yaml` describes a free Render web service. Connect this repository in Render and deploy it as a Blueprint. Free services may sleep when idle, so the first request after inactivity can take longer.
