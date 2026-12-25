"""Convert all 12 Montaillou studio WAV tracks into crisp 96 kbps stereo MP3 using Blender 5.2.1 aud/FFmpeg."""
import json
import os
import aud

AUDIO_DIR = r"C:\Users\sicky\.gemini\antigravity\scratch\montaillou-rpg\audio"
WAV_DIR = os.path.join(AUDIO_DIR, "tracks")
MP3_DIR = os.path.join(AUDIO_DIR, "mp3")
os.makedirs(MP3_DIR, exist_ok=True)

with open(os.path.join(WAV_DIR, "soundtrack_manifest.json"), "r", encoding="utf-8") as f:
    manifest = json.load(f)

for tr in manifest["tracks"]:
    tid = tr["id"]
    wav_path = os.path.join(WAV_DIR, f"{tid}.wav")
    mp3_path = os.path.join(MP3_DIR, f"{tid}.mp3")
    if os.path.exists(mp3_path):
        os.remove(mp3_path)
    snd = aud.Sound(wav_path)
    snd.write(
        mp3_path,
        rate=44100,
        channels=2,
        format=aud.FORMAT_S16,
        container=aud.CONTAINER_MP3,
        codec=aud.CODEC_MP3,
        bitrate=96000,
    )
    print(f"  MP3_OK {tid:<28} {os.path.getsize(mp3_path)/1024:6.1f} KB")

print("ALL_MP3_ENCODED_OK")
