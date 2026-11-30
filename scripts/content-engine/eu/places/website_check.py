"""Website check for food places and stays in AT, IT, HR. Resumable; writes files only.

    python website_check.py                 # start or resume (safe to stop with Ctrl-C any time)
    python website_check.py --limit 200     # a sample
    python website_check.py --status        # progress only

Same checks as the Slovenian job (app repo, scripts/content-engine/website_check.py),
adapted for tens of thousands of sites and a file instead of a table:

  - Polite: 8 requests at a time, never two at once to the same host and at least
    3 seconds between requests to one host, User-Agent "zyflow-content-engine",
    12 second timeout, only the first 64 KB of a page is read. No personal data is sent.
  - Order: the border ring first (Kaernten, Friuli Venezia Giulia, Istra), then the rest
    of Austria, Croatia, Italy.
  - Resumable: every result is appended to work/website_state.jsonl as soon as it is in.
    A restart skips addresses already done.
  - A dead verdict needs two failures: a failed name lookup, timeout, refused connection
    or server error is checked again in a second pass after the first pass ends
    (the Slovenian job does the same across monthly runs). A 404/410 is dead at once.
  - Facebook and Instagram addresses are not fetched (they answer robots with a login
    page either way); they are marked social_only.

Per address (see build_output.py for how it feeds high_confidence):
  answers, http_status, error, final_url, original_domain, final_domain, domain_changed,
  page_title, suspect_reason ('gambling_page' | 'domain_for_sale'), social_only,
  root_answers (only when the linked page gave 404/410: does the site's home page answer),
  flag: ok | dead | dead_page_site_answers | parked_or_for_sale | gambling_page | social_only |
        redirect_social | redirect_platform | redirect_other_domain
"""
from __future__ import annotations

import argparse
import collections
import datetime
import html
import json
import re
import signal
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import pyarrow.parquet as pq
import tldextract

from common import USER_AGENT, WORK, ring

TIMEOUT = 12
WORKERS = 8
HOST_SPACING_S = 3.0
MAX_BYTES = 64 * 1024
ALIVE_BUT_REFUSING = {401, 403, 405, 406, 429, 999}
DEFINITIVE = {"http_404", "http_410"}
STATE = WORK / "website_state.jsonl"
ORDER = ["AT", "IT", "HR"]          # rings in this order, then the rest:
REST_ORDER = ["AT", "HR", "IT"]

SOCIAL = {"facebook.com", "fb.com", "fb.me", "instagram.com"}
PLATFORMS = {"booking.com", "airbnb.com", "airbnb.it", "airbnb.at", "airbnb.de", "airbnb.hr",
             "tripadvisor.com", "tripadvisor.it", "tripadvisor.at", "tripadvisor.de",
             "expedia.com", "hotels.com", "agoda.com", "holidaycheck.de", "trivago.com",
             "google.com", "goo.gl", "linktr.ee", "wixsite.com", "business.site", "tiscali.it",
             "thefork.com", "thefork.it", "tuttocitta.it", "paginegialle.it"}

_extract = tldextract.TLDExtract(suffix_list_urls=())  # bundled list, no download

GAMBLING = re.compile(
    r"online\s+casino|spletn\w*\s+(casino|igralnic)|casino\s+za\s+pravi\s+denar|"
    r"\bslot\b|slot\d+|gacor|scatter|uradna\s+spletna\s+igralnica|najboljši\s+casino|"
    r"casin[oò]\s+online|online\s+casinos?\s+(in\s+)?(österreich|italia|hrvatska)|"
    r"\bbetting\b|scommesse|sportwetten", re.I)
FOR_SALE = re.compile(
    r"domain\s+(is\s+)?for\s+sale|for\s+sale\s*\||domain\s+auction|domain\s+details|"
    r"expired\s*domain|seasoned\s+\.\w+\s+domain|domena\s+(je\s+)?naprodaj|parked|"
    r"domain\s+(steht\s+)?zum\s+verkauf|dominio\s+in\s+vendita|domena\s+je\s+na\s+prodaju|"
    r"this\s+domain\s+(may\s+be|is)\s+(for\s+sale|available)|buy\s+this\s+domain", re.I)
MARKETPLACES = {"sedo.com", "dynadot.com", "expireddomains.com", "spaceship.com", "dan.com",
                "afternic.com", "godaddy.com", "parkingcrew.net", "bodis.com", "hugedomains.com"}

_UNVERIFIED = ssl.create_default_context()
_UNVERIFIED.check_hostname = False
_UNVERIFIED.verify_mode = ssl.CERT_NONE


def registered_domain(url: str | None) -> str | None:
    if not url:
        return None
    e = _extract(url)
    return (e.top_domain_under_public_suffix or None) if e.suffix else None


def clean_url(raw: str | None) -> str | None:
    u = raw.strip().split()[0].split(";")[0] if raw and raw.strip() else ""
    if not u:
        return None
    if not re.match(r"^https?://", u, re.I):
        u = "http://" + u.lstrip("/")
    try:
        p = urllib.parse.urlsplit(u)
        if not (p.hostname and "." in p.hostname):
            return None
        if not p.hostname.isascii():  # rehbockhütte.at -> xn--rehbockhtte-...
            host = p.hostname.encode("idna").decode("ascii")
            netloc = host + (f":{p.port}" if p.port else "")
            u = urllib.parse.urlunsplit((p.scheme, netloc, p.path, p.query, p.fragment))
        return u
    except (ValueError, UnicodeError):
        return None


def suspect(title: str | None, final_domain: str | None) -> str | None:
    if final_domain and final_domain.lower() in MARKETPLACES:
        return "domain_for_sale"
    if title and FOR_SALE.search(title):
        return "domain_for_sale"
    if title and GAMBLING.search(title):
        return "gambling_page"
    return None


def classify_error(e: Exception) -> str:
    reason = getattr(e, "reason", e)
    if isinstance(reason, ssl.SSLError) or "CERTIFICATE" in str(reason).upper():
        return "tls"
    if isinstance(reason, socket.gaierror):
        return "dns"
    if isinstance(reason, (socket.timeout, TimeoutError)) or "timed out" in str(reason):
        return "timeout"
    if isinstance(reason, ConnectionError):
        return "connection"
    return type(reason).__name__.lower()[:40]


def fetch(url: str, verify: bool = True):
    req = urllib.request.Request(url, headers={
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "de,it,hr,en;q=0.8",
    })
    with urllib.request.urlopen(req, timeout=TIMEOUT, context=None if verify else _UNVERIFIED) as r:
        return r.status, r.geturl(), r.read(MAX_BYTES)


def flag_of(r: dict) -> str:
    if r.get("social_only"):
        return "social_only"
    if not r["answers"]:
        return "dead_page_site_answers" if r.get("root_answers") else "dead"
    if r["suspect_reason"] == "domain_for_sale":
        return "parked_or_for_sale"
    if r["suspect_reason"] == "gambling_page":
        return "gambling_page"
    if r["domain_changed"]:
        fd = (r["final_domain"] or "").lower()
        if fd in SOCIAL:
            return "redirect_social"
        if fd in PLATFORMS:
            return "redirect_platform"
        return "redirect_other_domain"
    return "ok"


def check(url: str, wait_host) -> dict:
    res = dict(url=url, answers=False, http_status=None, error=None, final_url=None,
               original_domain=registered_domain(url), final_domain=None,
               domain_changed=False, page_title=None, suspect_reason=None, social_only=False)
    if (res["original_domain"] or "").lower() in SOCIAL:
        res.update(social_only=True, answers=None, flag="social_only")
        return res
    body, verify = b"", True
    for attempt in (1, 2, 3):
        wait_host()
        try:
            status, final, body = fetch(url, verify)
            res.update(answers=True, http_status=status, final_url=final,
                       error=None if verify else "certificate")
            break
        except urllib.error.HTTPError as e:
            res.update(http_status=e.code, final_url=e.geturl(), error=f"http_{e.code}",
                       answers=e.code in ALIVE_BUT_REFUSING)
            if res["answers"]:
                res["error"] = None if verify else "certificate"
                break
            if e.code < 500 or attempt >= 2:
                break
        except Exception as e:  # noqa: BLE001  dns, tls, timeout, reset ...
            res["error"] = classify_error(e)
            if res["error"] == "tls" and verify:
                verify = False
                continue
            if attempt >= 2:
                break
    if res["error"] in DEFINITIVE and urllib.parse.urlsplit(url).path not in ("", "/"):
        # the linked page is gone; does the site itself still answer? (information only:
        # the address we would link to is still dead, as in the Slovenian rule)
        root = urllib.parse.urlunsplit(urllib.parse.urlsplit(url)[:2] + ("/", "", ""))
        try:
            wait_host()
            fetch(root, verify)
            res["root_answers"] = True
        except urllib.error.HTTPError as e:
            res["root_answers"] = e.code in ALIVE_BUT_REFUSING
        except Exception:  # noqa: BLE001
            res["root_answers"] = False
    if res["answers"] and body:
        text = body.decode("utf-8", "replace")
        m = re.search(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
        if m:
            res["page_title"] = html.unescape(re.sub(r"\s+", " ", m.group(1)).strip())[:200] or None
        m = re.search(r"<meta[^>]+http-equiv=[\"']?refresh[\"']?[^>]+content=[\"']?\s*(\d+)\s*;\s*url=([^\"'>\s]+)",
                      text, re.I)
        if m and int(m.group(1)) <= 5:
            res["final_url"] = urllib.parse.urljoin(res["final_url"], html.unescape(m.group(2)))
    if res["final_url"]:
        res["final_domain"] = registered_domain(res["final_url"])
        res["domain_changed"] = bool(
            res["original_domain"] and res["final_domain"]
            and res["original_domain"].lower() != res["final_domain"].lower())
    if res["answers"]:
        res["suspect_reason"] = suspect(res["page_title"], res["final_domain"])
    res["flag"] = flag_of(res)
    return res


# --- queue ------------------------------------------------------------------------------
def all_urls() -> list[tuple[str, str, str | None]]:
    """(url, country, ring) in check order, one entry per distinct address."""
    first: dict[str, tuple[str, str | None]] = {}
    for cc in ORDER:
        for p in pq.read_table(WORK / f"places_{cc}.parquet",
                               columns=["website", "lon", "lat"]).to_pylist():
            u = clean_url(p["website"])
            if not u:
                continue
            rg = ring(cc, p["lon"], p["lat"]) if p["lon"] is not None else None
            if u not in first or (rg and not first[u][1]):
                first[u] = (cc, rg)
    rank_ring = {cc: i for i, cc in enumerate(ORDER)}
    rank_rest = {cc: i for i, cc in enumerate(REST_ORDER)}
    items = [(u, cc, rg) for u, (cc, rg) in first.items()]
    items.sort(key=lambda t: (0, rank_ring[t[1]]) if t[2] else (1, rank_rest[t[1]]))
    return items


def read_state() -> dict[str, dict]:
    """url -> latest result (pass 2 overrides pass 1)."""
    out: dict[str, dict] = {}
    if STATE.exists():
        with STATE.open() as f:
            for line in f:
                try:
                    r = json.loads(line)
                except json.JSONDecodeError:
                    continue  # a line cut off by a hard stop
                if r["url"] not in out or r.get("pass", 1) >= out[r["url"]].get("pass", 1):
                    out[r["url"]] = r
    return out


def needs_second_pass(r: dict) -> bool:
    return (r.get("pass", 1) == 1 and r["answers"] is False and r["error"] not in DEFINITIVE)


class Scheduler:
    """Hands out addresses in order, skipping hosts that are busy or were hit just now."""

    def __init__(self, items):
        self.items = collections.deque(items)
        self.lock = threading.Lock()
        self.busy: set[str] = set()
        self.last: dict[str, float] = {}

    @staticmethod
    def host(url: str) -> str:
        return (urllib.parse.urlsplit(url).hostname or "").lower()

    def take(self):
        while True:
            with self.lock:
                if not self.items:
                    return None
                now = time.monotonic()
                for i in range(min(len(self.items), 400)):
                    it = self.items[i]
                    h = self.host(it[0])
                    if h not in self.busy and now - self.last.get(h, 0) >= HOST_SPACING_S:
                        del self.items[i]
                        self.busy.add(h)
                        return it
            time.sleep(0.2)

    def wait_host(self, url: str) -> None:
        """Before each request (including retries) keep the spacing for this host."""
        h = self.host(url)
        while True:
            with self.lock:
                gap = HOST_SPACING_S - (time.monotonic() - self.last.get(h, 0))
                if gap <= 0:
                    self.last[h] = time.monotonic()
                    return
            time.sleep(gap)

    def done(self, url: str) -> None:
        with self.lock:
            self.busy.discard(self.host(url))


def run_pass(items, pass_no: int, stop: threading.Event) -> int:
    sched = Scheduler(items)
    write_lock = threading.Lock()
    counter = [0]
    total = len(items)

    def worker():
        while not stop.is_set():
            it = sched.take()
            if it is None:
                return
            url, cc, rg = it
            try:
                r = check(url, lambda: sched.wait_host(url))
            except Exception as e:  # noqa: BLE001
                r = dict(url=url, answers=False, error=f"crash_{type(e).__name__}"[:40], flag="dead")
            finally:
                sched.done(url)
            r.update(country=cc, ring=rg, **{"pass": pass_no},
                     checked_at=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"))
            with write_lock:
                with STATE.open("a") as f:
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
                counter[0] += 1
                if counter[0] % 250 == 0:
                    print(f"  pass {pass_no}: {counter[0]}/{total} ({cc}{' ' + rg if rg else ''})", flush=True)

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(WORKERS)]
    for t in threads:
        t.start()
    for t in threads:
        while t.is_alive():
            t.join(1)
    return counter[0]


def status(items, state) -> None:
    by = collections.Counter()
    for u, cc, rg in items:
        key = (cc, "ring" if rg else "rest")
        by[key, "total"] += 1
        if u in state:
            by[key, "done"] += 1
            by[key, "flag_" + state[u].get("flag", "?")] += 1
    second = sum(1 for r in state.values() if needs_second_pass(r))
    print(f"addresses: {len(items)} | checked: {sum(1 for u, _, _ in items if u in state)} | "
          f"waiting for second check: {second}")
    for cc in ORDER:
        for part in ("ring", "rest"):
            t = by[(cc, part), "total"]
            if t:
                flags = {k[1][5:]: v for k, v in by.items() if k[0] == (cc, part) and k[1].startswith("flag_")}
                print(f"  {cc} {part}: {by[(cc, part), 'done']}/{t} {flags}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int)
    ap.add_argument("--status", action="store_true")
    a = ap.parse_args()

    items = all_urls()
    state = read_state()
    if a.status:
        status(items, state)
        return

    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    signal.signal(signal.SIGINT, lambda *_: stop.set())

    todo = [it for it in items if it[0] not in state]
    if a.limit:
        todo = todo[: a.limit]
    print(f"{len(items)} addresses, {len(items) - len(todo) if not a.limit else len(state)} already checked, "
          f"{len(todo)} to check now", flush=True)
    run_pass(todo, 1, stop)
    if stop.is_set() or a.limit:
        print("stopped; run again to resume", flush=True)
        return

    state = read_state()
    second = [it for it in items if it[0] in state and needs_second_pass(state[it[0]])]
    if second:
        print(f"second check of {len(second)} addresses that failed once (pausing 10 minutes first)", flush=True)
        for _ in range(600):
            if stop.is_set():
                return
            time.sleep(1)
        run_pass(second, 2, stop)
    print("done" if not stop.is_set() else "stopped; run again to resume", flush=True)
    status(items, read_state())


if __name__ == "__main__":
    main()
