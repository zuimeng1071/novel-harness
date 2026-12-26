"""Mix narration cues, synthesized score and rain ambience onto the final 48k stem.

Voice is normalized once, music is placed under it with a measured side-chain
duck, and the result is peak-protected. Output: public/audio/mix.wav plus
auditable strength numbers in out/audio/mix-metrics.json.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
SR = 48000
TIMELINE = json.loads((ROOT / "src" / "timeline.json").read_text(encoding="utf-8"))
DURATION = float(TIMELINE["durationSec"])
N = int(round(DURATION * SR))
VOICE_DIR = ROOT / "public" / "audio" / "voice"
BGM_PATH = ROOT / "public" / "audio" / "bgm.wav"
OUT_PATH = ROOT / "public" / "audio" / "mix.wav"


def find_ffmpeg() -> str:
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    found = shutil.which("ffmpeg")
    if found:
        return found
    for rel in [
        "node_modules/@remotion/compositor-win32-x64-msvc/ffmpeg.exe",
        "node_modules/@remotion/compositor-linux-x64-gnu/ffmpeg",
    ]:
        candidate = ROOT / rel
        if candidate.exists():
            return str(candidate)
    raise FileNotFoundError("ffmpeg not found")


def load_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wav:
        if wav.getframerate() != SR or wav.getsampwidth() != 2:
            raise ValueError(f"Expected 16-bit {SR}Hz WAV: {path}")
        channels = wav.getnchannels()
        data = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    if channels == 1:
        data = np.stack([data, data], axis=1)
    else:
        data = data.reshape(-1, channels)[:, :2]
    return data.astype(np.float32)


def decode_cue(path: Path) -> np.ndarray:
    temp_dir = ROOT / "out" / "tmp" / "audio-decode"
    temp_dir.mkdir(parents=True, exist_ok=True)
    temp_wav = temp_dir / f"{path.stem}.wav"
    subprocess.run(
        [find_ffmpeg(), "-y", "-hide_banner", "-loglevel", "error", "-i", str(path), "-ac", "1", "-ar", str(SR), str(temp_wav)],
        check=True,
        capture_output=True,
    )
    with wave.open(str(temp_wav), "rb") as wav:
        audio = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    audio = audio.copy()
    fade = min(len(audio) // 2, int(0.004 * SR))
    if fade > 0:
        audio[:fade] *= np.linspace(0, 1, fade)
        audio[-fade:] *= np.linspace(1, 0, fade)
    return audio


def moving_average(values: np.ndarray, window: int) -> np.ndarray:
    if window <= 1:
        return values
    pad = window // 2
    padded = np.pad(values, (pad, window - 1 - pad), mode="edge")
    cumulative = np.cumsum(np.insert(padded, 0, 0.0, axis=0), axis=0)
    return (cumulative[window:] - cumulative[:-window]) / window


def band_noise(seconds: float, low_hz: float = 420.0, high_hz: float = 7200.0) -> np.ndarray:
    n = int(seconds * SR)
    rng = np.random.default_rng(8842)
    out = np.zeros((n, 2), dtype=np.float32)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    shape = np.clip((freqs - low_hz) / 300.0, 0, 1) * np.clip((high_hz - freqs) / 1000.0, 0, 1)
    for channel in range(2):
        spectrum = np.fft.rfft(rng.normal(0, 1, n)) * shape
        noise = np.fft.irfft(spectrum, n).astype(np.float32)
        noise /= max(1e-9, float(np.sqrt(np.mean(noise**2))))
        out[:, channel] = noise
    return out


def rms_of(samples: np.ndarray) -> float:
    return float(np.sqrt(np.mean(np.square(samples.astype(np.float64)))))


def active_rms(samples: np.ndarray, threshold: float = 0.018) -> float:
    mono = np.max(np.abs(samples), axis=1) if samples.ndim > 1 else np.abs(samples)
    active = samples[mono > threshold]
    return rms_of(active) if len(active) else rms_of(samples)


def db(value: float) -> float:
    return round(20 * float(np.log10(max(value, 1e-9))), 2)


def main() -> None:
    if not BGM_PATH.exists():
        raise FileNotFoundError("Run tools/make_music.py first")
    voice_mono = np.zeros(N, dtype=np.float32)
    for cue_id, cue in TIMELINE["cues"].items():
        cue_audio = decode_cue(VOICE_DIR / f"{cue_id}.mp3")
        start = int(round(cue["start"] * SR))
        end = min(N, start + len(cue_audio))
        if end > start:
            voice_mono[start:end] += cue_audio[: end - start]
    voice_stereo = np.stack([voice_mono, voice_mono], axis=1)

    bgm = load_wav(BGM_PATH)
    if len(bgm) < N:
        bgm = np.pad(bgm, ((0, N - len(bgm)), (0, 0)))
    bgm = bgm[:N]

    # Voice: consistent RMS, then peak-safe.
    voice_target = 0.135
    voice_rms = active_rms(voice_stereo)
    voice_gain = voice_target / max(voice_rms, 1e-9)
    voice_peak = float(np.max(np.abs(voice_stereo))) * voice_gain
    if voice_peak > 0.93:
        voice_gain *= 0.93 / voice_peak
    voice = voice_stereo * voice_gain

    # Music: quiet bed; side-chain only while the voice actually has energy.
    bgm_target = 0.033
    bgm_rms = rms_of(bgm)
    bgm_gain = bgm_target / max(bgm_rms, 1e-9)
    mono_abs = np.abs(voice_mono)
    env = moving_average(mono_abs, int(0.095 * SR))
    env = np.clip(env / 0.050, 0.0, 1.0)
    env = moving_average(env, int(0.11 * SR))
    duck = 1.0 - 0.55 * env
    bgm_scaled = bgm * bgm_gain * duck[:, None]

    # Night rain, only at the opening and closing; panned subtly left/right.
    rain = band_noise(DURATION)
    t = np.arange(N, dtype=np.float32) / SR
    intro_env = np.clip((t - 0.25) / 0.8, 0, 1) * np.clip((7.55 - t) / 0.9, 0, 1)
    outro_env = np.clip((t - 80.65) / 0.8, 0, 1) * np.clip((87.5 - t) / 1.0, 0, 1)
    rain_env = np.clip(intro_env + outro_env, 0, 1).astype(np.float32)
    rain_stereo = rain * (rain_env[:, None] * 0.021)

    mix = voice + bgm_scaled + rain_stereo
    pre_peak = float(np.max(np.abs(mix)))
    master_gain = min(1.22, 0.94 / max(pre_peak, 1e-9))
    mix *= master_gain
    peak = float(np.max(np.abs(mix)))
    final = np.clip(mix, -1.0, 1.0)
    pcm = np.clip(final * 32767, -32768, 32767).astype("<i2")
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT_PATH), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(SR)
        wav.writeframes(pcm.tobytes())

    # Stems for listening / QA (ignored by the renderer but useful in out/audio).
    stems = ROOT / "out" / "tmp" / "audio-stems"
    stems.mkdir(parents=True, exist_ok=True)
    for name, data in [("voice-stem.wav", voice), ("bgm-ducked-stem.wav", bgm_scaled)]:
        with wave.open(str(stems / name), "wb") as wav:
            wav.setnchannels(2)
            wav.setsampwidth(2)
            wav.setframerate(SR)
            wav.writeframes(np.clip(data * 32767, -32768, 32767).astype("<i2").tobytes())

    per_second = []
    for second in range(int(DURATION)):
        block = final[second * SR : (second + 1) * SR]
        per_second.append({"second": second, "rms": round(rms_of(block), 4), "peak": round(float(np.max(np.abs(block))), 4)})
    speech_blocks = [s for s in per_second if s["rms"] > 0.045]
    quiet_blocks = [s for s in per_second if s["rms"] <= 0.045]
    metrics = {
        "durationSec": DURATION,
        "sampleRate": SR,
        "channels": 2,
        "voiceGain": round(float(voice_gain), 4),
        "voiceActiveRms": round(rms_of(voice[np.max(np.abs(voice), axis=1) > 0.018]), 5),
        "bgmUnDuckedRms": round(bgm_rms * bgm_gain, 5),
        "bgmDuckedRms": round(rms_of(bgm_scaled), 5),
        "rainRmsActive": round(rms_of(rain_stereo[rain_env > 0.6]), 5),
        "prePeak": round(pre_peak, 4),
        "masterGain": round(float(master_gain), 4),
        "finalPeak": round(peak, 4),
        "finalRms": round(rms_of(final), 5),
        "finalPeakDb": db(peak),
        "finalRmsDb": db(rms_of(final)),
        "speechBlocksRmsMean": round(float(np.mean([s["rms"] for s in speech_blocks])), 4) if speech_blocks else None,
        "quietBlocksRmsMean": round(float(np.mean([s["rms"] for s in quiet_blocks])), 4) if quiet_blocks else None,
        "perSecond": per_second,
    }
    metrics_dir = ROOT / "out" / "audio"
    metrics_dir.mkdir(parents=True, exist_ok=True)
    (metrics_dir / "mix-metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", OUT_PATH.relative_to(ROOT))
    for key in ("finalRms", "finalPeak", "voiceActiveRms", "bgmUnDuckedRms", "bgmDuckedRms", "rainRmsActive", "speechBlocksRmsMean", "quietBlocksRmsMean"):
        print(f"  {key}: {metrics[key]}")
    print("wrote", (metrics_dir / 'mix-metrics.json').relative_to(ROOT))


if __name__ == "__main__":
    main()
