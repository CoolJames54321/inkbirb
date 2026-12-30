# Inkbirb

A Windows app for making cartoons: storyboard, animate and edit in one place, with a shared library.

## Install

[Download `Inkbirb-Setup.exe`](https://github.com/CoolJames54321/inkbirb/releases/latest/download/Inkbirb-Setup.exe) and run it. If you have Inkreel, which is what this app was called up to 1.7, the setup file replaces it. Your projects and settings stay. After that the app updates itself: each time it starts, it checks the `updates` branch of this repository for a newer version.

## Development

    npm install
    npm start

`vendor/win/ffmpeg.exe` (FFmpeg 6.1.1, from [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)) is needed to build for Windows. On other systems `ffmpeg` is taken from the PATH.

To release, raise `version` in `package.json`, then run `scripts/release.sh "What changed"`. It builds the update file and pushes it to the `updates` branch. Add `--full` to also build the installer, which is only needed when Electron or FFmpeg changes.
