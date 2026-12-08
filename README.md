<p align="center">
    <img src="https://raw.githubusercontent.com/Cattn/Maple/d3edeef4f7bce80170f58220a677d1fecc7c40f2/resources/maple_main_icon.png" width="128" alt="Maple Icon"/>
</p>

<h3 align="center">
    <strong>Maple</strong>
</h3>

## What is this project?

This project is a fork of **Maple**, adding peer-to-peer file transfer support. You can send tracks, playlists, and albums to your own devices or friends! You can also sync your library across devices to make sure every device has the same library.

## How do you test it?

You can use our public instance of maple [here](https://beta.maple.music/), or you can self host it. 
> For instructions on how to test it locally, go to the [Development](#development) section

1. Create an account [https://beta.maple.music/register](https://beta.maple.music/register) (Make sure you verify your email, you may have to check spam.)
2. Add music to your library
<img src="static/readme/upload.png" />

<img src="static/readme/library.png" />

3. Login to your account in an incognito tab, or another device.
4. Visit [https://beta.maple.music/friends](https://beta.maple.music/friends) on the device with a library, then go to the devices tab to verify your other device (or tab) is there.
5. Then hit sync to transfer your library to that device.
6. On the other device, accept the transfer.

You can also right click on tracks in your library, albums, and playlists and hit "Send", which allows you to send them to a device from there.

## Our Fork

### Core

The server uses socket.io to connect users/devices, and the rest is done via p2p on the client.

| File | What it does | In our fork | By |
| --- | --- | --- | --- |
| `api/iomanager/peers.ts` | Tracks signed-in devices and passes offers, answers, and the PeerJS handoff between them. | Added | Logan |
| `src/lib/devices.ts` | Keeps the device list, offers files, runs sends and receives, and syncs a library. | Added | Both |
| `src/lib/peerManager.ts` | Opens the PeerJS connection and moves the file in chunks. | Added | Both |
| `api/types/peer.ts` | Shared shapes for devices, transfer offers, batches, and library manifests. | Added | Logan |
| `api/validation/peer.ts` | Checks those socket messages before the server uses them. | Added | Logan |
| `src/lib/library.ts` | Saves a received track or playlist into the library, including duplicates and album details. | Modified | Daniel |

### Interface

| File | What it does | In our fork | By |
| --- | --- | --- | --- |
| `src/routes/friends/+page.svelte` | Added the devices and transfers tabs. | Modified | Both |
| `src/lib/components/DevicesList.svelte` | Lists your other devices, and let's you start a library sync. | Added | Logan |
| `src/lib/components/TransferDialog.svelte` | Incoming transfer: accept or decline, and choose where a file is saved. | Added | Daniel |
| `src/lib/components/TransfersList.svelte` | Transfers tab. Shows transfers that already finished on this device. | Added | Daniel |
| `src/lib/components/SendProgress.svelte` | Progress bar shown while a file is sending. | Added | Daniel |
| `src/lib/components/Track.svelte` | We added the "Send" context menu option | Modified | Daniel |

### Supporting

| File | What it does | In our fork | By |
| --- | --- | --- | --- |
| `src/lib/opfs.ts` | We added an import lock & replacing an existing track. | Modified | Daniel |
| `src/lib/ifs.ts` | Write a received file into a linked folder, after asking for permission. | Modified | Logan |
| `src/lib/transferHistory.ts` | Remembers finished transfers in localStorage so the Transfers tab survives a reload. | Added | Daniel |
| `src/lib/components/SelectMenu.svelte` | Dropdown used when picking a save location for a received file. | Added | Daniel |

## Development
> For developing, or quickly testing the code! Please use Node.js **22.13 or later**.

Terminal 1 (API):

```sh
cd api
npm ci --include=dev
npm run preview
```

Terminal 2 (frontend, from the repository root):

```sh
npm ci --include=dev
npm run dev -- --port 5173 --strictPort
```

From there, open localhost:5173. You can login with the guest account (user: **guest**, password: **guest**). Feel free to do this on as many devices as you want to test features freely! Everything will clean up when you close the dev server.

## Credits

### Lead Developers

- Logan
- Daniel 

### Logos & Various Help
> On the original project

- Nailington ([@Nailington](https://github.com/Nailington))

You can view the privacy policy [here](https://maple.music/privacy).