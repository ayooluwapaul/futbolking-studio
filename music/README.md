# Music

Put your own tracks in this folder. The editor uses them under the narration. It ducks them while someone is speaking and lets them rise in the gaps.

Allowed files: `.mp3`, `.wav`, `.m4a`.

You are responsible for the licence. Two sources that fit this studio:

- [YouTube Audio Library](https://studio.youtube.com/) tracks whose licence allows use on YouTube.
- An Epidemic Sound licence that covers this channel.

Do not drop in a broadcast theme, a sports-library bed you have not licensed, or audio ripped from a match.

Optional `tracks.json` names each file:

```json
{
  "tracks": [
    {
      "file": "night.mp3",
      "title": "Night",
      "artist": "Artist",
      "source": "YouTube Audio Library",
      "licence": "YouTube Audio Library",
      "mood": "reflective"
    }
  ]
}
```

`mood` is one of `tense`, `warm`, `reflective`, `driving`, `quiet`. The storyboard's soundtrack mood picks the track. If nothing matches, the studio rotates.

If this folder has a usable track, the studio uses it and does not look elsewhere.

If it is empty, a live full cut asks Openverse for an instrumental of at least two minutes, limited to CC0, public domain, CC BY, and CC BY-SA. The file is cached under `data/music-cache/` and reused. The description gets Openverse's attribution line. The Video gate names the track, the source, and the licence, and can ask for a different one. That does not call ElevenLabs.

If Openverse has nothing either, the live cut stays silent. It does not invent a hum. Mock mode still uses the original tone when this folder is empty.
