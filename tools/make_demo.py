"""Generate a made-up rider's ride history (for the landing-page preview). Not real data."""
import json, random, math, datetime as dt, sys
random.seed(7)
S = json.load(open(sys.argv[1]))['stations']
home = ['Berry St & N 8 St', 'Bedford Ave & S 9 St', 'Berry St & N 4 St']
work = ['E 11 St & Broadway', 'E 10 St & 5 Ave']
fun = ['MacDougal St & Washington Sq', 'Allen St & Rivington St', 'Front St & Jay St', '6 Ave & Broome St', 'Bridge St & Front St',
       'Grand St & Greene St', 'Canal St & Rutgers St', 'Boerum St & Broadway', 'LaGuardia Pl & W 3 St']
def hav(a, b):
    R = 3958.8; la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))
rides = []
def ride(t, s, e):
    mi = hav(S[s], S[e]) * 1.15
    dur = max(3, round(mi / random.uniform(8.5, 11.5) * 60))
    end = t + dt.timedelta(minutes=dur)
    rate = 0.27 if t.year == 2026 else 0.25
    ch = round(rate * dur, 2); tax = round(ch * 0.08875, 2); tot = round(ch + tax, 2)
    f = lambda d: d.strftime('%I:%M %p').lstrip('0')
    bike = f"{random.randint(200, 899)}-{random.randint(1000, 9999)}"
    rides.append(dict(index=len(rides), expanded=True, text='\n'.join([
        t.strftime('%B ') + str(t.day) + t.strftime(', %Y'), f'Price:\xa0${tot:.2f}', f'Start Time:\xa0{f(t)}', f'Duration:\xa0{dur} min', bike,
        'YOUR TRIP', s, f'Started at {f(t)}', e, f'Ended at {f(end)}', 'Free unlock', '$0.00',
        f'Ebike ride (${rate} per min for {dur} min)', f'${ch:.2f}', 'NYC Sales Tax', f'${tax:.2f}', 'Total', f'${tot:.2f}'])))
d = dt.datetime(2025, 9, 1)
while d < dt.datetime(2026, 12, 10):
    season = 1.0 if d.month in (5, 6, 7, 8, 9, 10) else 0.45
    wd = d.weekday()
    if wd < 5 and random.random() < 0.55 * season:
        t = d.replace(hour=8, minute=random.randint(20, 59)); ride(t, random.choice(home[:2]), work[0] if random.random() < .8 else work[1])
        if random.random() < 0.6:
            t = d.replace(hour=random.choice([17, 18, 18, 19]), minute=random.randint(0, 59)); ride(t, random.choice(work), random.choice(home))
    if random.random() < (0.5 if wd >= 5 else 0.12) * season:
        a = random.choice(fun); t = d.replace(hour=random.choice([11, 13, 15, 20, 22, 23]), minute=random.randint(0, 59))
        ride(t, random.choice(home), a)
        if random.random() < .7: ride(t + dt.timedelta(hours=random.randint(2, 4)), a, random.choice(home))
    d += dt.timedelta(days=1)
rides.sort(key=lambda r: dt.datetime.strptime(r['text'].split('\n')[0], '%B %d, %Y'), reverse=True)
json.dump(rides, open(sys.argv[2], 'w'))
print(len(rides), sum(1 for r in rides if '2026' in r['text'].split('\n')[0]))
