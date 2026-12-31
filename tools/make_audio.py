# /// script
# dependencies = ["numpy"]
# ///
"""Synthesises every sound in REDLINE from scratch, on a Mac with ffmpeg.  Run:  uv run tools/make_audio.py
   Effects and movement loops are packed into one file, public/audio/sounds.m4a, and src/audio/bank.ts says where each
   one lies in it. The music is four stems of its own: music_pad, music_bass, music_drums and music_arp."""
import numpy as np, wave, os, subprocess, tempfile
SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "audio")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(11)

# A browser may or may not cut the silence that an AAC encoder puts before the sound. Every file is made to survive
# both: the bank starts with a click at a known time, and every loop runs on for a moment before and after itself.
CLICK = .02     # when the click in the bank peaks
GAP = .06       # silence between two sounds in the bank, and how far a loop in it runs on
RUN_ON = .15    # how far a stem runs on
bank = []       # (name, sound, is it a loop)

def level(x, peak):
    x = np.asarray(x, float)
    x = np.repeat(x[:, None], 2, 1) if x.ndim == 1 else x
    return x / (np.abs(x).max() or 1.0) * peak

def save(name, x, peak=0.9):
    """Put a sound into the bank, without the end that nobody can hear."""
    x = level(x, peak); n = np.nonzero(np.abs(x).max(1) > peak*.002)[0][-1] + 1
    x = x[:n]; fade = min(n, int(.012*SR)); x[-fade:] *= np.linspace(1, 0, fade)[:, None]
    bank.append((name, x, False))

def save_loop(name, x, peak): bank.append((name, level(x, peak), True))

def run_on(x, s): n = int(s*SR); return np.concatenate([x[-n:], x, x[:n]])

def encode(name, x, quality):
    """AAC with Apple's encoder. quality: 0 is best, 14 is smallest."""
    with tempfile.NamedTemporaryFile(suffix=".wav") as f:
        with wave.open(f.name, "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((np.clip(x, -1, 1)*32767).round().astype("<i2").tobytes())
        to = os.path.join(OUT, name + ".m4a")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f.name, "-c:a", "aac_at", "-aac_at_mode", "vbr",
                        "-q:a", str(quality), "-map_metadata", "-1", "-movflags", "+faststart", to], check=True)
        print(f"{name:12s} {len(x)/SR:6.2f} s {os.path.getsize(to)/1024:7.1f} KB")

def pack(quality):
    """Lay the bank out in one file and write down where everything is."""
    click = np.zeros((int(.2*SR), 2)); t = np.arange(len(click))/SR
    click[:, :] = (.9*np.exp(-((t - CLICK)*SR/3)**2))[:, None]
    parts, at, rows = [click], len(click), []
    for name, x, loop in bank:
        lead = int(GAP*SR) if loop else 0
        y = np.concatenate([run_on(x, GAP) if loop else x, np.zeros((int(GAP*SR), 2))])
        rows.append(f"\t{name}: [{round((at + lead)/SR - CLICK, 5):.9g}, {round(len(x)/SR, 5):.9g}],")
        parts.append(y); at += len(y)
    encode("sounds", np.concatenate(parts), quality)
    with open(os.path.join(ROOT, "src", "audio", "bank.ts"), "w") as f:
        f.write("// Written by tools/make_audio.py, together with public/audio.\n\n")
        f.write("/** Where each sound lies in sounds.m4a: seconds after the click at its start, and how long it is. */\n")
        f.write("export const BANK = {\n" + "\n".join(rows) + "\n} as const;\n\n")
        f.write("/** Length of each music stem, seconds. All fit into the longest a whole number of times. */\n")
        f.write("export const STEMS = { " + ", ".join(f"{k}: {v:g}" for k, v in stems.items()) + " } as const;\n\n")
        f.write(f"/** Every stem file starts this many seconds before its loop does. */\nexport const RUN_ON = {RUN_ON};\n")

stems = {}
def save_stem(name, x, peak, quality):
    stems[name] = len(x)/SR; encode("music_" + name, run_on(level(x, peak), RUN_ON), quality)

def filt(x, lo=None, hi=None, o=2):
    n = x.shape[0]; X = np.fft.rfft(x, axis=0); f = np.fft.rfftfreq(n, 1/SR) + 1e-9
    H = np.ones_like(f)
    if hi: H *= 1/np.sqrt(1 + (f/hi)**(2*o))
    if lo: H *= 1/np.sqrt(1 + (lo/f)**(2*o))
    if x.ndim == 2: H = H[:, None]
    return np.fft.irfft(X*H, n, axis=0)

def T(s): return np.arange(int(s*SR))/SR
def noise(s): return rng.standard_normal(int(s*SR))
def ex(t, d, a=0.002): return np.minimum(t/a, 1)*np.exp(-t/d)
def sweep(t, f0, f1, k): return np.sin(2*np.pi*np.cumsum(f1+(f0-f1)*np.exp(-t/k))/SR)
def verb(x, dur=1.6, wet=0.3, hi=6000, circ=False):
    n = x.shape[0]; m = n if circ else n+int(dur*SR)
    st = np.zeros((m, 2)); st[:n] = x if x.ndim == 2 else x[:, None]
    L = min(m, int(dur*SR)); ir = np.zeros((m, 2)); t = np.arange(L)/SR
    ir[:L] = rng.standard_normal((L, 2))*np.exp(-t/(dur/5))[:, None]; ir = filt(ir, 180, hi)
    ir /= np.sqrt((ir**2).sum(0))
    w = np.fft.irfft(np.fft.rfft(st, axis=0)*np.fft.rfft(ir, axis=0), m, axis=0)
    return st + w*wet

# ---------------------------------------------------------------- foley
for i in range(8):  # heel, sole, and the scrape of the toe a moment later
    t = T(.17); p = 1 + rng.uniform(-.12, .12); toe = rng.uniform(.022, .036)
    x = sweep(t, 150*p, 58*p, .018)*ex(t, .030)*1.0
    x += filt(noise(.17), 350, 2600*p*rng.uniform(.9, 1.15), 2)*ex(t, .016, .001)*rng.uniform(.65, .85)
    x += filt(noise(.17), 2500, 8000)*ex(np.maximum(t-toe, 0), .018)*(t > toe)*rng.uniform(.13, .24)
    save(f"step_{i}", x, .8)
for i in range(6):
    t = T(.16); p = 1 + rng.uniform(-.1, .1)
    x = sweep(t, 260*p, 110*p, .015)*ex(t, .022) + filt(noise(.16), 900, 5200*p)*ex(t, .020, .001)*1.1
    save(f"wall_{i}", x, .8)
t = T(.38); x = filt(noise(.38), 300, 1900)*np.sin(np.pi*np.clip(t/.38, 0, 1))**2*np.exp(-t*4) + sweep(t, 190, 80, .03)*ex(t, .04)*.7
save("jump", x, .7)
t = T(.34); x = filt(noise(.34), 700, 4200)*np.exp(-((t-.09)/.06)**2) + sweep(t, 330, 130, .02)*ex(t, .03)*.9
save("walljump", x, .75)
t = T(.3); x = sweep(t, 130, 46, .03)*ex(t, .07) + filt(noise(.3), 200, 2200)*ex(t, .035)*.7
save("land", x, .85)
t = T(.8); x = sweep(t, 120, 32, .05)*ex(t, .20)*1.3 + filt(noise(.8), 120, 1500)*ex(t, .09)*.9 + filt(noise(.8), 1500, 6000)*ex(t, .03)*.4
save("land_hard", np.tanh(x*1.6), .95)
t = T(.62); e = np.exp(-((t-.10)/.06)**2) + .8*np.exp(-((t-.30)/.09)**2)
x = filt(noise(.62), 180, 1500)*e + sweep(t, 110, 48, .05)*ex(t, .09)*1.2
save("roll", x, .85)
t = T(.36); x = sweep(t, 420, 170, .012)*ex(t, .020)*.8 + filt(noise(.36), 1200, 6000)*ex(t, .014, .001) + filt(noise(.36), 250, 1700)*np.exp(-((t-.15)/.08)**2)*.8
save("vault", x, .8)
t = T(.42); x = filt(noise(.42), 260, 1500)*np.exp(-((t-.12)/.07)**2) + .7*filt(noise(.42), 260, 1500)*np.exp(-((t-.29)/.05)**2) + sweep(t, 300, 120, .02)*ex(t, .03)*.6
save("mantle", x, .75)
n = noise(2.0); lf = 1 + .35*np.sin(2*np.pi*7*T(2.0)) + .2*np.sin(2*np.pi*19*T(2.0))
save_loop("slide_loop", filt(n, 500, 3200)*lf + filt(n, 90, 260)*.9, .7)
n = np.stack([noise(6.0), noise(6.0)], 1); t = T(6.0)[:, None]
w = filt(n, 120, 620, 1)*(1+.35*np.sin(2*np.pi*t/3)) + filt(n, 900, 2600, 2)*.55*(1+.5*np.sin(2*np.pi*t/2+1))
save_loop("wind_loop", w, .7)
t = T(2.0); x = sum(np.sin(2*np.pi*f*t + 2.0*np.sin(2*np.pi*31*t))*a for f, a in [(420, .5), (842, .35), (1690, .2), (2530, .12)]) + filt(noise(2.0), 1500, 7000)*.5
save_loop("zip_loop", x*(1+.25*np.sin(2*np.pi*31*t)), .5)
for i, (c, o) in enumerate([(850, 0), (1250, 1)]):
    d = .55; t = T(d); e = np.sin(np.pi*np.clip(t/(d*.8), 0, 1))**1.5
    save(f"breath_{i}", (filt(noise(d), c*.7, c*1.5, 3) + filt(noise(d), 2300, 3600, 3)*.5)*e, .5)

# the echo of the city that every effect gets a little of: a few near walls, then a tail that darkens as it fades
t = T(1.1); far = np.stack([noise(1.1), noise(1.1)], 1)
x = filt(far, 500, 5000)*np.exp(-t/.075)[:, None] + filt(far[::-1], 120, 1100)*np.exp(-t/.21)[:, None]*.55
x *= np.clip((t-.022)/.004, 0, 1)[:, None]
for at in (.024, .031, .043, .058):
    for side in (0, 1): x[int((at + side*rng.uniform(.001, .005))*SR), side] += 2.2
save("room", x, .8)

# ---------------------------------------------------------------- crystal
def shatter(d, dens, base, seed, body=1.0):
    r = np.random.default_rng(seed); n = int(d*SR); x = np.zeros((n, 2)); t = np.arange(n)/SR
    for _ in range(dens):
        s = int((r.exponential(d*.13))*SR)
        if s > n-600: continue
        f = base*2**r.uniform(0, 2.6); dc = r.uniform(.015, .12); L = min(n-s, int(dc*7*SR)); tt = np.arange(L)/SR
        g = np.sin(2*np.pi*f*tt + r.uniform(0, 6))*np.exp(-tt/dc)*r.uniform(.15, 1)*np.exp(-s/SR*2.2)
        pan = r.uniform(.15, .85); x[s:s+L, 0] += g*(1-pan); x[s:s+L, 1] += g*pan
    nb = np.stack([noise(d), noise(d)], 1); x += filt(nb, 2200, 11000)*ex(t, .05, .001)[:, None]*3.2*body
    x += (sweep(t, 170, 50, .03)*ex(t, .09))[:, None]*3.5*body
    return x
save("shatter_0", verb(shatter(1.5, 130, 1500, 1), 1.2, .25), .9)
save("shatter_1", verb(shatter(1.4, 110, 1800, 2), 1.2, .25), .9)
c = shatter(1.8, 90, 1900, 5, .6); t = T(1.8)
for k, f in enumerate([523.25, 783.99, 1174.66, 1567.98]):
    c += (np.sin(2*np.pi*f*t)*ex(np.maximum(t-k*.045, 0), .5)*(t > k*.045))[:, None]*2.4
save("core", verb(c, 1.8, .4), .85)
b = shatter(3.0, 420, 1100, 9, 1.6); t = T(3.0); b += (sweep(t, 110, 28, .12)*ex(t, .7))[:, None]*9
save("win", verb(b, 2.6, .5), .97)
t = T(1.1); x = sweep(t, 90, 24, .16)*ex(t, .4)*1.5 + filt(noise(1.1), 300, 5000)*ex(t, .09)*.8 + np.sign(np.sin(2*np.pi*47*t))*ex(t, .16)*.35
save("death", verb(np.tanh(x*2), 1.2, .3), .9)
t = T(.9); x = sweep(t, 105, 38, .05)*ex(t, .26)*1.6 + filt(noise(.9), 900, 6000)*ex(t, .025)*.8
save("hit", verb(np.tanh(x*2.2), 1.6, .35, 3000), .95)
t = T(.7); x = np.sin(2*np.pi*np.cumsum(170+760*(1-np.exp(-t/.14)))/SR)*ex(t, .2) + filt(noise(.7), 700, 4500)*np.exp(-((t-.1)/.09)**2)*.5
save("spring", verb(x, .9, .25), .85)
for i, (a, z) in enumerate([(620, 930), (930, 620)]):
    t = T(.22); x = np.sin(2*np.pi*np.where(t < .055, a, z)*t)*ex(np.where(t < .055, t, t-.055), .05) + filt(noise(.22), 2500, 9000)*ex(t, .012)*.5
    save(f"flip_{i}", verb(x, .6, .2), .7)
t = T(1.5); x = filt(noise(1.5), 40, 260)*np.sin(np.pi*np.clip(t/1.3, 0, 1))*3 + sweep(np.maximum(t-1.1, 0), 90, 35, .05)*(t > 1.1)*ex(np.maximum(t-1.1, 0), .15)*3
for k, f in enumerate([392, 587.33, 880]): x += np.sin(2*np.pi*f*t)*ex(np.maximum(t-k*.09, 0), .6)*(t > k*.09)*.5
save("gate", verb(x, 1.4, .35), .85)
t = T(.6); x = sweep(t, 85, 30, .04)*ex(t, .16)*2 + filt(noise(.6), 150, 2400)*ex(t, .05)
save("slam", verb(np.tanh(x*2), 1.2, .3, 2500), .9)
t = T(.5); x = filt(noise(.5), 200, 1300)*np.minimum(t/.05, 1)*np.exp(-t*5) + sweep(t, 75, 40, .1)*ex(t, .15)
save("crumble", x, .7)
t = T(.07); save("ui_move", np.sin(2*np.pi*1250*t)*ex(t, .012), .4)
t = T(.3); save("ui_ok", verb(np.sin(2*np.pi*620*t)*ex(t, .05) + np.sin(2*np.pi*930*t)*ex(np.maximum(t-.05, 0), .08)*(t > .05), .6, .3), .55)
t = T(.8); save("checkpoint", verb(sum(np.sin(2*np.pi*f*t)*ex(np.maximum(t-k*.07, 0), .22)*(t > k*.07) for k, f in enumerate([587.33, 880, 1174.66])), 1.0, .35), .5)
t = T(3.0); x = filt(noise(3.0), 30, 140, 2)*2.2 + filt(noise(3.0), 1800, 5200, 2)*.10*(1+np.sin(2*np.pi*t*3)); save_loop("void_loop", np.tanh(x), .8)

# ---------------------------------------------------------------- adaptive music: four stems, one 32 s loop
BPM = 120; B = 60/BPM; BARS = 16; N = int(BARS*4*B*SR)
def put(buf, at, x, g=1.0, pan=.5):
    n = len(buf); idx = (int(at*SR) + np.arange(len(x))) % n
    np.add.at(buf[:, 0], idx, x*g*np.sqrt(1-pan)); np.add.at(buf[:, 1], idx, x*g*np.sqrt(pan))
mt = lambda m: 440*2**((m-69)/12)
def saw(f, t, ph=0):
    out = np.zeros_like(t); k = 1
    while k*f < 9000 and k < 26: out += np.sin(2*np.pi*k*f*t + ph*k)/k; k += 1
    return out*.6
# F  G  Am Am | F  G  Em Am   (2 bars each)
CH = [([53, 57, 60, 64, 67], 41), ([55, 59, 62, 66-2, 69], 43), ([57, 60, 64, 67, 71], 45), ([57, 60, 64, 67, 72], 45),
      ([53, 57, 60, 64, 69], 41), ([55, 59, 62, 67, 71], 43), ([52, 55, 59, 62, 67], 40), ([57, 60, 64, 69, 71], 45)]
# the bass steps back for every kick, and is out of the way 6 ms before it: any faster would click
bt = np.arange(N)/SR % B; side = .35 + .65*np.minimum(np.clip(bt/.26, 0, 1)**.8, np.sin(np.pi/2*np.clip((B-bt)/.006, 0, 1)))
pad = np.zeros((N, 2))
for i, (c, r) in enumerate(CH):
    d = 8*B + 1.6; t = T(d); e = np.clip(t/1.1, 0, 1)*np.clip((d-t)/1.6, 0, 1)
    for j, m in enumerate(c):
        for det, pan in [(-.06, .15), (.05, .85), (0.0, .5)]:
            put(pad, i*8*B, saw(mt(m+det), t, rng.uniform(0, 6))*e, .16, pan)
    put(pad, i*8*B, np.sin(2*np.pi*mt(r-12)*t)*e, .5)
pt = np.arange(N)/SR; l = (.5+.5*np.sin(2*np.pi*pt/16-1.2))[:, None]
pad = filt(pad, 60, 620)*(1-l*.6) + filt(pad, 60, 1900)*l*.75
save_stem("pad", verb(pad, 3.6, .7, 4000, True), .62, 10)
bass = np.zeros((N, 2)); pat = [1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1]
for bar in range(BARS):
    r = CH[bar//2][1]
    for s in range(16):
        if not pat[s]: continue
        t = T(.24); m = r - 0 + (12 if s in (6, 14) else 0); f = mt(m-12) if m > 40 else mt(m)
        x = np.tanh((saw(f*2, t)*.5 + np.sin(2*np.pi*f*t)*1.0)*1.6)*ex(t, .11, .004)
        put(bass, (bar*16+s)*B/4, x, .8 if s % 4 else 1.0)
bass = filt(bass, 36, 900, 2)*side[:, None]
for bar in range(BARS):
    c = CH[bar//2][0]
    for s in (0, 3, 6, 10, 13):
        t = T(.5)
        for j, m in enumerate(c[1:4]): put(bass, (bar*16+s)*B/4, filt(saw(mt(m+12), t), 200, 1500)*ex(t, .10, .003), .16, .3+.2*j)
save_stem("bass", verb(bass, 1.4, .16, 3000, True), .72, 10)
dr = np.zeros((N//4, 2))  # the beat repeats every four bars
def kick(): t = T(.34); return np.tanh((sweep(t, 190, 44, .022)*ex(t, .13, .001) + filt(noise(.34), 2000, 7000)*ex(t, .004)*.4)*1.8)
def clap(): t = T(.3); return filt(noise(.3), 1000, 5200)*(ex(t, .07)+sum(ex(np.maximum(t-d, 0), .008)*(t > d) for d in (.0, .011, .022)))
def hat(d): t = T(.16); return filt(noise(.16), 7500, 15000, 3)*ex(t, d, .001)
for bar in range(BARS//4):
    for q in range(4):
        put(dr, (bar*4+q)*B, kick(), 1.0)
        if q % 2: put(dr, (bar*4+q)*B, clap(), .34, .52)
        put(dr, (bar*4+q+.5)*B, hat(.05), .42, .6)
    for s in range(16): put(dr, (bar*16+s)*B/4 + (.012 if s % 2 else 0), hat(.014), .20 if s % 4 else .1, .35 if s % 2 else .65)
    if bar % 2: put(dr, (bar*4+3.75)*B, kick(), .55)
    if bar % 4 == 3:
        for k in range(4): put(dr, (bar*4+3+k*.25)*B, clap(), .10+.06*k, .3+.12*k)
save_stem("drums", verb(dr, .8, .10, 6000, True), .85, 7)
arp = np.zeros((N, 2)); seq = [0, 2, 4, 1, 3, 2, 4, 3, 0, 3, 4, 2, 1, 4, 3, 2]
for bar in range(BARS):
    c = CH[bar//2][0]
    for s in range(16):
        m = c[seq[(s + bar*3) % 16]] + (24 if (s+bar) % 5 == 0 else 12); t = T(.5)
        x = (np.sin(2*np.pi*mt(m)*t + 1.6*np.exp(-t/.05)*np.sin(2*np.pi*mt(m)*2*t)) + .3*saw(mt(m), t))*ex(t, .13, .003)
        g = .5 + .5*np.sin(2*np.pi*(bar*16+s)/64)**2
        for k in range(4): put(arp, ((bar*16+s) + k*3)*B/4, x, g*.42**k, .5 + (.34 if (s+k) % 2 else -.34))
mel = [(0, 76), (3, 79), (6, 81), (12, 79), (16, 83), (22, 81), (24, 79), (32, 84), (38, 83), (40, 79), (44, 76), (48, 81)]
for rep in (0, 1):
    for at, m in mel:
        t = T(1.8); v = np.sin(2*np.pi*mt(m)*t + .012*mt(m)/5*np.sin(2*np.pi*5.2*t)) + .35*np.sin(4*np.pi*mt(m)*t)
        put(arp, rep*16*B*2/2*2 + at*B/2*1.0, v*np.clip(t/.06, 0, 1)*np.exp(-t/.7), .55, .5)
save_stem("arp", verb(filt(arp, 220, 7000), 2.4, .45, 7000, True), .62, 9)
pack(9)
