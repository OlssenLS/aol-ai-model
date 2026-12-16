"""Daily Telegram alerts (feature 6). Run after scripts/batch_predict.py.

Without --send it only prints the messages (dry-run). With --send it delivers them through the bot
whose token is in the environment variable TELEGRAM_BOT_TOKEN. Each alert episode goes out once per
subscription; subscriptions are managed in the dashboard (Peringatan page) or the API.

    python scripts/notify_daily.py                 # preview for the latest date
    python scripts/notify_daily.py --send          # send for the latest date
    python scripts/notify_daily.py --date 2019-09-15
"""
import argparse
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "src"))
os.chdir(ROOT)

from peatfire.infer import Predictor  # noqa: E402
from peatfire.notify import Notifier, NotifyError  # noqa: E402
from peatfire.service import DataService  # noqa: E402

ART_DIR = os.environ.get("PEATFIRE_ARTIFACTS", os.path.join("artifacts", "v1"))


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--date", help="YYYY-MM-DD; default the latest predicted day")
    ap.add_argument("--send", action="store_true", help="really send (needs TELEGRAM_BOT_TOKEN)")
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # messages contain non-ASCII text

    svc = DataService(Predictor(ART_DIR), root=ROOT)
    n = Notifier(svc)
    d = svc.resolve_date(args.date)
    st = n.status()
    print(f"date {d.date()} | mode {'live' if args.send else 'dry-run'} | token {'set' if st['configured'] else 'not set'}"
          f" | {st['subscriptions']} subscriptions")
    try:
        out = n.run(d, send=args.send)
    except NotifyError as err:
        print(f"error: {err}")
        return 2
    for r in out["results"]:
        print(f"- {r['sub']['name']} ({r['sub']['chat']}): {r['status']}, {r['n_alerts']} alerts"
              + (f" | {r['error']}" if r.get("error") else ""))
        if r["text"] and not args.send:
            print("  " + r["text"].replace("\n", "\n  "))
    return 1 if any(r["status"] == "error" for r in out["results"]) else 0


if __name__ == "__main__":
    sys.exit(main())
