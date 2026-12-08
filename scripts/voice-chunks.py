# 把一段长录音按停顿切成几秒一块的小文件，供逐块识别用（块短，识别准、每个字的时间也准）。
#
# 用法：python3 -I voice-chunks.py <录音文件> <输出目录>
# 输出：<输出目录>/chunk-NNN.wav 和 index.json（每块的起点秒）。
import json
import os
import re
import subprocess
import sys

NOISE = "-40dB"  # 低于这个音量算安静
MIN_SILENCE = 0.10  # 至少安静这么久算一个停顿
LONG_SILENCE = 0.30  # 安静这么久以上，优先在这里下刀
MAX_CHUNK = 6.5  # 一块最多这么长


def silences(audio):
    info = subprocess.run(["ffmpeg", "-v", "info", "-i", audio, "-af",
                           f"aformat=channel_layouts=mono,silencedetect=noise={NOISE}:d={MIN_SILENCE}", "-f", "null", "-"],
                          capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r"silence_start: ([0-9.]+)", info)]
    ends = [float(x) for x in re.findall(r"silence_end: ([0-9.]+)", info)]
    total = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audio],
                                 capture_output=True, text=True).stdout.strip())
    out = []
    for n, start in enumerate(starts):
        end = ends[n] if n < len(ends) else total
        if end - start >= MIN_SILENCE:
            out.append((start, end))
    return out, total


def main():
    audio, outdir = sys.argv[1], sys.argv[2]
    os.makedirs(outdir, exist_ok=True)
    gaps, total = silences(audio)
    # 所有停顿按“够不够长”排队：先在最长的停顿处下刀，直到每块都不超过上限
    cuts = [0.0, total]
    pending = [(0.0, total)]
    quiet = sorted(gaps, key=lambda g: g[1] - g[0], reverse=True)
    for start, end in quiet:
        middle = (start + end) / 2
        for piece in list(pending):
            if piece[0] < middle < piece[1] and piece[1] - piece[0] > MAX_CHUNK:
                pending.remove(piece)
                pending += [(piece[0], middle), (middle, piece[1])]
                cuts.append(middle)
    cuts = sorted(set(round(c, 3) for c in cuts))
    index = []
    for n, (a, b) in enumerate(zip(cuts, cuts[1:]), start=1):
        path = os.path.join(outdir, f"chunk-{n:03d}.wav")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{a:.3f}", "-to", f"{b:.3f}", "-i", audio,
                        "-ac", "1", "-ar", "48000", path], check=True)
        index.append({"file": path, "start": a, "end": b})
    json.dump(index, open(os.path.join(outdir, "index.json"), "w"), indent=1)
    print(f"切成 {len(index)} 块：" + "  ".join(f"{item['start']:.1f}" for item in index))


main()
