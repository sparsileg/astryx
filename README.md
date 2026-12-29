# Astryx

*Plan better. Image more. Waste less clear sky.*

Astryx is a free planning app for astrophotographers. It helps you decide what
to image, when to image it, and for how long. Afterward, it keeps a log of your
projects and reads your ASIAir and PHD2 logs to tell you how the night went.

**[Try it in your browser](https://astryx.tools)** ·
**[Download the desktop app](https://github.com/sparsileg/astryx/releases/latest)** ·
**[User Guide (PDF)](https://astryx.tools/astryx_assets/astryx-guide.pdf)**

![The Viewfinder: a target framed by a telescope and camera over a real sky image](src/help/images/viewfinder-overview.png)

## What it does

**Choose a target**

- Search more than 15,000 deep-sky objects by any of their names, or filter
  them by catalog, type, size, magnitude, and the months they're well placed.
- Keep a To Do List, with charts of when each target is at its best this year.
- See how a target fits your telescope and camera, over a real image of the
  sky, and rotate or move the frame until it's right.

**Plan the night**

- See a target's altitude through the night with twilight, the Moon, the
  weather forecast, and your own horizon.
- Let the Target Optimizer rank the best targets for a night, and find the
  ones that share it well.
- Build a plan for several targets that allows for autofocus, dithering,
  guide calibration, and meridian flips.
- See which months suit a target, from each of your locations.

**Look back**

- Log your projects and sessions, and see the total integration on each one.
- Track your progress through Messier, Caldwell, or a list of your own.
- Load a night's ASIAir and PHD2 logs for a report on guiding, focus, lost
  time, and what to change next. What it learns improves your next plan.

![Daily Visibility: a target's altitude through one night](src/help/images/daily-visibility-overview.png)

## Getting Astryx

| | |
|:--|:--|
| **Web** | Open [astryx.tools](https://astryx.tools). There's nothing to install. |
| **Windows** | Download `astryx-windows-x86_64.exe` from the [latest release](https://github.com/sparsileg/astryx/releases/latest) and run it. |
| **Ubuntu-based Linux** | Download `astryx-linux-x86_64.deb` from the [latest release](https://github.com/sparsileg/astryx/releases/latest) and install it. |
| **Other Linux** | Download `astryx-linux-x86_64.AppImage` from the [latest release](https://github.com/sparsileg/astryx/releases/latest), make it executable, and open it. |

The Windows installer isn't signed, so Windows may warn that it comes from an
unknown publisher. If it does, choose **More info**, then **Run anyway**.

The web version is a preview of the desktop app. It keeps your data in the
browser, which can clear it without warning. If you plan to keep an imaging log,
use the desktop app. A backup made in one can be restored in the other.

There's no macOS app yet, but the web version runs on a Mac. Use a browser other
than Safari, which may delete your data after a week without a visit.

## First steps

Add your observing location and your equipment, and you're ready to plan. The
**Getting Started** tutorial in the **?** menu walks you through both in about
ten minutes, and there's a tutorial for each view after that. Press **F1**
anywhere for help with the screen you're on.

## Your data

Everything you enter stays on your own computer. There's no account, and Astryx
collects no usage statistics. Most of it works offline. It uses the internet for
things like weather forecasts and sky images, and the guide lists
[exactly what is sent, and to whom](guide/chapters/introduction.md#what-astryx-sends-and-receives).

Nobody else can recover your data if it's lost, so back it up regularly.

## Who it's for

Astryx was built by an imager who uses an ASIAir and one-shot-color cameras,
and it works best for that kind of setup. If you image in mono or use NINA, most
of it will still suit you, but the Imaging Log may lack some details you want,
and Log Analysis reads only ASIAir and PHD2 logs.

## Feedback

Bug reports, ideas, and targets you'd like added are all welcome.
[Open an issue](https://github.com/sparsileg/astryx/issues) or write to
feedback@astryx.tools. For a bug, please include your Astryx version, shown in
**?** → **About Astryx**.

## For developers

The frontend is plain JavaScript in `src/`, with no framework and no build step.
The desktop app wraps the same files with [Tauri](https://tauri.app) and Rust, in
`src-tauri/`. Run `just` to list the available commands. Building and releasing
are covered in [docs/astryx-build-release.md](docs/astryx-build-release.md).

## License and credits

Astryx is released under the [MIT License](LICENSE). It draws on the
[Saguaro Astronomy Club](https://www.saguaroastro.org) deep-sky database,
[OpenNGC](https://github.com/mattiaverga/OpenNGC) by Mattia Verga, the
Astronomical League's [observing programs](https://www.astroleague.org/observing-program-division/),
and weather forecasts from [Open-Meteo](https://open-meteo.com). It was developed
with assistance from Claude (Anthropic).
