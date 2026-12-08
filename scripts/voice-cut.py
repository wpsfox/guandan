# 把“几个人依次念台词”的一段录音裁成一句一句，统一音量，按人分文件夹输出 mp3。
#
# 用法：
#   python3 -I voice-chunks.py <录音> <小块目录>                       ① 按停顿切成几秒一块
#   voice-transcribe <小块目录>/chunk-*.wav > 识别结果.txt             ② 逐块识别（scripts/voice-transcribe.swift）
#   python3 -I voice-cut.py <录音> <识别结果.txt> <输出目录> --index <小块目录>/index.json [--cut] [--verify <voice-transcribe>] [--trims 手工切点.json]
#                                                                        ③ 对齐；加 --cut 才真的裁
# --trims：个别句子机器定不准时手工指定起止（[{voice, key, from, to, why}]），放在录音旁边。
#
# 录音里每个人先说“我是 N 号玩家”，再按 LINES 的顺序把每句念一遍。
# 识别结果每行：文件<TAB>起点<TAB>终点<TAB>文字<TAB>逐字的起止时间（时间相对于那一块的开头，--index 给出每块在整段里的位置）。
# 认成同音字没关系（三连队、通花顺、环贡）：按读音相近的程度逐字打分，每句在念出来的字里找最像的一段；
# 前后多出来的口头语（“进贡哦”“过了”）会被跳过，不裁进去。
import functools
import json
import os
import re
import subprocess
import sys

LINES = [
    ("pair", "对子"),
    ("triple", "三张"),
    ("fullhouse", "三带二"),
    ("straight", "顺子"),
    ("pairseq", "三连对"),
    ("steel", "钢板"),
    ("bomb", "炸弹"),
    ("straightflush", "同花顺"),
    ("jokerbomb", "天王炸"),
    ("pass", "不出"),
    ("pass2", "过"),
    ("pass3", "要不起"),
    ("beat", "管上"),
    ("tribute", "进贡"),
    ("return", "还贡"),
    ("anti", "抗贡"),
    ("first", "头游"),
    ("doubledown", "双下"),
]
PUNCT = "。，、！？：；,.!?:;“”\"'（）()[]【】…—~～"
# 用到的字的读音（不带声调）。只收录台词和常见听错写法里的字；表里没有的字一律按“完全不像”算。
PINYIN = {
    "对": "dui", "子": "zi", "三": "san", "张": "zhang", "带": "dai", "二": "er", "顺": "shun", "连": "lian",
    "钢": "gang", "板": "ban", "炸": "zha", "弹": "dan", "同": "tong", "花": "hua", "王": "wang", "不": "bu",
    "出": "chu", "过": "guo", "要": "yao", "起": "qi", "管": "guan", "上": "shang", "进": "jin", "贡": "gong",
    "还": "huan", "抗": "kang", "头": "tou", "游": "you", "双": "shuang", "下": "xia",
    # 报幕和常见的听错写法
    "我": "wo", "是": "shi", "号": "hao", "玩": "wan", "家": "jia", "章": "zhang", "代": "dai", "队": "dui",
    "童": "tong", "诈": "zha", "错": "cuo", "行": "xing", "晚": "wan", "馆": "guan", "皇": "huang", "宫": "gong",
    "工": "gong", "投": "tou", "油": "you", "着": "zhao", "笋": "sun", "年": "nian", "底": "di", "本": "ben",
    "茶": "cha", "通": "tong", "甜": "tian", "网": "wang", "搞": "gao", "了": "le", "观": "guan", "金": "jin",
    "哦": "o", "换": "huan", "看": "kan", "有": "you", "爽": "shuang", "想": "xiang", "吧": "ba", "没": "mei",
    "摁": "en", "完": "wan", "太": "tai", "钢": "gang", "桶": "tong", "红": "hong", "风": "feng", "桶": "tong",
    "装": "zhuang", "庄": "zhuang", "追": "zhui", "醉": "zui", "最": "zui", "刚": "gang", "干": "gan",
    "供": "gong", "公": "gong", "功": "gong", "攻": "gong", "共": "gong", "拱": "gong", "贡": "gong",
    "干": "gan", "抗": "kang", "康": "kang", "炕": "kang", "看": "kan", "砍": "kan", "刊": "kan",
    "在": "zai", "再": "zai", "罪": "zui", "嘴": "zui", "堆": "dui", "对": "dui", "吨": "dun",
    "关": "guan", "官": "guan", "光": "guang", "广": "guang", "管": "guan", "惯": "guan",
    "班": "ban", "半": "ban", "办": "ban", "帮": "bang", "棒": "bang", "绑": "bang",
    "蛋": "dan", "单": "dan", "但": "dan", "淡": "dan", "当": "dang", "党": "dang", "挡": "dang",
    "沈": "shen", "神": "shen", "身": "shen", "生": "sheng", "声": "sheng", "升": "sheng", "顺": "shun",
    "舜": "shun", "瞬": "shun", "春": "chun", "纯": "chun",
    "湖": "hu", "虎": "hu", "呼": "hu", "哈": "ha", "哈": "ha", "化": "hua", "话": "hua", "画": "hua", "滑": "hua",
    "荒": "huang", "黄": "huang", "晃": "huang", "望": "wang", "忘": "wang", "往": "wang", "旺": "wang", "网": "wang",
    "间": "jian", "件": "jian", "见": "jian", "建": "jian", "江": "jiang", "将": "jiang", "讲": "jiang", "降": "jiang",
    "京": "jing", "经": "jing", "精": "jing", "井": "jing", "镜": "jing", "净": "jing", "静": "jing",
    "近": "jin", "金": "jin", "今": "jin", "斤": "jin", "紧": "jin", "仅": "jin", "尽": "jin", "镜": "jing",
    "头": "tou", "投": "tou", "偷": "tou", "透": "tou", "痛": "tong", "通": "tong", "同": "tong", "童": "tong", "铜": "tong",
    "桶": "tong", "筒": "tong", "统": "tong", "东": "dong", "冬": "dong", "董": "dong", "动": "dong", "洞": "dong",
    "游": "you", "油": "you", "有": "you", "又": "you", "右": "you", "由": "you", "优": "you", "忧": "you",
    "留": "liu", "流": "liu", "六": "liu", "柳": "liu", "牛": "niu", "纽": "niu", "久": "jiu", "九": "jiu", "酒": "jiu",
    "就": "jiu", "旧": "jiu", "救": "jiu", "修": "xiu", "休": "xiu", "秀": "xiu",
    "双": "shuang", "霜": "shuang", "爽": "shuang", "拴": "shuan", "刷": "shua", "耍": "shua",
    "下": "xia", "夏": "xia", "吓": "xia", "虾": "xia", "瞎": "xia", "想": "xiang", "向": "xiang", "象": "xiang",
    "像": "xiang", "相": "xiang", "香": "xiang", "箱": "xiang", "响": "xiang", "享": "xiang", "项": "xiang", "巷": "xiang",
    "先": "xian", "现": "xian", "线": "xian", "显": "xian", "险": "xian", "鲜": "xian", "小": "xiao", "笑": "xiao",
    "消": "xiao", "销": "xiao", "晓": "xiao", "校": "xiao", "效": "xiao",
    "言": "yan", "烟": "yan", "严": "yan", "眼": "yan", "演": "yan", "咽": "yan", "淹": "yan", "盐": "yan", "颜": "yan",
    "验": "yan", "燕": "yan", "雁": "yan", "宴": "yan", "延": "yan", "沿": "yan", "掩": "yan", "厌": "yan",
    "要": "yao", "药": "yao", "摇": "yao", "遥": "yao", "咬": "yao", "腰": "yao", "邀": "yao", "爷": "ye", "也": "ye",
    "夜": "ye", "叶": "ye", "业": "ye", "一": "yi", "以": "yi", "已": "yi", "意": "yi", "义": "yi", "易": "yi", "艺": "yi",
    "议": "yi", "异": "yi", "移": "yi", "遗": "yi", "疑": "yi", "宜": "yi", "椅": "yi", "倚": "yi", "亿": "yi", "忆": "yi",
    "役": "yi", "译": "yi", "益": "yi", "谊": "yi", "逸": "yi", "翌": "yi", "翼": "yi", "抑": "yi", "邑": "yi", "屹": "yi",
    "赏": "shang", "神": "shen", "剑": "jian", "楂": "zha", "国": "guo", "糖": "tang", "果": "guo", "欢": "huan", "迎": "ying",
    "加": "jia", "水": "shui", "耶": "ye", "家": "jia", "恩": "en", "了": "le", "哦": "o", "吧": "ba", "呢": "ne", "啊": "a",
    # 识别器会把读音听成数字（“三带二”听成“302”）
    "0": "ling", "1": "yi", "2": "er", "3": "san", "4": "si", "5": "wu", "6": "liu", "7": "qi", "8": "ba", "9": "jiu",
}
INITIALS = ["zh", "ch", "sh", "b", "p", "m", "f", "d", "t", "n", "l", "g", "k", "h", "j", "q", "x", "r", "z", "c", "s", "y", "w"]
TARGET_MEAN = -17.0  # 每句的平均音量（dB）
LIMIT = -1.5  # 峰值上限（dB）
EXTRA = 3  # 一句台词的前后最多容忍几个多出来的字（口头语、重复）


def split_sound(text):
    """读音拆成声母和其余部分"""
    for head in INITIALS:
        if text.startswith(head):
            return head, text[len(head):]
    return "", text


def unlike(a, b):
    """两个字有多不像：0 相同；越小读音越接近；1 完全不像"""
    if a == b:
        return 0.0
    pa, pb = PINYIN.get(a), PINYIN.get(b)
    if not pa or not pb:
        return 1.0
    if pa == pb:
        return 0.15
    (ia, fa), (ib, fb) = split_sound(pa), split_sound(pb)
    if ia == ib and ia:
        return 0.6
    if fa == fb and fa:
        return 0.6
    return 1.0


def matrix(expected, spoken):
    """逐字对齐的代价表"""
    n, m = len(expected), len(spoken)
    cost = [[0.0] * (m + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        cost[i][0] = i
    for j in range(1, m + 1):
        cost[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost[i][j] = min(cost[i - 1][j - 1] + unlike(expected[i - 1], spoken[j - 1]),
                             cost[i - 1][j] + 1, cost[i][j - 1] + 1)
    return cost


def char_pairs(expected, spoken):
    """台词的每个字对应念出来的第几个字（对不上是 None）。一样好的走法里取靠前的。"""
    n, m = len(expected), len(spoken)
    # rest[i][j]：从台词第 i 个字、念出来的第 j 个字开始，剩下最少还要多少代价（把两个串倒过来算一遍）
    rev = matrix(expected[::-1], spoken[::-1])
    rest = [[rev[n - i][m - j] for j in range(m + 1)] for i in range(n + 1)]
    same = lambda a, b: abs(a - b) < 1e-9
    pairs = [None] * n
    i = j = 0
    while i < n or j < m:
        if i < n and j < m and same(rest[i][j], unlike(expected[i], spoken[j]) + rest[i + 1][j + 1]):
            pairs[i] = j
            i, j = i + 1, j + 1
        elif i < n and same(rest[i][j], 1 + rest[i + 1][j]):
            i += 1
        else:
            j += 1
    return pairs


def parse_transcript(path, index_path=None):
    """整段录音里所有的字：[(字, 起, 止)]。分块识别的时候，把每块自己的起点加上。"""
    offset = {}
    if index_path:
        for chunk in json.load(open(index_path, encoding="utf-8")):
            offset[os.path.abspath(chunk["file"])] = chunk["start"]
    chars = []
    for row in open(path, encoding="utf-8"):
        cols = row.rstrip("\n").split("\t")
        if len(cols) < 5:
            continue
        base = offset.get(os.path.abspath(cols[0]), 0.0)
        text = "".join(ch for ch in cols[3] if not ch.isspace())
        runs = [tuple(float(x) for x in item.split("-")) for item in cols[4].split(",")]
        # 识别器把连着的数字、字母当成一个词，共用一段时间（比如把“三带二”听成“302”）。按词对时间段。
        pieces = re.findall(r"[0-9A-Za-z]+|.", text)
        if len(pieces) != len(runs):
            raise SystemExit(f"识别结果里字数和时间段数对不上：{cols[3]!r} 有 {len(text)} 个字、{len(runs)} 段")
        for piece, (a, b) in zip(pieces, runs):
            for k, ch in enumerate(piece):
                span = (b - a) / len(piece)
                chars.append((ch, base + a + k * span, base + a + (k + 1) * span))
    return chars


def split_speakers(chars):
    """按“我是 N 号玩家”分段。返回 [(编号, 这个人念的台词的那些字)]"""
    marks = []
    for i in range(len(chars) - 5):
        if chars[i][0] == "我" and chars[i + 1][0] == "是" and chars[i + 2][0].isdigit() \
                and chars[i + 3][0] == "号" and chars[i + 4][0] == "玩" and chars[i + 5][0] == "家":
            marks.append((i, int(chars[i + 2][0])))
    if not marks:
        raise SystemExit("录音里没听到“我是 N 号玩家”，分不出是谁念的")
    out = []
    for n, (start, number) in enumerate(marks):
        end = marks[n + 1][0] if n + 1 < len(marks) else len(chars)
        out.append((number, chars[start + 6:end]))
    return out


def align_lines(spoken):
    """每一句台词对应念出来的字里的哪一段（起止序号）。总代价最小的分法。"""
    texts = [text for _, text in LINES]

    @functools.lru_cache(maxsize=None)
    def best(i, p):
        if i == len(texts):
            return 0.0, ()
        out = None
        for length in range(0, min(len(texts[i]) + EXTRA, len(spoken) - p) + 1):
            tail_cost, tail = best(i + 1, p + length)
            total = matrix(texts[i], spoken[p:p + length])[len(texts[i])][length] + tail_cost
            if out is None or total < out[0] - 1e-9:
                out = (total, ((p, p + length),) + tail)
        return out

    return best(0, 0)


def speech_pieces(audio):
    """整段录音里一段段实际发声的部分。
    门限取 -36dB：说话的峰值远高于此，而句与句之间停顿时的底噪（呼吸、房间）在它以下。比它更低的门限会把停顿漏掉。"""
    info = subprocess.run(["ffmpeg", "-v", "info", "-i", audio, "-af",
                           "aformat=channel_layouts=mono,silencedetect=noise=-36dB:d=0.12", "-f", "null", "-"],
                          capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r"silence_start: ([0-9.]+)", info)]
    ends = [float(x) for x in re.findall(r"silence_end: ([0-9.]+)", info)]
    total = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", audio],
                                 capture_output=True, text=True).stdout.strip())
    pieces, cursor = [], 0.0
    for n, start in enumerate(starts):
        if start - cursor >= 0.05:
            pieces.append((cursor, start))
        cursor = max(cursor, ends[n] if n < len(ends) else total)
    if total - cursor >= 0.05:
        pieces.append((cursor, total))
    return pieces


def refine(audio, outdir, report, tool):
    """识别器给的逐字时间有半秒上下的误差，直接拿它裁会带上前后句的尾巴。这里改成：
    每一句在它大致位置的附近，把“连续几段发声”的各种组合各自单独识别一遍，
    再给每个人取一个总代价最小的分法（每句一段、前后不重叠、不许随便跳过一段真话）：
    代价 = 和台词的读音差 + 长短是否合理 + 离大致位置多远。"""
    pieces = speech_pieces(audio)
    tiny = [b - a < 0.09 for a, b in pieces]
    mono = os.path.join(outdir, "mono.wav")
    os.makedirs(outdir, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", audio, "-ac", "1", "-ar", "48000", mono], check=True)
    cand_dir = os.path.join(outdir, "cand")
    os.makedirs(cand_dir, exist_ok=True)
    wanted = {}  # (i, j) → 文件
    cache = {}

    def recognize(group):
        if group not in wanted:
            i, j = group
            path = os.path.join(cand_dir, f"{i:04d}-{j:04d}.wav")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{pieces[i][0] - 0.04:.3f}",
                            "-to", f"{pieces[j][1] + 0.08:.3f}", "-i", mono, path], check=True)
            wanted[group] = path
        return wanted[group]

    def options(item):
        """这一句附近的候选：(从第几段, 到第几段, 代价)"""
        k = len(item["text"])
        low, high = item["from"] - 1.0, item["to"] + 1.0
        near = [n for n, (a, b) in enumerate(pieces) if b >= low and a <= high]
        out = []
        for n, i in enumerate(near):
            for j in near[n:]:
                a, b = pieces[i][0], pieces[j][1]
                if b - a > min(0.95 * k + 0.6, 3.8):
                    break
                if b - a < max(0.12, 0.10 * k):
                    continue
                said = cache.setdefault((i, j), None)
                if said is None:
                    path = recognize((i, j))
                    result = subprocess.run([tool, path], capture_output=True, text=True).stdout
                    said = "".join(ch for ch in (result.split("\t")[3] if result.count("\t") >= 3 else "")
                                   if ch not in PUNCT and not ch.isspace())
                    cache[(i, j)] = said
                cost = matrix(item["text"], said)[k][len(said)]
                cost += 0.35 * max(0.0, (b - a) - (0.62 * k + 0.30))  # 太长：多半多带了别的东西
                cost += 0.3 * max(0.0, 0.16 * k - (b - a))  # 太短：多半没裁全
                cost += 0.10 * abs((a + b) / 2 - ((item["from"] + item["to"]) / 2))  # 离大致的位置越远越可疑
                cost += 0.25 * (tiny[i] + tiny[j])  # 两头是一小闪的，多半是杂音
                for q in range(i, j):
                    gap = pieces[q + 1][0] - pieces[q][1]
                    if gap >= 0.30:
                        cost += 0.3  # 一句话里隔着这么长的安静，多半是两样东西
                    if gap >= 0.30 and pieces[q][1] - pieces[q][0] < 0.25 and q == i:
                        cost += 0.4  # 开头孤零零一小截，后面才是一句话：那一截是别的话的尾巴
                    if gap >= 0.30 and pieces[j][1] - pieces[j][0] < 0.25 and q == j - 1:
                        cost += 0.4
                cost += 0.6 if not said else 0.0
                out.append((i, j, cost))
        return out

    # 一个人的各句一起取总代价最小的分法：state 是“这一句用到第几段为止”
    for voice in sorted({item["voice"] for item in report}):
        mine = [x for x in report if x["voice"] == voice and not x.get("missing")]
        states = {-1: (0.0, None)}  # 到第几段为止 → (总代价, 上一步)
        steps = []
        for item in mine:
            opts = options(item)
            item["options"] = opts
            nxt = {}
            for i, j, cost in opts:
                for p, (total, back) in states.items():
                    if i <= p:
                        continue  # 不能和上一句抢同一段
                    skipped = sum(1 for q in range(p + 1, i) if not tiny[q])
                    value = total + cost + 0.3 * skipped  # 中间跳过去的每一段真话都要有代价
                    if j not in nxt or value < nxt[j][0] - 1e-9:
                        nxt[j] = (value, (p, (i, j)))
            if not nxt:
                print(f"  v{voice} {item['text']}：附近没找到合适的段")
                item["options"] = []
                nxt = states  # 这一句放弃，不影响后面的
            steps.append(nxt)
            states = nxt
        if states:
            end = min(states, key=lambda j: states[j][0])
            chain = []
            for level in range(len(mine) - 1, -1, -1):
                total, back = steps[level][end]
                if back is None:
                    break
                chain.append(back[1])
                end = back[0]
            chain.reverse()
            for item, (i, j) in zip(mine[-len(chain):], chain):
                item.update({"pieces": [i, j], "from": round(pieces[i][0] - 0.04, 3), "to": round(pieces[j][1] + 0.08, 3),
                             "candidate_heard": cache[(i, j)]})
    for path in wanted.values():
        os.remove(path)
    os.remove(mono)
    os.rmdir(cand_dir)
    print(f"\n精修：{len(pieces)} 段发声，{len(wanted)} 个候选各自识别了一遍")


def silences_of(audio, noise, minimum):
    """整段录音里 0.16 秒以上的停顿"""
    info = subprocess.run(["ffmpeg", "-v", "info", "-i", audio, "-af",
                           f"aformat=channel_layouts=mono,silencedetect=noise={noise}:d={minimum}", "-f", "null", "-"],
                          capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r"silence_start: ([0-9.]+)", info)]
    ends = [float(x) for x in re.findall(r"silence_end: ([0-9.]+)", info)]
    return list(zip(starts, ends))


def plan_ranges(pauses, start, end):
    """一句的时间范围里，实际要取的几段声音：
    边上孤零零的一小截（后面隔着长停顿）不要；中间拖长的停顿压到 0.12 秒；段的两头各留一点余量。"""
    cuts = [(max(start, a), min(end, b)) for a, b in pauses if b > start and a < end]
    bits, cursor = [], start
    for a, b in cuts:
        if a - cursor >= 0.04:
            bits.append((cursor, a))
        cursor = max(cursor, b)
    if end - cursor >= 0.04:
        bits.append((cursor, end))
    if len(bits) >= 2:
        if bits[0][1] - bits[0][0] < 0.12 and bits[1][0] - bits[0][1] >= 0.30:
            bits = bits[1:]
    if len(bits) >= 2:
        if bits[-1][1] - bits[-1][0] < 0.12 and bits[-1][0] - bits[-2][1] >= 0.30:
            bits = bits[:-1]
    ranges = []
    for a, b in bits:
        a, b = a - 0.05, b + 0.07
        if ranges and a - ranges[-1][1] <= 0.12:
            ranges[-1][1] = b
        else:
            ranges.append([a, b])
    return [tuple(r) for r in ranges]


def render(audio, ranges, out):
    """按几段范围取声音拼成一个文件"""
    if len(ranges) == 1:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{ranges[0][0]:.3f}", "-to", f"{ranges[0][1]:.3f}", "-i", audio,
                        "-af", "silenceremove=start_periods=1:start_threshold=-41dB:start_silence=0.05,areverse,"
                               "silenceremove=start_periods=1:start_threshold=-41dB:start_silence=0.05,areverse,apad=pad_dur=0.12",
                        "-ac", "1", "-ar", "44100", out], check=True)
        return
    parts = "".join(f"[0:a]atrim=start={a:.3f}:end={b:.3f},asetpts=PTS-STARTPTS[p{n}];" for n, (a, b) in enumerate(ranges))
    joins = "".join(f"[p{n}]" for n in range(len(ranges)))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", audio, "-filter_complex",
                    parts + joins + f"concat=n={len(ranges)}:v=0:a=1,apad=pad_dur=0.12", "-ac", "1", "-ar", "44100", out], check=True)


def internal_silence(path):
    """裁好的这一句里面有没有明显的停顿（一句话中间不该断开）"""
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                               capture_output=True, text=True).stdout.strip())
    return [(round(a, 2), round(b, 2)) for a, b in silences_of(path, "-36dB", 0.16) if a > 0.05 and b < dur - 0.06]


def main():
    argv = sys.argv[1:]

    def option(name):
        return argv[argv.index(name) + 1] if name in argv else None

    args = [a for n, a in enumerate(argv) if not a.startswith("--") and (n == 0 or not argv[n - 1].startswith("--"))]
    if len(args) < 3:
        raise SystemExit(__doc__)
    audio, transcript, outdir = args[:3]
    os.makedirs(outdir, exist_ok=True)
    chars = parse_transcript(transcript, option("--index"))
    speakers = split_speakers(chars)
    print(f"一共 {len(chars)} 个字，{len(speakers)} 个人：" + "、".join(f"{number} 号" for number, _ in speakers))

    report = []
    for number, mine in speakers:
        mine = [c for c in mine if c[0] not in PUNCT]
        spoken = "".join(c[0] for c in mine)
        total_cost, spans = align_lines(spoken)
        print(f"\n{number} 号玩家：念了 {len(spoken)} 个字，台词 {sum(len(t) for _, t in LINES)} 个字，对得不太上的程度 {total_cost:.2f}")
        print("  听到的是：" + spoken)
        for (key, text), (a, b) in zip(LINES, spans):
            said = spoken[a:b]
            pairs = char_pairs(text, said)
            hit = [a + p for p in pairs if p is not None]
            if not hit:
                print(f"  {text:4s} 没找到对应的字！（这一段听到的是“{said}”）")
                report.append({"voice": number, "key": key, "text": text, "heard": said, "missing": True})
                continue
            first, last = mine[hit[0]], mine[hit[-1]]
            prev_end = mine[hit[0] - 1][2] if hit[0] > 0 else first[1] - 0.5
            next_start = mine[hit[-1] + 1][1] if hit[-1] + 1 < len(mine) else last[2] + 0.5
            cut_in = (prev_end + first[1]) / 2
            cut_out = (last[2] + next_start) / 2
            flag = "" if said == text else f"（听到“{said}”）"
            print(f"  {text:4s} {cut_in:7.2f} – {cut_out:7.2f}  {flag}")
            report.append({"voice": number, "key": key, "text": text, "heard": said, "from": round(cut_in, 3), "to": round(cut_out, 3)})

    json.dump(report, open(os.path.join(outdir, "cuts.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"\n时间表写到 {os.path.join(outdir, 'cuts.json')}。加 --cut 才真的裁。")
    if "--cut" not in argv:
        return

    tool = option("--verify")
    if tool:
        refine(audio, outdir, report, tool)
    trims_path = option("--trims")
    if trims_path:
        # 手工切点：按包络看清了字和字的界线之后定的，优先于机器的结果
        for trim in json.load(open(trims_path, encoding="utf-8")):
            for item in report:
                if item["voice"] == trim["voice"] and item["key"] == trim["key"]:
                    item.update({"from": trim["from"], "to": trim["to"], "manual": trim.get("why", "")})
                    print(f'  v{trim["voice"]} {trim["key"]} 用手工切点 {trim["from"]} – {trim["to"]}：{trim.get("why", "")}')
        print("\n按声音重新定的时间：")
        for item in report:
            if item.get("missing"):
                continue
            print(f'  v{item["voice"]} {item["key"]:15s} {item["from"]:7.2f} – {item["to"]:7.2f}  候选里听成“{item.get("candidate_heard", "")}”')

    pauses = silences_of(audio, "-36dB", 0.16)
    for item in report:
        if item.get("missing"):
            continue
        start, end = item["from"], item["to"]
        clip_dir = os.path.join(outdir, f"v{item['voice']}")
        os.makedirs(clip_dir, exist_ok=True)
        raw = os.path.join(outdir, "raw", f"v{item['voice']}-{item['key']}.wav")
        os.makedirs(os.path.dirname(raw), exist_ok=True)
        # 手工切点是看清楚了定的，原样取；机器定的范围要收拾一下（去碎屑、压短停顿）
        ranges = [(start, end)] if item.get("manual") else plan_ranges(pauses, start, end)
        item["ranges"] = [[round(a, 3), round(b, 3)] for a, b in ranges]
        render(audio, ranges, raw)
        dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", raw],
                                   capture_output=True, text=True).stdout.strip())
        info = subprocess.run(["ffmpeg", "-i", raw, "-af", "volumedetect", "-f", "null", "-"], capture_output=True, text=True).stderr
        mean = float(re.search(r"mean_volume: (-?[0-9.]+) dB", info).group(1))
        peak = float(re.search(r"max_volume: (-?[0-9.]+) dB", info).group(1))
        gain = TARGET_MEAN - mean
        out = os.path.join(clip_dir, f"{item['key']}-1.mp3")
        fade_out = min(0.05, dur / 3)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af",
                        f"volume={gain:.2f}dB,alimiter=limit={10 ** (LIMIT / 20):.4f}:attack=3:release=30,"
                        f"afade=t=in:st=0:d=0.008,afade=t=out:st={dur - fade_out:.3f}:d={fade_out:.3f}",
                        "-ar", "44100", "-ac", "1", "-codec:a", "libmp3lame", "-b:a", "56k", out], check=True)
        gaps = [(round(a, 2), round(b, 2)) for a, b in internal_silence(raw)]
        item.update({"dur": round(dur, 2), "mean": round(mean, 1), "peak": round(peak, 1), "gain": round(gain, 1),
                     "file": out, "inner_gaps": gaps})
    json.dump(report, open(os.path.join(outdir, "cuts.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    print(f"\n裁好了，放在 {outdir} 的 v1… 里：")
    for item in report:
        if item.get("missing"):
            continue
        warn = ""
        if item["dur"] > 2.6:
            warn += "  ← 太长，可能多带了别的字"
        if item["inner_gaps"]:
            warn += f"  ← 中间还有停顿 {item['inner_gaps']}"
        if item.get("manual"):
            warn += f"  ← 手工切点：{item['manual']}"
        print(f'  v{item["voice"]} {item["key"]:15s} {item["dur"]:.2f} 秒  原音量 均值{item["mean"]:6.1f} 峰值{item["peak"]:6.1f}  放大 {item["gain"]:+5.1f} dB{warn}')

    if not tool:
        return
    # 复核：把裁好的每一句单独再识别一遍，看是不是那句台词
    files = [item["file"] for item in report if not item.get("missing")]
    result = subprocess.run([tool] + files, capture_output=True, text=True)
    heard = {}
    for row in result.stdout.splitlines():
        cols = row.split("\t")
        if len(cols) >= 4:
            heard[cols[0]] = "".join(ch for ch in cols[3] if ch not in PUNCT and not ch.isspace())
    print("\n复核（每一句单独再识别一遍）：")
    bad = 0
    for item in report:
        if item.get("missing"):
            continue
        said = heard.get(item["file"], "")
        pairs = char_pairs(item["text"], said)
        score = sum(unlike(item["text"][k], said[p]) for k, p in enumerate(pairs) if p is not None) + abs(len(said) - len(item["text"]))
        mark = "好" if said == item["text"] else ("像" if score < 1.6 else "要听一下")
        if mark == "要听一下":
            bad += 1
        print(f'  v{item["voice"]} {item["key"]:15s} 台词“{item["text"]}”  单独识别成“{said or "（没听出字）"}”  {mark}')
        item["verified_as"] = said
    json.dump(report, open(os.path.join(outdir, "cuts.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"\n需要你亲耳听一下的有 {bad} 句。")


main()
