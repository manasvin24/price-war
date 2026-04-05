"""Central logging setup: clean, pipe-separated, user-friendly format."""

import logging
import sys


class PipeFormatter(logging.Formatter):
    """Minimal pipe-separated format that's easy to scan in a terminal.

    Output:  HH:MM:SS | LEVEL   | logger | message
    """

    def format(self, record):
        record.levelname = record.levelname.ljust(7)
        return super().format(record)


def configure_logging(level: int = logging.INFO) -> None:
    """Call once at process startup (before other app imports)."""
    root = logging.getLogger()
    root.setLevel(level)

    if not root.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(
            PipeFormatter(
                fmt="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
                datefmt="%H:%M:%S",
            )
        )
        root.addHandler(handler)

    for noisy in ("httpx", "httpcore", "openai", "hpack", "h2", "h11"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
