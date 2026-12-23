# HomeHub

HomeHub is a free smart home hub that runs on your own hardware, such as a Raspberry Pi. It controls your plugs and lights over your home network, with no HomeHub account.

Try it in your browser, with nothing to install: [a pretend kitchen](https://foodisready.github.io/homehub/), and [HomeHub Shopping](https://foodisready.github.io/homehub/shopping/), a free shopping list with Shop mode that works on its own, with no HomeHub box, kept on your phone only.

<img src="demo/shopping-qr.svg" width="120" height="120" alt="QR code for HomeHub Shopping"><br>
<sub>Scan to open HomeHub Shopping on a phone, or show it to someone to pass it on.</sub>

## What it does

- Controls TP-Link Kasa, Shelly, Tuya, Meross and Matter devices from one dashboard
- Shows Wyze cameras live and saves a snapshot when one sees motion
- Saves a picture when someone rings a Ring doorbell, and notifies your phone
- Shows IP cameras such as Reolink and Amcrest live, with no cloud, and saves a picture when one sees motion
- Runs schedules, including sunrise and sunset
- Runs scenes that set several devices at once
- Turns lights on with motion and off when a room is empty
- Takes plain-language commands in Chat and by voice, in English, Cantonese, Mandarin and Vietnamese, such as "turn on the porch light for an hour"
- Works with Home Assistant Voice speakers in each room, with paging, an intercom and reminders
- Plays music on Sonos, and on Google and Echo speakers through your own Spotify, with lyrics to sing along to, Jyutping or pinyin included
- Shows Matter and Honeywell RedLINK thermostats, and alarm systems through Alarm.com
- Keeps a shared shopping list, reads receipts, remembers prices, notices what's running low and suggests dinner
- Shows where everything is on a floor map, and can redraw a sketch as a clean plan
- Watches over someone living alone with a daily check-in
- Leads tai chi and seated stretches, with a 3D figure to follow on screen or a voice speaker calling out each move, in English, Cantonese, Mandarin and Vietnamese
- Lets your lights and plugs show up in Alexa, Google Home and Apple Home
- Tracks energy use on supported devices
- Connects to AI assistants through MCP

## Get started

On a Raspberry Pi or other 64-bit Linux computer, run:

```bash
curl -fsSL https://raw.githubusercontent.com/foodisready/homehub/main/scripts/install.sh | sh
```

Then open `http://homehub.local:4200` and create your account.

- **[Works with HomeHub](docs/DEVICES.md):** which plugs, switches, cameras and sensors to buy, and how each one is set up
- **[Install HomeHub](docs/INSTALL.md):** set up Docker and get HomeHub running
- **[User Guide](docs/USER_GUIDE.md):** add devices and use each feature
- **[Remote Access](docs/REMOTE_ACCESS.md):** reach HomeHub away from home

## Support HomeHub

HomeHub is free, and always will be. If it's useful to you, you can support its development with a donation.

**[Donate to HomeHub](https://buy.stripe.com/aFabIUfbD70fgk7fmY2B200)** (any amount from $3, paid securely through Stripe)

- Donations are voluntary, final, and not tax-deductible. They don't buy a product, service or features. Everyone gets the same HomeHub.
- They pay for development time and the smart devices HomeHub is tested with.
- Your card statement shows **HOMEHUB DONATION**. Donations are received by Super Future Funk LLC.
- If you were charged by mistake, charged twice, or charged the wrong amount, [open an issue](https://github.com/foodisready/homehub/issues) within 30 days and we'll refund it.

## Contact

For questions, bug reports and donation problems, [open an issue on GitHub](https://github.com/foodisready/homehub/issues).

## For developers

- [Getting Started](docs/GETTING_STARTED.md) covers local development
- [Architecture](docs/ARCHITECTURE.md) describes the system design
- [API reference](docs/API_SPEC.md) lists the REST API
- [GitHub traffic history](docs/TRAFFIC.md) keeps the repository's views and clones beyond GitHub's 14 days, in a dashboard
- [Voice bridge](packages/voice-bridge/README.md) adds voice control on an always-on computer, and the [voice control plan](docs/VOICE_CONTROL.md) covers what's left

## Credits

Town names and locations for setup come from [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## License

Copyright © 2026 foodisready.

HomeHub is free software, licensed under the [GNU Affero General Public License, version 3](LICENSE) (AGPL-3.0-only).

- You can use HomeHub for any purpose, including at home or in a business, and change it however you like.
- If you share a changed version, or let other people use a changed version over a network, you must make your source code available to them under the same licence.
