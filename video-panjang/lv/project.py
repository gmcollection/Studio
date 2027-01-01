import hashlib, os
from .util import load_json, save_json, slugify

class Project:
    def __init__(self, root):
        self.root = root
        self.file = os.path.join(root, "project.json")
        self.data = load_json(self.file, {})
        for sub in ("img", "audio", "cards", "clips"):
            os.makedirs(os.path.join(root, sub), exist_ok=True)
    def save(self): save_json(self.file, self.data)
    @staticmethod
    def create(base, title):
        root = os.path.join(base, slugify(title))
        os.makedirs(root, exist_ok=True)
        p = Project(root)
        p.data.setdefault("title", title)
        p.save()
        return p

def h(s): return hashlib.sha1(s.encode("utf-8")).hexdigest()[:12]
