# Yueyun-ng (月韵)

A private perimenopause cycle tracker for the phone: record periods, see
where you are in your cycle today, and the forecast for the coming year.
All data stays on the device.

Screens: **Today** (cycle day, phase, advice, next period),
**Records** (add, edit, delete periods; import/export),
**Yearly forecast**.  Interface in Chinese and English.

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
