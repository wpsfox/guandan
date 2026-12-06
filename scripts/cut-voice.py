# 按时间表把录音裁成一句一句，统一音量，输出 mp3。
# 用法：python -I cut.py <wav> <输出目录>
# 每项：(名字, 第几遍, 起点秒, 终点秒, 起点是否钉死, 终点是否钉死)
# 钉死的一端不再向外找声音（紧挨着别的词）；没钉死的一端留一点余量再自动收紧。
import json, os, re, subprocess, sys
wav, outdir = sys.argv[1], sys.argv[2]
os.makedirs(outdir, exist_ok=True)
TAKES = [
    ("pair", 1, 1.43, 1.87, 0, 0), ("pair", 2, 2.59, 3.10, 0, 0), ("pair", 3, 4.19, 4.90, 1, 0),
    ("triple", 1, 7.17, 7.94, 0, 0), ("triple", 2, 8.61, 9.42, 0, 0), ("triple", 3, 10.31, 11.34, 0, 0),
    ("fullhouse", 1, 12.01, 12.75, 0, 0), ("fullhouse", 2, 13.29, 14.30, 0, 0), ("fullhouse", 3, 15.49, 16.08, 0, 0),
    ("straight", 1, 17.35, 18.51, 0, 0), ("straight", 2, 18.91, 19.71, 0, 0), ("straight", 3, 20.47, 21.98, 0, 0),
    ("pairseq", 1, 23.59, 24.55, 0, 0), ("pairseq", 2, 25.04, 25.94, 0, 0), ("pairseq", 3, 26.51, 27.73, 0, 0),
    ("steel", 1, 28.63, 29.85, 0, 0), ("steel", 2, 30.21, 30.85, 0, 0), ("steel", 3, 31.75, 32.95, 0, 0),
    ("bomb", 1, 33.95, 35.66, 0, 1), ("bomb", 2, 35.77, 36.59, 0, 0), ("bomb", 3, 36.86, 37.90, 0, 0),
    ("straightflush", 1, 39.82, 41.30, 0, 0), ("straightflush", 2, 42.09, 42.81, 0, 0), ("straightflush", 3, 43.45, 44.97, 0, 0),
    ("jokerbomb", 1, 45.52, 47.31, 0, 0), ("jokerbomb", 2, 47.60, 48.45, 0, 0), ("jokerbomb", 3, 49.20, 50.56, 0, 0),
    ("pass", 1, 51.99, 52.53, 0, 0), ("pass", 2, 53.597, 53.97, 1, 0), ("pass", 3, 54.90, 55.55, 0, 0),
    ("tribute", 1, 57.09, 57.70, 0, 0), ("tribute", 2, 60.06, 60.47, 0, 0), ("tribute", 3, 61.32, 62.73, 0, 0),
    ("return", 1, 63.74, 64.31, 0, 0), ("return", 2, 65.24, 65.74, 0, 0), ("return", 3, 66.83, 67.69, 0, 0),
    ("anti", 1, 69.29, 71.10, 0, 1), ("anti", 2, 71.43, 72.36, 0, 0), ("anti", 3, 72.89, 74.24, 0, 0),
    ("first", 1, 75.80, 76.63, 0, 0), ("first", 2, 77.945, 78.64, 1, 0), ("first", 3, 79.57, 81.08, 0, 0),
    ("doubledown", 1, 84.33, 85.22, 0, 0), ("doubledown", 2, 85.94, 87.37, 0, 0),
]
TARGET_MEAN = -17.0
LIMIT = -1.5
rows = []
for key, n, a, b, pin_a, pin_b in TAKES:
    start = a - (0 if pin_a else 0.10)
    end = b + (0 if pin_b else 0.16)
    trim = []
    if not pin_a:
        trim.append("silenceremove=start_periods=1:start_threshold=-41dB:start_silence=0.05")
    if not pin_b:
        trim += ["areverse", "silenceremove=start_periods=1:start_threshold=-41dB:start_silence=0.05", "areverse"]
    raw = os.path.join(outdir, f"raw-{key}-{n}.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.3f}", "-to", f"{end:.3f}", "-i", wav,
                    "-af", ",".join(trim) or "anull", "-ac", "1", "-ar", "44100", raw], check=True)
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", raw],
                               capture_output=True, text=True).stdout.strip())
    info = subprocess.run(["ffmpeg", "-i", raw, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
    mean = float(re.search(r"mean_volume: (-?[0-9.]+) dB", info).group(1))
    peak = float(re.search(r"max_volume: (-?[0-9.]+) dB", info).group(1))
    gain = TARGET_MEAN - mean
    out = os.path.join(outdir, f"{key}-{n}.mp3")
    fade_out = min(0.05, dur / 3)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af",
                    f"volume={gain:.2f}dB,alimiter=limit={10 ** (LIMIT / 20):.4f}:attack=3:release=30,"
                    f"afade=t=in:st=0:d=0.008,afade=t=out:st={dur - fade_out:.3f}:d={fade_out:.3f}",
                    "-ar", "44100", "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "56k", out], check=True)
    rows.append({"file": os.path.basename(out), "key": key, "n": n, "from": a, "to": b, "dur": round(dur, 2),
                 "mean": round(mean, 1), "peak": round(peak, 1), "gain": round(gain, 1)})
json.dump(rows, open(os.path.join(outdir, "takes.json"), "w"), ensure_ascii=False, indent=1)
for r in rows:
    print(f'{r["file"]:24s} {r["dur"]:.2f}s  原始音量 均值{r["mean"]:6.1f} 峰值{r["peak"]:6.1f}  放大 {r["gain"]:+.1f}dB')
