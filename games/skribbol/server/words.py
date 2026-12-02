"""Wortlisten-Loader für die Draw-Engine (übernimmt die deutschen Skribbl-Wörter + lustige Prompts)."""
from pathlib import Path
import random
from typing import List

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

FUN_PROMPTS = [
    "Ein wütender Pinguin auf einem Skateboard",
    "Katze als Pizza-Lieferant",
    "Oma beim Fallschirmspringen",
    "Ein Dino im Supermarkt",
    "Roboter trinkt heißen Kakao",
    "Pirat sucht seine Brille",
    "Einhorn im Stau",
    "Hamster hebt Gewichte",
    "Astronaut grillt Würstchen auf dem Mond",
    "Tintenfisch spielt Schlagzeug",
    "Frosch im Anzug bei einem Bewerbungsgespräch",
    "Vampir beim Zahnarzt",
    "Hund fliegt einen Hubschrauber",
    "Schneemann am Strand",
    "Geist erschreckt sich vor einer Spinne",
    "Kaktus will eine Umarmung",
]

_WORDS_CACHE: List[str] = []


def load_words() -> List[str]:
    global _WORDS_CACHE
    if _WORDS_CACHE:
        return _WORDS_CACHE
    path = DATA_DIR / "words_de.txt"
    if path.exists():
        words = []
        for line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
            w = line.strip()
            if 3 <= len(w) <= 22 and not w.startswith("#"):
                # Erste Buchstabe groß für schöne Anzeige
                words.append(w[0].upper() + w[1:])
        if words:
            _WORDS_CACHE = words
            return _WORDS_CACHE
    _WORDS_CACHE = [
        "Banane", "Rakete", "Pinguin", "Kaktus", "Drache", "Pizza",
        "U-Boot", "Roboter", "Leuchtturm", "Gitarre", "Krone", "Vulkan",
    ]
    return _WORDS_CACHE


def pick_words(count: int = 1, exclude: set = None) -> List[str]:
    pool = load_words()
    excluded = exclude or set()
    candidates = [w for w in pool if w not in excluded]
    if len(candidates) < count:
        candidates = pool
    return random.sample(candidates, min(count, len(candidates)))


def pick_fun_prompt() -> str:
    return random.choice(FUN_PROMPTS)
