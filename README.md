# Yueyun-ng (月韵)

A private perimenopause cycle tracker for the phone: record periods, see
where you are in your cycle today, and the forecast of the next periods.
The records stay on your devices; paired devices sync with each other
directly (like Syncthing) while the app is open on both.

Screens: **Today** (cycle day, phase, advice, next period),
**Calendar** (a month of recorded, predicted and possible period days;
record a start or an end on a day; lists of the records — add, edit,
delete — and of the predictions), and **Settings**
(this device, paired devices and pairing by QR code, relay servers,
import/export of the desktop app's `data.json`, language, about: version,
privacy policy and terms on https://yueyun.0k.io).  Interface in
Chinese, English and French.

## Usage

```sh
yueyun-ng --data-dir ~/.local/share/yueyun-ng --addr 127.0.0.1:7601
```

| Option | Default | Meaning |
|---|---|---|
| `--addr` | `127.0.0.1:7601` | address to listen on |
| `--data-dir` | (required) | directory holding the user's records |
| `-v` / `-vv` / `-vvv` | | more logging |

## Build

```sh
(cd frontend && npm install && npm run build)
cargo build --release
```

## Development

`bin/dev` starts the backend and the Vite dev server (live reload) on
http://127.0.0.1:7600/.

## Tests

```sh
cargo test
(cd frontend && npm test)
```

## License

MIT
