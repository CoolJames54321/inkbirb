# Inkreel

A Windows app for making cartoons: storyboard, animate and edit in one place, with a shared library.

## Install

Run `Inkreel Setup.exe`. After that the app updates itself: each time it starts, it checks the `updates` branch of this repository for a newer version.

## Development

    npm install
    npm start

`vendor/win/ffmpeg.exe` (FFmpeg 6.1.1, from [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)) is needed to build for Windows. On other systems `ffmpeg` is taken from the PATH.

To release, raise `version` in `package.json`, then run `scripts/release.sh "What changed"`. It builds the update file and pushes it to the `updates` branch. Add `--full` to also build the installer, which is only needed when Electron or FFmpeg changes.
