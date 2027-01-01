import os, yaml

def load(path="config.yaml"):
    if not os.path.exists(path):
        path = "config.example.yaml"
    with open(path, encoding="utf-8") as f:
        cfg = yaml.safe_load(f) or {}
    cfg["_path"] = path
    return cfg

def secret(entry, key_field="key", env_field="key_env"):
    v = (entry.get(key_field) or "").strip()
    if v:
        return v
    env = entry.get(env_field)
    return os.environ.get(env, "").strip() if env else ""
