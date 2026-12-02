# data/

`admin.html` writes the two files that belong here:

- **`manifest.json`** — one entry per photo: Drive id, name, dimensions, how
  many faces it holds and where they are.
- **`index.bin`** — the Int8 face descriptor matrix, stride 128, in photo order.

Until they exist the guest page loads and runs normally, then says the index has
not been built yet when someone searches. See the README at the project root.

Do not commit `index.f32.bin` — that is the unquantised copy, for checking
quantisation only.
