# bitcoin

Small apps that look at Bitcoin's price history, built on one shared, checked dataset.

| Folder | What it is |
| --- | --- |
| [`epochs/`](epochs/) | **Bitcoin Cycle Pattern.** Tests whether Bitcoin repeats one shared cycle between halvings: five halving epochs stacked on one axis, with Bull, Bear, Floor, Recovery and Runway phases. |
| [`data/`](data/) | Daily BTC/USD since 2009, halving dates, realized price, and the derived cycles and phases. Shared by every app here. See [`data/README.md`](data/README.md) and [`data/sources.md`](data/sources.md). |

Each app is a static site in its own folder with its own `package.json`. To run one:

```bash
cd epochs
npm install
npm run dev
```

On every push to `main`, the GitHub Pages workflow builds each app folder and publishes it under this repo's Pages site, one path per app (for example `/epochs/`).
