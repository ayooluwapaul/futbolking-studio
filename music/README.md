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

If this folder is empty, a live film has no music. It does not invent a hum. Add the files and retry Video. That does not call ElevenLabs.
