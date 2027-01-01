---
title: "Adding a Waveform to an Audio Player"
date: 2026-12-31 21:00:00 -08:00
comments: true
tags:
  [
    "web components",
    "progressive enhancement",
    "HTML",
    "JavaScript",
    "audio",
    "accessibility",
    "media",
  ]
description: "The <audio-progress> web component adds a waveform and playback progress indicator alongside a native audio player."
twitter_text: "I built <audio-progress> to add a waveform and playback progress indicator to an audio player, while leaving playback and seeking to the native controls."
---

I’ve released [`@aarongustafson/audio-progress`](https://www.npmjs.com/package/@aarongustafson/audio-progress), a web component that adds a waveform and playback progress indicator to an audio player.

I’m using it in a new project I hope to unveil in the coming month. I wanted to share the component sooner, though, in case it’s useful to someone else in the meantime.

<!-- more -->

## Keep the player in charge

The component works alongside an ordinary `<audio>` element. Give the player an `id`, then point `<audio-progress>` to it:

```html
<audio id="episode" controls src="episode.mp3"></audio>
<audio-progress for="episode"></audio-progress>
```

The waveform is a visual representation of the recording, with its bars changing as playback moves through the track. It’s read-only: the component doesn’t play, pause, or seek. The browser’s audio controls remain responsible for those actions.

That separation is intentional. A waveform can make the shape and progress of a recording easier to scan, but I didn’t want to build a second audio player just to draw one. Keep the native controls available for playback and seeking.

## Add it when you need it

Install the package from npm:

```sh
npm install @aarongustafson/audio-progress
```

Then import the registration module:

```js
import "@aarongustafson/audio-progress/define.js";
```

The component analyzes the recording when it comes into view and draws the waveform to a canvas. While that’s loading—or if waveform analysis can’t run—it still provides a native `<progress>` element. The audio player itself remains a separate, usable control.

You can optionally add a moving playhead instead of coloring the played bars. You can also mark moments in a recording or highlight a section, which may be useful for an episode with chapters or a track with distinct parts. Those details are exposed in the progress description for screen reader users, and the component announces marks and highlights when they’re added or removed.

## Give the browser a sensible fallback

The source HTML still contains the audio element and its controls. If the component’s script doesn’t run, the browser can play the recording as usual; what’s missing is the waveform enhancement. That feels like the right tradeoff for a visual aid.

There are a few practical limits to keep in mind. The component needs to fetch and decode the recording to analyze it, so cross-origin audio needs to allow CORS. Decoding a long recording can also use significant memory. It supports regular audio sources and local blob URLs, but not live streams from `srcObject` or recordings with an unknown or infinite duration.

You can [try it in the live demo](https://aarongustafson.github.io/audio-progress/demo/) or explore the [source on GitHub](https://github.com/aarongustafson/audio-progress).

I’ll have more to share when the larger project is ready. For now, the component is out in the open—and I hope it proves useful.
