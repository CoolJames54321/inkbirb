# Inkreel

A Windows app for making cartoons: storyboard, animate and edit in one place, with a shared library.

Download **Inkreel.Setup.exe** (installs, opens `.inkreel` files) or **Inkreel.Portable.exe** (no install) from [Releases](https://github.com/CoolJames54321/inkreel/releases/latest). The app checks for updates each time it starts.

## Development

    npm install
    npm start

`vendor/win/ffmpeg.exe` (FFmpeg 6.1.1, from [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)) is needed to build for Windows. On other systems `ffmpeg` is taken from the PATH.

`scripts/release.sh "What changed"` builds the update files for the version in `package.json`. Publish them as a GitHub release tagged `v<version>`; running apps pick it up on their next start.
