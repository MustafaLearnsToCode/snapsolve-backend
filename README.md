# SnapSolve Backend

Backend service for **SnapSolve**, a published Chrome extension that lets students select a math problem on their screen and receive an AI-generated, step-by-step solution.

**Chrome Web Store:** https://chromewebstore.google.com/detail/snapsolve/dgjmpooifhfhfakmoipdnppnfojkfikf

This repository contains SnapSolve's server-side component. The Chrome extension client is maintained separately and is not included here.

## The product

SnapSolve was built around a simple interaction: instead of retyping a problem into another application, a student can select the problem directly from the screen and view the worked solution beside their existing work.

The published extension supports:

- drag-to-select screen capture;
- step-by-step solutions rather than only final answers;
- algebra, calculus, differential equations, and other math problems;
- LaTeX-rendered mathematics;
- results displayed in Chrome's side panel;
- a keyboard shortcut for starting a capture;
- 20 shared-service solves per day with no account or sign-up required; and
- an optional personal Gemini credential mode for users who want to bypass the shared daily limit.

## Architecture

```text
User selects a math problem
          ↓
SnapSolve Chrome extension
          ↓
Selected image + random install ID
          ↓
Vercel serverless backend
          ↓
Google Gemini API
          ↓
Step-by-step solution
          ↓
Chrome side panel
```

The extension also supports a bring-your-own-credential path described in the privacy policy. In that mode, the screenshot can be sent directly from the browser to Gemini instead of passing through the shared SnapSolve backend.

## Backend safeguards

The committed endpoint includes:

- **Extension-origin restriction** — requests are accepted only from the configured published SnapSolve extension ID.
- **Method validation** — the endpoint accepts POST requests and handles CORS preflight.
- **Image-size validation** — oversized image payloads are rejected.
- **Install-ID validation** — shared-service requests require a bounded random installation identifier.
- **Usage limiting** — an in-memory per-install counter provides a lightweight daily limit.
- **Credential isolation** — the shared Gemini credential remains server-side rather than being distributed to extension users.
- **Upstream error handling** — quota, overload, malformed requests, and other Gemini failures receive appropriate responses.

The in-memory rate limiter is intentionally lightweight and can reset when a serverless instance recycles; it is not durable abuse prevention.

## Technology

- **JavaScript / Node.js**
- **Chrome Extension**
- **Vercel serverless functions**
- **Google Gemini API**
- **LaTeX-formatted math output**

## Repository structure

```text
snapsolve-backend/
├── api/
│   └── solve.js
├── package.json
├── vercel.json
└── README.md
```

## Privacy

SnapSolve's public privacy policy is maintained in the companion repository:

https://github.com/MustafaLearnsToCode/snapsolve

It explains screen-capture processing, local storage, the shared-backend path, the optional personal-credential path, and third-party processing.

## Project status

SnapSolve is published on the Chrome Web Store. This repository documents the server-side architecture; it does not contain the Chrome extension's client source.
