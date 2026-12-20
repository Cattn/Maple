<p align="center">
    <img src="https://raw.githubusercontent.com/Cattn/Maple/d3edeef4f7bce80170f58220a677d1fecc7c40f2/resources/maple_main_icon.png" width="128" alt="Maple Icon"/>
</p>

<h3 align="center">
    <strong>Maple</strong>
</h3>

<p align="center">
    <a href="https://play.maple.music/" target="_blank">web</a> · <a href="https://beta.maple.music/" target="_blank">beta</a> · <a href="https://maple.music/apple" target="_blank">iOS</a>
</p>

<p align="center">
    Maple is a music library and organization tool. It allows you to upload your music library and watch it be organized into albums, artists, playlists, and more! You are given robust controls to play and organize your music. With accounts, you can add friends, transfer your music, and more!
</p>

<img width="1919" height="1079" alt="image" src="https://github.com/user-attachments/assets/28058b62-e3cb-4a4e-9008-e85e3b1194d8" />


## Core Features
- Create & Manage playlists
- View Albums, Artists
- Track your stats
- Maple Wrapped
- View friend activity
- Transfer music across your devices
- Sync libraries
- Lyrics support
- Transfer music to friends
- & So much more!

## How do Accounts work?

Accounts give you access to social, and other online features! Want to know what your friends are listening to? Share your music to your discord server? Have access to a public API to get your recent listening history? All of that & More is unlocked when you make an account! You can also transfer music to your other devices via P2P support!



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

### Lead Developer

- Cattn

### Additional Help

- Daniel (PeerJS Support) ([@DMFriends](https://github.com/DMFriends))
- Nailington ([@Nailington](https://github.com/Nailington))

You can view the privacy policy [here](https://maple.music/privacy).
